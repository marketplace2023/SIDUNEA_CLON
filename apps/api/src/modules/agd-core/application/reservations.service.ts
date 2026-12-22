import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  custodyStock,
  inspection,
  type inspectionInput,
  reservation,
  type custodyQuery,
  type reservationInput,
  type reservationQuery,
} from "@repo/contracts/agd/operations";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";
import {
  availableStock,
  isoTime,
  WarehouseReservations,
} from "../../wms/index.js";
import { contractScope } from "./contracts.service.js";
import { requireAgd } from "./site.service.js";

export const custodyReservationExpiryJob = "agd.expire-custody-reservations";
const sourceType = "custody_reservation";
const reservationFields = sql`r.id,r.custody_id as "custodyId",r.quantity::text,r.reason,r.status,
  ${isoTime(sql`r.expires_at`)} as "expiresAt",r.row_version as "rowVersion"`;
const contractJoin = sql`join agd.deposit_contracts c on c.id=k.contract_id`;
type Hold = z.output<typeof reservation>;

@Injectable()
export class ReservationsService {
  constructor(
    private readonly db: Database,
    private readonly inventory: WarehouseReservations,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  inspections(ctx: SessionContext, custodyId: string) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select i.id,i.custody_id "custodyId",i.result,i.notes,i.created_by "createdBy",${isoTime(sql`i.created_at`)} "createdAt"
        from agd.custody_inspections i join agd.custody_records k on k.id=i.custody_id ${contractJoin}
        where i.custody_id=${custodyId} and k.organization_id=${org} and ${contractScope(ctx)}
        order by i.id desc limit 50`);
      return inspection.array().parse(rows);
    });
  }

  inspect(ctx: SessionContext, body: z.output<typeof inspectionInput>) {
    const org = requireAgd(ctx);
    if (!ctx.recintoId) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        insert into agd.custody_inspections(organization_id,custody_id,result,notes,created_by)
        select ${org},k.id,${body.result},${body.notes},${ctx.userId}
        from agd.custody_records k ${contractJoin}
        where k.id=${body.custodyId} and k.organization_id=${org} and ${contractScope(ctx)}
          and k.received_qty+k.adjusted_qty>k.released_qty for update of k
        returning id,custody_id "custodyId",result,notes,created_by "createdBy",${isoTime(sql`created_at`)} "createdAt"`);
      if (!rows[0]) throw new AppError(404, "NOT_FOUND");
      const saved = inspection.parse(rows[0]);
      await this.audit.record(ctx, {
        action: "agd.custody.inspected",
        entityType: "custody_inspection",
        entityId: saved.id,
        result: "ok",
      });
      return saved;
    });
  }

  lots(ctx: SessionContext, query: z.output<typeof custodyQuery>) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select k.id,k.contract_id as "contractId",k.code,t.code as lot,l.description as goods,k.uom_code as uom,
          (k.received_qty+k.adjusted_qty-k.released_qty)::text as balance,
          coalesce(sum(h.quantity-h.reserved) filter(where ${availableStock}),0)::text as available,
          coalesce(sum(h.reserved),0)::text as reserved
        from agd.custody_records k ${contractJoin} join wms.lots t on t.id=k.lot_id
        join agd.inbound_lines l on l.id=k.inbound_line_id left join wms.handling_units h on h.lot_id=t.id
        where k.organization_id=${org} and ${contractScope(ctx)}
          and (${query.contractId ?? null}::uuid is null or c.id=${query.contractId ?? null})
          and (${query.cursor ?? null}::uuid is null or k.id<${query.cursor ?? null})
        group by k.id,t.code,l.description order by k.id desc limit ${query.limit + 1}
      `);
      const items = rows
        .slice(0, query.limit)
        .map((row) => custodyStock.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  list(ctx: SessionContext, query: z.output<typeof reservationQuery>) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select ${reservationFields} from agd.custody_reservations r
          join agd.custody_records k on k.id=r.custody_id ${contractJoin}
        where r.organization_id=${org} and ${contractScope(ctx)}
          and (${query.custodyId ?? null}::uuid is null or k.id=${query.custodyId ?? null})
          and (${query.cursor ?? null}::uuid is null or r.id<${query.cursor ?? null})
        order by r.id desc limit ${query.limit + 1}
      `);
      const items = rows
        .slice(0, query.limit)
        .map((row) => reservation.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  reserve(ctx: SessionContext, body: z.output<typeof reservationInput>) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const { rows } = await tx.execute<{
        id: string;
        lotId: string;
        depositorId: string;
        uom: string;
      }>(sql`
        select k.id,k.lot_id as "lotId",k.counterparty_org_id as "depositorId",k.uom_code as uom
        from agd.custody_records k ${contractJoin}
        where k.id=${body.custodyId} and k.organization_id=${org} and ${contractScope(ctx)} for update of k
      `);
      const custody = rows[0];
      if (!custody) throw new AppError(404, "NOT_FOUND");
      const prior = await tx.execute<{ matches: boolean }>(sql`
        select ${reservationFields},(r.custody_id=${custody.id} and r.quantity=${body.quantity}::numeric
          and r.reason=${body.reason} and r.created_by=${ctx.userId}) as matches
        from agd.custody_reservations r where r.request_id=${body.requestId} and r.organization_id=${org}
      `);
      if (prior.rows[0]) {
        if (!prior.rows[0].matches)
          throw new AppError(
            409,
            "IDEMPOTENCY_MISMATCH",
            "La solicitud ya tiene otra reserva.",
          );
        return reservation.parse(prior.rows[0]);
      }
      if (
        ["PAL", "CAJ", "UND"].includes(custody.uom) &&
        !/^\d+(?:\.0{1,4})?$/.test(body.quantity)
      )
        throw new AppError(
          422,
          "VALIDATION",
          "La cantidad para esta unidad de manejo debe ser entera.",
        );
      const balance = await tx.execute<{ sufficient: boolean }>(sql`
        select k.received_qty+k.adjusted_qty-k.released_qty >= ${body.quantity}::numeric+
          coalesce((select sum(h.reserved) from wms.handling_units h where h.lot_id=k.lot_id),0) as sufficient
        from agd.custody_records k where k.id=${custody.id}
      `);
      if (!balance.rows[0]?.sufficient)
        throw new AppError(
          422,
          "STOCK_UNAVAILABLE",
          "El saldo de custodia es insuficiente.",
        );
      const result = await tx.execute(sql`
        insert into agd.custody_reservations as r(request_id,organization_id,counterparty_org_id,custody_id,quantity,reason,expires_at,created_by)
        values(${body.requestId},${org},${custody.depositorId},${custody.id},${body.quantity},${body.reason},
          clock_timestamp()+interval '24 hours',${ctx.userId}) returning ${reservationFields}
      `);
      const hold = reservation.parse(result.rows[0]);
      await this.inventory.reserve({
        organizationId: org,
        depositorId: custody.depositorId,
        lotId: custody.lotId,
        userId: ctx.userId,
        sourceType,
        sourceId: hold.id,
        quantity: hold.quantity,
        expiresAt: hold.expiresAt,
      });
      await this.audit.record(ctx, {
        action: "agd.custody.reserved",
        entityType: sourceType,
        entityId: hold.id,
        result: "ok",
      });
      return hold;
    });
  }

  release(ctx: SessionContext, id: string, version: number) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select ${reservationFields} from agd.custody_reservations r
          join agd.custody_records k on k.id=r.custody_id ${contractJoin}
        where r.id=${id} and r.organization_id=${org} and ${contractScope(ctx)} for update of r
      `);
      if (!rows[0]) throw new AppError(404, "NOT_FOUND");
      const hold = reservation.parse(rows[0]);
      if (hold.status !== "activa") return hold;
      assertVersion(hold, version);
      const result = await this.end(hold.id, "liberada");
      await this.audit.record(ctx, {
        action: "agd.custody.reservation_released",
        entityType: sourceType,
        entityId: id,
        result: "ok",
      });
      return result;
    });
  }

  async expire() {
    const organizations = await this.db
      .tx()
      .execute<{ id: string }>(
        sql`select id from core.organizations where kind='agd' order by id`,
      );
    for (const { id: org } of organizations.rows) {
      await this.db.withOrganization(org, "trabajo_programado", async () => {
        const due = await this.db.tx().execute<{ id: string }>(sql`
          select id from agd.custody_reservations where organization_id=${org} and status='activa'
            and expires_at<=clock_timestamp() order by expires_at,id limit 100 for update skip locked
        `);
        for (const hold of due.rows) {
          await this.end(hold.id, "vencida");
          await this.outbox.emit({
            organizationId: org,
            name: "wms.reservation.expired",
            version: 1,
            aggregateType: sourceType,
            aggregateId: hold.id,
            payload: { reservationId: hold.id },
          });
        }
      });
    }
  }

  private async end(id: Hold["id"], status: "liberada" | "vencida") {
    await this.inventory.release(sourceType, id);
    const updated = await this.db.tx().execute(sql`
      update agd.custody_reservations r set status=${status},ended_at=clock_timestamp(),
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id} returning ${reservationFields}
    `);
    return reservation.parse(updated.rows[0]);
  }
}
