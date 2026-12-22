import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import type { Problem } from "@repo/contracts/common/problem";
import {
  cart,
  listingPrice,
  type cartItemBody,
  type priceUpdate,
} from "@repo/contracts/market/purchasing";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { activeOrganization, assertVersion } from "../../identity/index.js";
import { decimalInteger, inCents } from "../domain/amounts.js";
import { localDay } from "./catalog-query.service.js";
import { asMoney } from "./purchase-records.js";

type Price = z.output<typeof listingPrice>;
type CartInput = z.output<typeof cartItemBody>;
type PriceTerms = z.output<typeof priceUpdate>;
type ListingRate = {
  id: string;
  slug: string;
  organizationId: string;
  supplier: string;
  description: string;
  executor: string;
  uom: string;
  price: Price;
};
type QuoteHead = {
  id: string;
  organizationId: string;
  supplier: string;
  description: string;
  currency: string;
  total: string;
  usable: boolean;
  ordered: boolean;
};
export type PurchaseLine = {
  listingId: string | null;
  quoteLineId: string | null;
  slotId: string | null;
  sellerId: string;
  supplier: string;
  description: string;
  executor: string;
  chargeBasis: Price["chargeBasis"];
  quantity: string;
  days: number | null;
  uom: string | null;
  unitPrice: string;
  total: string;
};
type StoredLine = {
  id: string;
  listingId: string | null;
  listingSlug: string | null;
  quotationId: string | null;
  slotId: string | null;
  sellerId: string;
  supplier: string;
  description: string;
  quantity: string;
  days: number | null;
  price: Price | null;
  quoteTotal: string | null;
  cartId: string;
};
type CartHead = {
  id: string;
  currency: string;
  rowVersion: number;
  status: string;
};
const cartCols = sql`id,currency,status,row_version as "rowVersion"`;
const lineCols = sql`i.id,i.listing_id as "listingId",l.slug as "listingSlug",i.quotation_id as "quotationId",i.slot_id as "slotId", i.cart_id as "cartId",
  i.seller_id as "sellerId",i.seller_name as supplier,i.description,i.quantity::text,i.days,i.price,q.total::text as "quoteTotal"`;

@Injectable()
export class ShoppingCartService {
  constructor(private readonly db: Database) {}

  list(ctx: SessionContext) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx()
        .execute<CartHead>(sql`select ${cartCols} from market.carts
        where organization_id=${org} and user_id=${ctx.userId} and status='activo' order by currency`);
      const carts = [];
      for (const head of rows) carts.push(await this.read(head));
      return carts;
    });
  }

  add(ctx: SessionContext, input: CartInput) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      await this.lockUser(org, ctx.userId);
      if (input.source === "quotation") {
        const quote = await this.quote(org, input.quotationId);
        if (!quote.usable || quote.ordered)
          throw new AppError(
            409,
            "QUOTE_UNAVAILABLE",
            "La cotización ya se usó o perdió su vigencia.",
          );
        const head = await this.activeCart(org, ctx.userId, quote.currency);
        const saved = await this.db.tx().execute(sql`
          insert into market.cart_items(organization_id,cart_id,quotation_id,seller_id,seller_name,description,quantity,created_by)
          values(${org},${head.id},${quote.id},${quote.organizationId},${quote.supplier},${quote.description},1,${ctx.userId})
          on conflict do nothing returning id
        `);
        return this.read(saved.rowCount ? await this.touch(head.id) : head);
      }
      const rate = await this.rate(sql`l.slug=${input.listingSlug}`);
      if (!rate || rate.organizationId === org)
        throw new AppError(404, "NOT_FOUND");
      if (rate.price.offerId !== input.offerId)
        throw new AppError(
          409,
          "PRICE_CHANGED",
          "La tarifa cambió. Abre la ficha para aceptar el nuevo precio.",
        );
      await this.validateTerms(rate, input);
      const head = await this.activeCart(org, ctx.userId, rate.price.currency);
      const existing = await this.db.tx()
        .execute(sql`select id from market.cart_items where cart_id=${head.id}
        and listing_id=${rate.id} and offer_id=${rate.price.offerId}
        and slot_id is not distinct from ${input.slotId}::uuid and days is not distinct from ${input.days}::int`);
      if (existing.rowCount)
        throw new AppError(
          409,
          "CART_ITEM_EXISTS",
          "El servicio ya está en el carrito. Ajusta allí la cantidad.",
        );
      await this.db.tx().execute(sql`
        insert into market.cart_items(organization_id,cart_id,listing_id,offer_id,slot_id,seller_id,seller_name,
          description,quantity,days,price,created_by)
        values(${org},${head.id},${rate.id},${rate.price.offerId},${input.slotId},${rate.organizationId},${rate.supplier},
          ${rate.description},${input.quantity},${input.days},${JSON.stringify(rate.price)}::jsonb,${ctx.userId})
      `);
      return this.read(await this.touch(head.id));
    });
  }

  reprice(
    ctx: SessionContext,
    id: string,
    expected: number,
    input: PriceTerms,
  ) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      await this.lockUser(org, ctx.userId);
      const item = await this.findLine(id);
      const previous = await this.lockCart(ctx, item.cartId, expected);
      if (!item.listingId || !item.price)
        throw new AppError(409, "INVALID_STATE");
      const rate = await this.rate(sql`l.id=${item.listingId}`);
      if (!rate || rate.price.offerId !== input.offerId)
        throw this.changed([
          {
            itemId: item.id,
            previous: item.price,
            current: rate?.price ?? null,
          },
        ]);
      await this.validateTerms(rate, input);
      const destination =
        rate.price.currency === previous.currency
          ? previous
          : await this.activeCart(org, ctx.userId, rate.price.currency);
      await this.db.tx().execute(sql`
        update market.cart_items set cart_id=${destination.id},offer_id=${rate.price.offerId},slot_id=${input.slotId},
        price=${JSON.stringify(rate.price)}::jsonb,quantity=${input.quantity},days=${input.days},
        seller_name=${rate.supplier},description=${rate.description},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      if (destination.id !== previous.id) await this.touch(previous.id);
      return this.read(await this.touch(destination.id));
    });
  }

  remove(ctx: SessionContext, id: string, expected: number) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      await this.lockUser(org, ctx.userId);
      const item = await this.findLine(id);
      const head = await this.lockCart(ctx, item.cartId, expected);
      await this.db
        .tx()
        .execute(sql`delete from market.cart_items where id=${id}`);
      return this.read(await this.touch(head.id));
    });
  }

  async checkout(ctx: SessionContext, id: string, expected: number) {
    const org = activeOrganization(ctx);
    await this.lockUser(org, ctx.userId);
    const head = await this.lockCart(ctx, id, expected);
    const items = await this.lines(head.id);
    if (!items.length)
      throw new AppError(
        422,
        "CART_EMPTY",
        "Agrega un servicio antes de confirmar.",
      );
    const lockTargets = new Map(
      items.flatMap((item) =>
        item.listingId ? [[item.listingId, item.sellerId] as const] : [],
      ),
    );
    for (const [listingId, sellerId] of [...lockTargets].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      await this.db.withOrganization(sellerId, "confirmar_pedido", async () => {
        await this.db.tx().execute(sql`select id from market.listings
          where id=${listingId} and organization_id=${sellerId} for update`);
      });
    }
    const quoteTargets = new Map(
      items.flatMap((item) =>
        item.quotationId ? [[item.quotationId, item.sellerId] as const] : [],
      ),
    );
    for (const [quoteId, sellerId] of [...quoteTargets].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      await this.db.withOrganization(sellerId, "confirmar_pedido", async () => {
        await this.db.tx().execute(sql`select id from market.quotations
          where id=${quoteId} and organization_id=${sellerId} and counterparty_org_id=${org} and status='aceptada' for update`);
      });
    }
    const changes: NonNullable<Problem["priceChanges"]> = [];
    const lines: PurchaseLine[] = [];
    for (const item of items) {
      if (item.price && item.listingId) {
        const rate = await this.rate(sql`l.id=${item.listingId}`);
        if (!rate || !this.samePrice(rate.price, item.price)) {
          changes.push({
            itemId: item.id,
            previous: item.price,
            current: rate?.price ?? null,
          });
          continue;
        }
        await this.validateTerms(rate, {
          ...item,
          offerId: item.price.offerId,
        });
        lines.push({
          listingId: rate.id,
          quoteLineId: null,
          slotId: item.slotId,
          sellerId: rate.organizationId,
          supplier: rate.supplier,
          description: rate.description,
          executor: rate.executor,
          chargeBasis: rate.price.chargeBasis,
          quantity: item.quantity,
          days: item.days,
          uom: rate.uom,
          unitPrice: rate.price.amount,
          total: this.lineAmount(item),
        });
      } else if (item.quotationId) {
        const quote = await this.quote(org, item.quotationId);
        if (!quote.usable || quote.ordered || quote.currency !== head.currency)
          throw new AppError(
            409,
            "QUOTE_UNAVAILABLE",
            "Quedó una cotización vencida o ya utilizada en el carrito.",
          );
        const { rows } = await this.db.tx().execute<
          Omit<
            PurchaseLine,
            | "sellerId"
            | "supplier"
            | "slotId"
            | "listingId"
            | "executor"
            | "uom"
          >
        >(sql`
          select id as "quoteLineId",description,charge_basis as "chargeBasis",quantity::text,days,unit_price::text as "unitPrice",
            line_total::text as total from market.quotation_lines where quotation_id=${quote.id} order by line_no
        `);
        for (const line of rows)
          lines.push({
            ...line,
            sellerId: quote.organizationId,
            supplier: quote.supplier,
            slotId: null,
            listingId: null,
            executor: "externo",
            uom: null,
          });
      }
    }
    if (changes.length) throw this.changed(changes);
    return { head, lines };
  }

  async convert(id: string) {
    await this.db.tx()
      .execute(sql`update market.carts set status='convertido',row_version=row_version+1,
      updated_at=clock_timestamp() where id=${id}`);
  }

  private lockUser(org: string, user: string) {
    return this.db
      .tx()
      .execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${org + ":" + user},19002))`,
      );
  }

  private async activeCart(org: string, user: string, currency: string) {
    const tx = this.db.tx();
    await tx.execute(sql`insert into market.carts(organization_id,user_id,currency,created_by)
      values(${org},${user},${currency},${user}) on conflict do nothing`);
    const { rows } =
      await tx.execute<CartHead>(sql`select ${cartCols} from market.carts
      where organization_id=${org} and user_id=${user} and currency=${currency} and status='activo'`);
    return rows[0]!;
  }

  private async lockCart(ctx: SessionContext, id: string, expected: number) {
    const { rows } = await this.db.tx()
      .execute<CartHead>(sql`select ${cartCols} from market.carts
      where id=${id} and user_id=${ctx.userId} and organization_id=${ctx.orgId} for update`);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    if (rows[0].status !== "activo")
      throw new AppError(409, "INVALID_STATE", "El carrito ya fue convertido.");
    assertVersion(rows[0], expected);
    return rows[0];
  }

  private async touch(id: string) {
    const { rows } = await this.db.tx().execute<CartHead>(sql`
      update market.carts set row_version=row_version+1,updated_at=clock_timestamp() where id=${id} returning ${cartCols}
    `);
    return rows[0]!;
  }

  private async findLine(id: string) {
    const { rows } = await this.db.tx().execute<StoredLine>(sql`
      select ${lineCols} from market.cart_items i left join market.quotations q on q.id=i.quotation_id
      left join market.listings l on l.id=i.listing_id where i.id=${id}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }

  private async lines(id: string) {
    const { rows } = await this.db.tx().execute<StoredLine>(sql`
      select ${lineCols} from market.cart_items i left join market.quotations q on q.id=i.quotation_id
      left join market.listings l on l.id=i.listing_id where i.cart_id=${id} order by i.id
    `);
    return rows;
  }

  private lineAmount(item: StoredLine) {
    return item.price
      ? asMoney(
          inCents(
            item.price.chargeBasis,
            item.quantity,
            item.days,
            item.price.amount,
          ),
        )
      : (item.quoteTotal ?? "0.00");
  }

  private async read(head: CartHead) {
    const items = (await this.lines(head.id)).map((item) => ({
      ...item,
      total: this.lineAmount(item),
    }));
    const total = asMoney(
      items.reduce((sum, item) => sum + decimalInteger(item.total, 2), 0n),
    );
    return cart.parse({ ...head, items, total });
  }

  private async rate(predicate: ReturnType<typeof sql>) {
    const { rows } = await this.db.tx().execute<ListingRate>(sql`
      select l.id,l.slug,l.organization_id as "organizationId",sp.headline as supplier,l.title as description,
        item.executor,v.uom_code as uom,
        jsonb_build_object('offerId',o.id,'currency',p.currency,'amount',o.unit_price::text,
          'chargeBasis',o.charge_basis,'minimum',o.min_quantity::text,'validFrom',p.valid_from,'validUntil',p.valid_until) as price
      from market.listings l join market.seller_profiles sp on sp.organization_id=l.organization_id
      join market.catalog_items item on item.id=l.catalog_item_id join market.offers o on o.listing_id=l.id
      join market.catalog_variants v on v.id=o.variant_id join market.price_lists p on p.id=o.price_list_id
      where ${predicate} and l.is_public and l.mode='tarifa' and core.market_seller_verified(l.organization_id)
        and p.status='vigente' and p.valid_from<=${localDay} and (p.valid_until is null or p.valid_until>=${localDay})
      order by p.version_no desc limit 1
    `);
    const row = rows[0];
    return row && { ...row, price: listingPrice.parse(row.price) };
  }

  private async quote(org: string, id: string) {
    const { rows } = await this.db.tx().execute<QuoteHead>(sql`
      select q.id,q.organization_id as "organizationId",q.code as description,q.currency,q.total::text,
        coalesce((select headline from market.seller_profiles where organization_id=q.organization_id),
          (select trade_name from core.organization_directory where id=q.organization_id)) as supplier,
        q.status='aceptada' and q.valid_until>clock_timestamp() and core.market_seller_verified(q.organization_id) as usable,
        exists(select 1 from market.order_items oi join market.quotation_lines l on l.id=oi.quotation_line_id where l.quotation_id=q.id) as ordered
      from market.quotations q where q.id=${id} and q.counterparty_org_id=${org}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }

  private async validateTerms(rate: ListingRate, input: PriceTerms) {
    const quantity = decimalInteger(input.quantity, 4);
    if (
      (rate.price.chargeBasis === "unidad_dia") !== (input.days !== null) ||
      (rate.price.chargeBasis === "servicio" && quantity !== 10_000n) ||
      quantity < decimalInteger(rate.price.minimum, 4)
    )
      throw new AppError(
        422,
        "RULE_VIOLATION",
        "Revisa la cantidad mínima y los días para la base de cobro.",
      );
    const { rows } = await this.db.tx().execute<{
      hasSlots: boolean;
      available: boolean;
    }>(sql`
      select exists(select 1 from market.availability_slots where listing_id=${rate.id} and is_public) as "hasSlots",
        exists(select 1 from market.availability_slots where listing_id=${rate.id} and id=${input.slotId}::uuid
          and is_public and upper(period)>clock_timestamp() and capacity-committed>=${input.quantity}::numeric) as available
    `);
    if ((input.slotId || rows[0]?.hasSlots) && !rows[0]?.available)
      throw new AppError(
        409,
        "CAPACITY_UNAVAILABLE",
        "Selecciona una franja disponible con cupo suficiente.",
      );
  }

  private samePrice(a: Price, b: Price) {
    return (
      a.offerId === b.offerId &&
      a.currency === b.currency &&
      a.amount === b.amount &&
      a.chargeBasis === b.chargeBasis &&
      a.minimum === b.minimum
    );
  }

  private changed(changes: NonNullable<Problem["priceChanges"]>) {
    return new AppError(
      409,
      "PRICE_CHANGED",
      "Revisa los cambios de tarifa antes de confirmar.",
      undefined,
      changes,
    );
  }
}
