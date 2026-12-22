import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  category,
  listing,
  publicListing,
  publicSeller,
  type manageQuery,
  type searchQuery,
} from "@repo/contracts/market/catalog";
import { purchasableListing } from "@repo/contracts/market/purchasing";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { activeOrganization } from "../../identity/index.js";
import { isoTime } from "./purchase-records.js";

export const localDay = sql`(clock_timestamp() at time zone 'America/Caracas')::date`;
export const categoryFields = sql`id,slug,name,engine,sort,row_version as "rowVersion"`;
export const sellerFields = sql`slug,headline,description,coverage,rating_avg::text as rating,rating_count as "ratingCount"`;
const store = sql`jsonb_build_object('slug',sp.slug,'headline',sp.headline,'description',sp.description,
  'coverage',sp.coverage,'rating',sp.rating_avg::text,'ratingCount',sp.rating_count)`;
const group = sql`jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'engine',c.engine,'sort',c.sort,'rowVersion',c.row_version)`;
const tariffFields = sql`jsonb_build_object('id',p.id,'version',p.version_no,'rowVersion',p.row_version,
  'currency',p.currency,'amount',o.unit_price::text,'chargeBasis',o.charge_basis,'minimum',o.min_quantity::text,
  'validFrom',p.valid_from,'validUntil',p.valid_until,'status',p.status,'offerId',o.id)`;
const listed = sql`l.slug,l.title,item.description,l.mode,item.kind,${group} as category,
  variant.uom_code as "uomCode",${store} as seller`;
const associations = sql`
  join market.seller_profiles sp on sp.organization_id=l.organization_id
  join market.catalog_items item on item.id=l.catalog_item_id and item.organization_id=l.organization_id
  join market.catalog_variants variant on variant.catalog_item_id=item.id and variant.organization_id=l.organization_id
  join market.listing_categories lc on lc.listing_id=l.id and lc.organization_id=l.organization_id
  join market.categories c on c.id=lc.category_id
`;
const currentTariff = sql`
  left join lateral (
    select p.currency,o.unit_price as amount,${tariffFields} as value
    from market.price_lists p join market.offers o on o.price_list_id=p.id and o.listing_id=l.id
    where p.listing_id=l.id and p.status='vigente' and p.valid_from<=${localDay}
      and (p.valid_until is null or p.valid_until>=${localDay})
    order by p.version_no desc limit 1
  ) rate on true
`;
function paged<T extends { cursorId: string }>(source: T[], limit: number) {
  return {
    items: source.slice(0, limit),
    nextCursor: source.length > limit ? source[limit - 1]!.cursorId : null,
  };
}
export function searchable(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

@Injectable()
export class CatalogQueryService {
  constructor(private readonly db: Database) {}

  categories() {
    return this.db.run({ mode: "public" }, async () => {
      const result = await this.db
        .tx()
        .execute(
          sql`select ${categoryFields} from market.categories order by sort,name,id`,
        );
      return result.rows.map((row) => category.parse(row));
    });
  }

  search(query: z.output<typeof searchQuery>) {
    const words = query.q
      ? searchable(query.q).split(/\s+/u).filter(Boolean)
      : [];
    const text = words.map(
      (word) => sql`
      and l.search_text like ${"%" + word.replace(/[\\%_]/g, (character) => "\\" + character) + "%"}
    `,
    );
    return this.db.run({ mode: "public" }, async () => {
      const result = await this.db.tx().execute<{ cursorId: string }>(sql`
        select l.id as "cursorId",${listed},rate.value as tariff,
          case when facility.id is not null then jsonb_build_object(
            'id',facility.id,'name',facility.name,'kind',facility.kind,
            'portId',facility.port_id,'portName',facility.port_name) end as facility
        from market.listings l ${associations} ${currentTariff}
        left join core.market_facility_directory facility on facility.id=l.recinto_id
        where l.is_public and sp.is_public and (l.mode='cotizacion' or rate.value is not null)
          ${sql.join(text, sql` `)}
          and (${query.category ?? null}::text is null or c.slug=${query.category ?? null})
          and (${query.seller ?? null}::text is null or sp.slug=${query.seller ?? null})
          and (${query.recintoId ?? null}::uuid is null or l.recinto_id=${query.recintoId ?? null}::uuid)
          and (${query.currency ?? null}::text is null or rate.currency=${query.currency ?? null})
          and (${query.minPrice ?? null}::numeric is null or rate.amount>=${query.minPrice ?? null}::numeric)
          and (${query.maxPrice ?? null}::numeric is null or rate.amount<=${query.maxPrice ?? null}::numeric)
          and (${query.rating ?? null}::numeric is null or sp.rating_avg>=${query.rating ?? null}::numeric)
          and (${query.cursor ?? null}::uuid is null or l.id<${query.cursor ?? null}::uuid)
        order by l.id desc limit ${query.limit + 1}
      `);
      const page = paged(result.rows, query.limit);
      return {
        ...page,
        items: page.items.map((row) => publicListing.parse(row)),
      };
    });
  }

  detail(slug: string) {
    return this.db.run({ mode: "public" }, async () => {
      const result = await this.db.tx().execute(sql`
        select ${listed},rate.value as tariff,
          exists(select 1 from market.availability_slots s where s.listing_id=l.id and s.is_public) as "requiresSlot",
          coalesce((select jsonb_agg(jsonb_build_object('id',future.id,
            'start',${isoTime(sql`lower(future.period)`)},'end',${isoTime(sql`upper(future.period)`)},
            'available',(future.capacity-future.committed)::text) order by lower(future.period))
            from (select s.id,s.period,s.capacity,s.committed from market.availability_slots s
              where s.listing_id=l.id and s.is_public and upper(s.period)>clock_timestamp() and s.committed<s.capacity
              order by lower(s.period) limit 50) future),'[]'::jsonb) as slots
        from market.listings l ${associations} ${currentTariff}
        where l.slug=${slug} and l.is_public and sp.is_public
      `);
      if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
      return purchasableListing.parse(result.rows[0]);
    });
  }

  seller(slug: string) {
    return this.db.run({ mode: "public" }, async () => {
      const result = await this.db.tx().execute(sql`
        select ${sellerFields} from market.seller_profiles where slug=${slug} and is_public
      `);
      if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
      return publicSeller.parse(result.rows[0]);
    });
  }

  manage(
    ctx: SessionContext,
    query: z.output<typeof manageQuery>,
    platform = false,
  ) {
    const organization = platform ? null : activeOrganization(ctx);
    const status = query.status ?? (platform ? "en_moderacion" : null);
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute<{ cursorId: string }>(sql`
        ${this.manageSelect(ctx)}
        where (${organization}::uuid is null or l.organization_id=${organization}::uuid)
          and (${ctx.recintoId ?? null}::uuid is null or l.recinto_id=${ctx.recintoId ?? null}::uuid)
          and (${status}::text is null or l.status=${status})
          and (${query.cursor ?? null}::uuid is null or l.id<${query.cursor ?? null}::uuid)
        order by l.id desc limit ${query.limit + 1}
      `);
      const page = paged(result.rows, query.limit);
      return { ...page, items: page.items.map((row) => listing.parse(row)) };
    });
  }

  async managedRecord(ctx: SessionContext, id: string) {
    const result = await this.db
      .tx()
      .execute(sql`${this.manageSelect(ctx)} where l.id=${id}`);
    return listing.parse(result.rows[0]);
  }

  private manageSelect(ctx: SessionContext) {
    return sql`
      select l.id,l.id as "cursorId",${listed},l.status,l.recinto_id as "recintoId",l.row_version as "rowVersion",
        l.moderation_reason as "moderationReason",coalesce(l.suspended_by_org=core.current_org(),false) as "canResume",
        coalesce(rates.values,'[]'::jsonb) as tariffs
      from market.listings l ${associations}
      left join lateral (
        select jsonb_agg(${tariffFields} order by p.version_no desc) as values
        from market.price_lists p join market.offers o on o.price_list_id=p.id and o.listing_id=l.id
        where p.listing_id=l.id and (p.status <> 'reemplazada' or ${ctx.mode === "platform"})
      ) rates on true
    `;
  }
}
