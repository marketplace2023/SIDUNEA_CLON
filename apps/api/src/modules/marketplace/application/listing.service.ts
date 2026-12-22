import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  category,
  sellerProfile,
  type categoryBody,
  type listingBody,
  type moderateBody,
  type sellerBody,
  type tariffBody,
} from "@repo/contracts/market/catalog";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { activeOrganization, assertVersion } from "../../identity/index.js";
import {
  CatalogQueryService,
  categoryFields,
  localDay,
  searchable,
} from "./catalog-query.service.js";

const profileFields = sql`id,slug,headline,description,coverage,row_version as "rowVersion"`;
type ListingState = {
  id: string;
  organization_id: string;
  catalog_item_id: string;
  recinto_id: string | null;
  status: string;
  mode: string;
  suspended_by_org: string | null;
  rowVersion: number;
  title: string;
};

@Injectable()
export class ListingService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
    private readonly catalog: CatalogQueryService,
  ) {}

  ownProfile(ctx: SessionContext) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const result = await this.db
        .tx()
        .execute(
          sql`select ${profileFields} from market.seller_profiles where organization_id=${org}`,
        );
      return result.rows[0] ? sellerProfile.parse(result.rows[0]) : null;
    });
  }

  profile(
    ctx: SessionContext,
    request: z.output<typeof sellerBody>,
    expected?: number,
  ) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      await this.verifyCompany(org);
      const previous = (
        await tx.execute<{ id: string; rowVersion: number }>(sql`
        select id,row_version as "rowVersion" from market.seller_profiles where organization_id=${org} for update
      `)
      ).rows[0];
      if (expected !== undefined) {
        if (!previous) throw new AppError(404, "NOT_FOUND");
        assertVersion(previous, expected);
      } else if (previous)
        throw new AppError(409, "CONFLICT", "La empresa ya tiene un perfil.");
      const coverage = sql`array[${sql.join(
        [...new Set(request.coverage)].map((name) => sql`${name}`),
        sql`,`,
      )}]::text[]`;
      const result = previous
        ? await tx.execute(sql`
        update market.seller_profiles set slug=${request.slug},headline=${request.headline},description=${request.description},
        coverage=${coverage},row_version=row_version+1,updated_at=clock_timestamp() where id=${previous.id} returning ${profileFields}
      `)
        : await tx.execute(sql`
        insert into market.seller_profiles(organization_id,slug,headline,description,coverage,is_public,created_by)
        values(${org},${request.slug},${request.headline},${request.description},${coverage},true,${ctx.userId}) returning ${profileFields}
      `);
      const saved = sellerProfile.parse(result.rows[0]);
      await this.audit.record(ctx, {
        action: previous ? "market.seller.update" : "market.seller.create",
        entityType: "seller_profile",
        entityId: saved.id,
        result: "ok",
      });
      return saved;
    });
  }

  category(
    ctx: SessionContext,
    body: z.output<typeof categoryBody>,
    id?: string,
    expected?: number,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      if (id && expected !== undefined) {
        const current = (
          await tx.execute<{ rowVersion: number }>(sql`
          select row_version as "rowVersion" from market.categories where id=${id} for update
        `)
        ).rows[0];
        if (!current) throw new AppError(404, "NOT_FOUND");
        assertVersion(current, expected);
      }
      const result = id
        ? await tx.execute(sql`
        update market.categories set slug=${body.slug},name=${body.name},engine=${body.engine},sort=${body.sort},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id} returning ${categoryFields}
      `)
        : await tx.execute(sql`
        insert into market.categories(slug,name,engine,sort,created_by)
        values(${body.slug},${body.name},${body.engine},${body.sort},${ctx.userId}) returning ${categoryFields}
      `);
      const output = category.parse(result.rows[0]);
      await this.audit.record(ctx, {
        action: id ? "market.category.update" : "market.category.create",
        entityType: "category",
        entityId: output.id,
        result: "ok",
      });
      return output;
    });
  }

  draft(
    ctx: SessionContext,
    body: z.output<typeof listingBody>,
    id?: string,
    expected?: number,
  ) {
    const org = activeOrganization(ctx);
    if (body.tariff && !ctx.permissions.has("market.price.manage"))
      throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const current = id ? await this.lock(ctx, id, expected) : undefined;
      if (current && !["borrador", "rechazada"].includes(current.status))
        throw new AppError(409, "INVALID_STATE");
      if (ctx.recintoId && body.recintoId !== ctx.recintoId)
        throw new AppError(403, "FORBIDDEN");
      const profile = await tx.execute(
        sql`select id from market.seller_profiles where organization_id=${org}`,
      );
      if (!profile.rowCount)
        throw new AppError(
          422,
          "SELLER_PROFILE_REQUIRED",
          "Crea primero el perfil del prestador.",
        );
      const category = (
        await tx.execute<{ engine: string }>(
          sql`select engine from market.categories where id=${body.categoryId}`,
        )
      ).rows[0];
      if (!category)
        throw new AppError(
          422,
          "VALIDATION",
          "Selecciona una categoría disponible.",
        );
      if (
        !(
          await tx.execute(
            sql`select code from core.uom where code=${body.uomCode}`,
          )
        ).rowCount
      )
        throw new AppError(
          422,
          "VALIDATION",
          "Selecciona una unidad disponible.",
        );
      if (
        body.recintoId &&
        !(
          await tx.execute(
            sql`select id from core.recintos where id=${body.recintoId} and organization_id=${org} and active`,
          )
        ).rowCount
      )
        throw new AppError(404, "NOT_FOUND");
      const search = searchable(body.title + " " + body.description);
      if (current) {
        await tx.execute(sql`
          update market.catalog_items set name=${body.title},description=${body.description},kind=${body.kind},executor=${category.engine},
            row_version=row_version+1,updated_at=clock_timestamp() where id=${current.catalog_item_id}
        `);
        await tx.execute(sql`
          update market.catalog_variants set name=${body.title},uom_code=${body.uomCode},
            row_version=row_version+1,updated_at=clock_timestamp() where catalog_item_id=${current.catalog_item_id}
        `);
        await tx.execute(sql`
          update market.listings set slug=${body.slug},title=${body.title},recinto_id=${body.recintoId},mode=${body.mode},
            search_text=${search},status='borrador',row_version=row_version+1,updated_at=clock_timestamp() where id=${current.id}
        `);
        await tx.execute(
          sql`delete from market.listing_categories where listing_id=${current.id}`,
        );
      }
      let listingId = current?.id;
      if (!listingId) {
        const item = (
          await tx.execute<{ id: string }>(sql`
          insert into market.catalog_items(organization_id,code,name,description,kind,executor,created_by)
          values(${org},uuidv7()::text,${body.title},${body.description},${body.kind},${category.engine},${ctx.userId}) returning id
        `)
        ).rows[0]!;
        await tx.execute(sql`
          insert into market.catalog_variants(organization_id,catalog_item_id,sku,name,uom_code,created_by)
          values(${org},${item.id},${body.slug},${body.title},${body.uomCode},${ctx.userId})
        `);
        listingId = (
          await tx.execute<{ id: string }>(sql`
          insert into market.listings(organization_id,catalog_item_id,slug,title,recinto_id,mode,search_text,created_by)
          values(${org},${item.id},${body.slug},${body.title},${body.recintoId},${body.mode},${search},${ctx.userId}) returning id
        `)
        ).rows[0]!.id;
      }
      await tx.execute(sql`
        insert into market.listing_categories(listing_id,category_id,organization_id) values(${listingId},${body.categoryId},${org})
      `);
      if (body.tariff) {
        const prior = await tx.execute(
          sql`select id from market.price_lists where listing_id=${listingId} and status='vigente'`,
        );
        if (prior.rowCount)
          throw new AppError(
            409,
            "INVALID_STATE",
            "Registra la nueva tarifa en la sección de precios.",
          );
        await this.insertTariff(
          org,
          ctx.userId,
          listingId,
          body.tariff,
          "vigente",
        );
      }
      await this.audit.record(ctx, {
        action: current ? "market.listing.update" : "market.listing.create",
        entityType: "listing",
        entityId: listingId,
        result: "ok",
      });
      return this.catalog.managedRecord(ctx, listingId);
    });
  }

  submit(ctx: SessionContext, id: string, expected: number) {
    return this.db.run(ctx, async () => {
      const row = await this.lock(ctx, id, expected);
      if (!["borrador", "rechazada"].includes(row.status))
        throw new AppError(409, "INVALID_STATE");
      await this.validatePublication(row);
      return this.setState(
        ctx,
        row,
        "en_moderacion",
        "market.listing.submitted",
      );
    });
  }

  moderate(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof moderateBody>,
  ) {
    return this.db.run(ctx, async () => {
      const row = await this.lock(ctx, id, expected, true);
      const states = {
        approve: ["en_moderacion", "publicada"],
        reject: ["en_moderacion", "rechazada"],
        suspend: ["publicada", "suspendida"],
        resume: ["suspendida", "publicada"],
      } as const;
      const [from, to] = states[body.action];
      if (
        row.status !== from ||
        (body.action === "resume" && row.suspended_by_org !== ctx.orgId)
      )
        throw new AppError(409, "INVALID_STATE");
      if (to === "publicada") await this.validatePublication(row);
      const event =
        body.action === "reject"
          ? "market.listing.rejected"
          : body.action === "suspend"
            ? "market.listing.suspended"
            : "market.listing.published";
      return this.setState(ctx, row, to, event, body.reason);
    });
  }

  changeVisibility(
    ctx: SessionContext,
    id: string,
    expected: number,
    action: "suspend" | "resume",
    reason?: string,
  ) {
    return this.db.run(ctx, async () => {
      const row = await this.lock(ctx, id, expected);
      if (action === "suspend" && row.status === "publicada")
        return this.setState(
          ctx,
          row,
          "suspendida",
          "market.listing.suspended",
          reason,
        );
      if (
        action !== "resume" ||
        row.status !== "suspendida" ||
        row.suspended_by_org !== ctx.orgId
      )
        throw new AppError(409, "INVALID_STATE");
      await this.validatePublication(row);
      return this.setState(ctx, row, "publicada", "market.listing.published");
    });
  }

  async lock(
    ctx: SessionContext,
    id: string,
    expected?: number,
    platform = false,
  ) {
    const org = platform ? null : activeOrganization(ctx);
    const tx = this.db.tx();
    const row = (
      await tx.execute<ListingState>(sql`
      select id,organization_id,catalog_item_id,recinto_id,status,mode,suspended_by_org,row_version as "rowVersion",title
      from market.listings where id=${id} and (${org}::uuid is null or organization_id=${org}::uuid)
        and (${ctx.recintoId ?? null}::uuid is null or recinto_id=${ctx.recintoId ?? null}::uuid)
      for update
    `)
    ).rows[0];
    if (!row) throw new AppError(404, "NOT_FOUND");
    if (expected !== undefined) assertVersion(row, expected);
    return row;
  }

  async insertTariff(
    org: string,
    userId: string,
    listingId: string,
    tariff: z.output<typeof tariffBody>,
    status: "borrador" | "vigente",
  ) {
    const tx = this.db.tx();
    if (
      !(
        await tx.execute(
          sql`select code from core.currencies where code=${tariff.currency}`,
        )
      ).rowCount
    )
      throw new AppError(
        422,
        "VALIDATION",
        "Selecciona una moneda disponible.",
      );
    const result = await tx.execute<{ id: string }>(sql`
      insert into market.price_lists(organization_id,listing_id,name,currency,version_no,valid_from,valid_until,status,created_by)
      values(${org},${listingId},'Tarifa',${tariff.currency},
        (select coalesce(max(version_no),0)+1 from market.price_lists where listing_id=${listingId}),
        ${tariff.validFrom},${tariff.validUntil},${status},${userId}) returning id
    `);
    const id = result.rows[0]!.id;
    await tx.execute(sql`
      insert into market.offers(organization_id,price_list_id,listing_id,variant_id,charge_basis,unit_price,min_quantity,created_by)
      select ${org},${id},l.id,v.id,${tariff.chargeBasis},${tariff.amount},${tariff.minimum},${userId}
      from market.listings l join market.catalog_variants v on v.catalog_item_id=l.catalog_item_id where l.id=${listingId}
    `);
    return id;
  }

  async syncVisibility(row: ListingState, visible: boolean) {
    const tx = this.db.tx();
    await tx.execute(
      sql`update market.catalog_items set is_public=${visible} where id=${row.catalog_item_id}`,
    );
    await tx.execute(
      sql`update market.catalog_variants set is_public=${visible} where catalog_item_id=${row.catalog_item_id}`,
    );
    await tx.execute(
      sql`update market.listing_categories set is_public=${visible} where listing_id=${row.id}`,
    );
    await tx.execute(
      sql`update market.price_lists set is_public=(${visible} and status='vigente') where listing_id=${row.id}`,
    );
    await tx.execute(
      sql`update market.offers o set is_public=p.is_public from market.price_lists p where p.id=o.price_list_id and p.listing_id=${row.id}`,
    );
    await tx.execute(
      sql`update market.availability_slots set is_public=${visible} where listing_id=${row.id}`,
    );
  }

  private async verifyCompany(org: string) {
    const result = await this.db.tx().execute<{
      status: string;
      kind: string;
    }>(sql`
      select status,kind from core.organizations where id=${org} for share
    `);
    if (
      result.rows[0]?.status !== "verificada" ||
      result.rows[0].kind === "plataforma"
    )
      throw new AppError(
        422,
        "SELLER_NOT_VERIFIED",
        "La empresa debe estar verificada para publicar servicios.",
      );
  }

  private async validatePublication(row: ListingState) {
    await this.verifyCompany(row.organization_id);
    if (row.mode === "cotizacion") return;
    const result = await this.db.tx().execute(sql`
      select 1 from market.price_lists p join market.offers o on o.price_list_id=p.id
      where p.listing_id=${row.id} and p.status='vigente' and p.valid_from<=${localDay}
        and (p.valid_until is null or p.valid_until>=${localDay}) limit 1
    `);
    if (!result.rowCount)
      throw new AppError(
        422,
        "VALIDATION",
        "Completa la tarifa vigente antes de enviar la publicación.",
        [
          {
            path: "tariff",
            message:
              "Indica la base de cobro, el importe, la moneda y la vigencia.",
          },
        ],
      );
  }

  private async setState(
    ctx: SessionContext,
    row: ListingState,
    status: "en_moderacion" | "publicada" | "rechazada" | "suspendida",
    event: string,
    reason?: string,
  ) {
    const tx = this.db.tx();
    await tx.execute(sql`
      update market.listings set status=${status},is_public=${status === "publicada"},
        suspended_by_org=${status === "suspendida" ? ctx.orgId : null},moderation_reason=${reason ?? null},
        moderated_by=case when ${ctx.mode === "platform"} then ${ctx.userId}::uuid else moderated_by end,
        row_version=row_version+1,updated_at=clock_timestamp() where id=${row.id}
    `);
    if ((row.status === "publicada") !== (status === "publicada"))
      await this.syncVisibility(row, status === "publicada");
    await this.audit.record(
      { ...ctx, orgId: row.organization_id },
      {
        action: event,
        entityType: "listing",
        entityId: row.id,
        result: "ok",
        reason,
      },
    );
    await this.outbox.emit({
      name: event,
      version: 1,
      organizationId: row.organization_id,
      aggregateType: "listing",
      aggregateId: row.id,
      payload: {
        listingId: row.id,
        title: row.title,
        status,
        ...(reason ? { reason } : {}),
      },
    });
    return this.catalog.managedRecord(ctx, row.id);
  }
}
