import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  order,
  sellerOrder,
  type confirmBody,
  type purchaseList,
} from "@repo/contracts/market/purchasing";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { CommandRunner } from "../../../platform/command-runner.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { sha256 } from "../../../platform/crypto.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  activeOrganization,
  assertVersion,
  SequenceService,
} from "../../identity/index.js";
import { decimalInteger } from "../domain/amounts.js";
import { ShoppingCartService, type PurchaseLine } from "./cart.service.js";
import { asMoney, isoTime, purchasePage } from "./purchase-records.js";

const orderCols = sql`o.id,o.code,o.currency,o.total::text,o.status,${isoTime(sql`o.confirmed_at`)} as "confirmedAt"`;
const sellerCols = sql`s.id,s.code,s.seller_name as supplier,s.customer_name as customer,s.currency,s.total::text,s.status,
  s.cancel_reason as "cancelReason",s.row_version as "rowVersion"`;
const jsonLines = sql`coalesce((select jsonb_agg(jsonb_build_object(
  'id',i.id,'description',i.description,'executor',i.executor,'chargeBasis',i.charge_basis,
  'quantity',i.quantity::text,'days',i.days,'uom',i.uom_code,'unitPrice',i.unit_price::text,'total',i.line_total::text
) order by i.id) from market.order_items i where i.seller_order_id=s.id),'[]'::jsonb)`;
type SuborderHead = {
  order_id: string;
  organization_id: string;
  counterparty_org_id: string;
  status: string;
  rowVersion: number;
  code: string;
};
type Order = z.output<typeof order>;
function sum(lines: PurchaseLine[]) {
  return asMoney(
    lines.reduce((total, line) => total + decimalInteger(line.total, 2), 0n),
  );
}

@Injectable()
export class OrderService {
  constructor(
    private readonly db: Database,
    private readonly carts: ShoppingCartService,
    private readonly sequence: SequenceService,
    private readonly runner: CommandRunner,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  async confirm(
    ctx: SessionContext,
    input: z.output<typeof confirmBody>,
    key: string | undefined,
  ) {
    const buyer = activeOrganization(ctx);
    if (!key || !/^[a-zA-Z0-9_-]{8,100}$/.test(key))
      throw new AppError(
        400,
        "VALIDATION",
        "Envía una clave de idempotencia válida.",
      );
    const result = await this.runner.run<Order>(
      ctx,
      {
        action: "market.order.confirmed",
        entityType: "order",
        idempotencyKey: ctx.userId + ":" + key,
        requestHash: sha256(JSON.stringify([input.cartId, input.rowVersion])),
      },
      async () => {
        const { head, lines } = await this.carts.checkout(
          ctx,
          input.cartId,
          input.rowVersion,
        );
        const tx = this.db.tx();
        const company = (
          await tx.execute<{
            trade_name: string;
            status: string;
            kind: string;
          }>(sql`
        select trade_name,status,kind from core.organizations where id=${buyer} for share
      `)
        ).rows[0];
        if (
          !company ||
          company.status !== "verificada" ||
          company.kind === "plataforma"
        )
          throw new AppError(
            422,
            "BUYER_NOT_VERIFIED",
            "La empresa compradora debe estar verificada.",
          );
        const code = await this.sequence.nextCode(buyer, "PED");
        const parent = (
          await tx.execute<{ id: string }>(sql`
        insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash,created_by)
        values(${buyer},${head.id},${code},${head.currency},${sum(lines)},${ctx.userId},clock_timestamp(),
          ${sha256(JSON.stringify(lines))},${ctx.userId}) returning id
      `)
        ).rows[0]!;
        const bySeller = new Map<string, PurchaseLine[]>();
        for (const line of lines) {
          const group = bySeller.get(line.sellerId) ?? [];
          group.push(line);
          bySeller.set(line.sellerId, group);
        }
        for (const [seller, group] of [...bySeller].sort(([a], [b]) =>
          a.localeCompare(b),
        )) {
          await this.db.withOrganization(
            seller,
            "confirmar_pedido",
            async () => {
              const tx = this.db.tx();
              const companyState = (
                await tx.execute<{ status: string }>(
                  sql`select status from core.organizations where id=${seller} for share`,
                )
              ).rows[0];
              if (companyState?.status !== "verificada")
                throw new AppError(
                  409,
                  "SELLER_NOT_VERIFIED",
                  "Un prestador ya no está disponible.",
                );
              const code = await this.sequence.nextCode(seller, "SUB");
              const saved = (
                await tx.execute<{ id: string }>(sql`
            insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total,created_by)
            values(${seller},${buyer},${parent.id},${code},${group[0]!.supplier},${company.trade_name},${head.currency},${sum(group)},${ctx.userId}) returning id
          `)
              ).rows[0]!;
              for (const line of group) {
                if (line.executor === "lms") {
                  if (!line.listingId || Number(line.quantity) !== 1)
                    throw new AppError(
                      422,
                      "INVALID_STATE",
                      "Cada compra de formación corresponde a una plaza para quien confirma el pedido.",
                    );
                  const seat = await tx.execute<{ ok: boolean }>(
                    sql`select lms.reserve_course(${line.listingId},${ctx.userId}) ok`,
                  );
                  if (!seat.rows[0]?.ok)
                    throw new AppError(
                      409,
                      "CAPACITY_UNAVAILABLE",
                      "La cohorte no admite nuevas matrículas o ya tienes una plaza.",
                    );
                }
                if (line.slotId) {
                  const allocation = await tx.execute(sql`
                update market.availability_slots set committed=committed+${line.quantity}::numeric,
                  row_version=row_version+1,updated_at=clock_timestamp()
                where id=${line.slotId} and listing_id=${line.listingId} and organization_id=${seller}
                  and upper(period)>clock_timestamp() and committed+${line.quantity}::numeric<=capacity returning id
              `);
                  if (!allocation.rowCount)
                    throw new AppError(
                      409,
                      "CAPACITY_UNAVAILABLE",
                      "Una franja ya no tiene cupo suficiente.",
                    );
                }
                await tx.execute(sql`
              insert into market.order_items(organization_id,counterparty_org_id,seller_order_id,listing_id,quotation_line_id,
                slot_id,executor,description,charge_basis,quantity,days,uom_code,unit_price,line_total)
              values(${seller},${buyer},${saved.id},${line.listingId},${line.quoteLineId},${line.slotId},${line.executor},
                ${line.description},${line.chargeBasis},${line.quantity},${line.days},${line.uom},${line.unitPrice},${line.total})
            `);
              }
              await this.outbox.emit({
                name: "market.order.confirmed",
                version: 1,
                organizationId: seller,
                aggregateType: "seller_order",
                aggregateId: saved.id,
                payload: {
                  sellerOrderId: saved.id,
                  executors: [...new Set(group.map((line) => line.executor))],
                },
              });
            },
          );
        }
        await this.carts.convert(head.id);
        return {
          status: 201,
          body: await this.readOrder(buyer, parent.id),
          entityId: parent.id,
        };
      },
    );
    return result.body;
  }

  buyerList(ctx: SessionContext, query: z.output<typeof purchaseList>) {
    const buyer = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        select ${orderCols} from market.orders o where o.organization_id=${buyer}
          and (${query.cursor ?? null}::uuid is null or o.id<${query.cursor ?? null}::uuid)
        order by o.id desc limit ${query.limit + 1}
      `);
      const page = purchasePage(rows, query.limit, (row) =>
        order.omit({ sellerOrders: true }).parse(row),
      );
      const items = [];
      for (const row of page.items)
        items.push({
          ...row,
          sellerOrders: await this.readSuborders(
            sql`s.order_id=${row.id} and s.counterparty_org_id=${buyer}`,
          ),
        });
      return { ...page, items };
    });
  }

  buyerDetail(ctx: SessionContext, id: string) {
    const buyer = activeOrganization(ctx);
    return this.db.run(ctx, () => this.readOrder(buyer, id));
  }

  sellerList(ctx: SessionContext, query: z.output<typeof purchaseList>) {
    const seller = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const rows = await this.readSuborders(
        sql`s.organization_id=${seller}
        and (${query.cursor ?? null}::uuid is null or s.id<${query.cursor ?? null}::uuid)`,
        query.limit + 1,
      );
      return purchasePage(rows, query.limit, (row) => sellerOrder.parse(row));
    });
  }

  sellerDetail(ctx: SessionContext, id: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const rows = await this.readSuborders(
        sql`s.id=${id} and (s.organization_id=${org} or s.counterparty_org_id=${org})`,
      );
      if (!rows[0]) throw new AppError(404, "NOT_FOUND");
      return rows[0];
    });
  }

  cancel(ctx: SessionContext, id: string, expected: number, reason: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<SuborderHead>(sql`
        select organization_id,counterparty_org_id,order_id from market.seller_orders
        where id=${id} and (organization_id=${org} or counterparty_org_id=${org})
      `);
      const sub = rows[0];
      if (!sub) throw new AppError(404, "NOT_FOUND");
      const buyer = sub.counterparty_org_id;
      const seller = sub.organization_id;
      await this.db.withOrganization(buyer, "cancelar_subpedido", async () => {
        await this.db
          .tx()
          .execute(
            sql`select id from market.orders where id=${sub.order_id} and organization_id=${buyer} for update`,
          );
      });
      await this.db.withOrganization(seller, "cancelar_subpedido", async () => {
        const tx = this.db.tx();
        const current = (
          await tx.execute<SuborderHead>(sql`select code,status,row_version as "rowVersion"
          from market.seller_orders where id=${id} and organization_id=${seller} for update`)
        ).rows[0]!;
        assertVersion(current, expected);
        if (current.status !== "confirmado")
          throw new AppError(
            409,
            "EXECUTION_STARTED",
            "Solo se puede cancelar un subpedido confirmado antes de iniciar su ejecución.",
          );
        await tx.execute(sql`
          with release as (
            select slot_id,sum(quantity) as quantity from market.order_items where seller_order_id=${id} and slot_id is not null group by slot_id
          )
          update market.availability_slots s set committed=s.committed-r.quantity,row_version=s.row_version+1,updated_at=clock_timestamp()
          from release r where s.id=r.slot_id and s.organization_id=${seller}
        `);
        await tx.execute(sql`update market.seller_orders set status='cancelado',cancel_reason=${reason},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`);
        await tx.execute(
          sql`select lms.cancel_course_order(${id}) where exists(select from market.order_items where seller_order_id=${id} and executor='lms')`,
        );
        await this.outbox.emit({
          name: "market.seller_order.cancelled",
          version: 1,
          organizationId: seller,
          aggregateType: "seller_order",
          aggregateId: id,
          payload: { sellerOrderId: id },
        });
      });
      await this.db.withOrganization(buyer, "cancelar_subpedido", async () => {
        await this.db.tx().execute(sql`
          update market.orders o set status=case
            when not exists(select 1 from market.seller_orders s where s.order_id=o.id and s.status<>'cancelado') then 'cancelado'
            when not exists(select 1 from market.seller_orders s where s.order_id=o.id and s.status not in ('cumplido','cancelado')) then 'cumplido'
            when exists(select 1 from market.seller_orders s where s.order_id=o.id and s.status in ('en_ejecucion','cumplido')) then 'en_ejecucion'
            else 'confirmado' end,row_version=row_version+1,updated_at=clock_timestamp() where o.id=${sub.order_id}
        `);
      });
      await this.audit.record(ctx, {
        action: "market.seller_order.cancelled",
        entityType: "seller_order",
        entityId: id,
        result: "ok",
        reason,
      });
      return (await this.readSuborders(sql`s.id=${id}`))[0]!;
    });
  }

  private async readOrder(org: string, id: string) {
    const { rows } = await this.db
      .tx()
      .execute(
        sql`select ${orderCols} from market.orders o where o.id=${id} and o.organization_id=${org}`,
      );
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return order.parse({
      ...rows[0],
      sellerOrders: await this.readSuborders(
        sql`s.order_id=${id} and s.counterparty_org_id=${org}`,
      ),
    });
  }

  private async readSuborders(where: ReturnType<typeof sql>, limit = 200) {
    const { rows } = await this.db.tx()
      .execute(sql`select ${sellerCols},${jsonLines} as items
      from market.seller_orders s where ${where} order by s.id desc limit ${limit}`);
    return rows.map((row) => {
      const items = row.items as PurchaseLine[];
      return sellerOrder.parse({
        ...row,
        payment: "pendiente",
        custody: items.some((line) => ["agd", "wms"].includes(line.executor))
          ? "sin_iniciar"
          : "no_aplica",
        customs: items.some((line) =>
          ["agd", "customs", "fiscal"].includes(line.executor),
        )
          ? "sin_iniciar"
          : "no_aplica",
      });
    });
  }
}
