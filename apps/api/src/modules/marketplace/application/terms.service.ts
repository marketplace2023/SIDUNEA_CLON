import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  availabilitySlot,
  type availabilityReplace,
  type tariffBody,
} from "@repo/contracts/market/catalog";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { activeOrganization, assertVersion } from "../../identity/index.js";
import { CatalogQueryService, localDay } from "./catalog-query.service.js";
import { ListingService } from "./listing.service.js";

@Injectable()
export class TermsService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly listings: ListingService,
    private readonly catalog: CatalogQueryService,
  ) {}

  addTariff(
    ctx: SessionContext,
    listingId: string,
    expected: number,
    body: z.output<typeof tariffBody>,
  ) {
    return this.db.run(ctx, async () => {
      const listing = await this.listings.lock(ctx, listingId, expected);
      if (listing.mode !== "tarifa" || listing.status === "en_moderacion")
        throw new AppError(409, "INVALID_STATE");
      const tariff = await this.listings.insertTariff(
        listing.organization_id,
        ctx.userId,
        listingId,
        body,
        "borrador",
      );
      await this.touch(listingId);
      await this.audit.record(ctx, {
        action: "market.price.create",
        entityType: "price_list",
        entityId: tariff,
        result: "ok",
      });
      return this.catalog.managedRecord(ctx, listingId);
    });
  }

  activate(ctx: SessionContext, id: string, expected: number) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const records = await tx.execute<{ listing_id: string }>(sql`
        select listing_id from market.price_lists where id=${id} and organization_id=${org}
      `);
      const listingId = records.rows[0]?.listing_id;
      if (!listingId) throw new AppError(404, "NOT_FOUND");
      const listing = await this.listings.lock(ctx, listingId);
      const term = (
        await tx.execute<{
          valid_from: string;
          valid_until: string | null;
          status: string;
          expired: boolean;
          rowVersion: number;
        }>(sql`
        select valid_from,valid_until,status,row_version as "rowVersion",coalesce(valid_until<${localDay},false) as expired
        from market.price_lists where id=${id} for update
      `)
      ).rows[0]!;
      assertVersion(term, expected);
      if (
        term.status !== "borrador" ||
        term.expired ||
        listing.mode !== "tarifa" ||
        listing.status === "en_moderacion"
      )
        throw new AppError(409, "INVALID_STATE");
      // Preserve prices already in force and leave scheduled prices untouched if they conflict.
      await tx.execute(sql`
        update market.price_lists set
          status=case when valid_from>=${term.valid_from}::date then 'reemplazada' else status end,
          valid_until=case when valid_from<${term.valid_from}::date then ${term.valid_from}::date-1 else valid_until end,
          row_version=row_version+1,updated_at=clock_timestamp()
        where listing_id=${listingId} and status='vigente' and valid_from<=${localDay}
          and ${term.valid_from}::date>=${localDay}
          and daterange(valid_from,valid_until,'[]') && daterange(${term.valid_from}::date,${term.valid_until}::date,'[]')
      `);
      await tx.execute(sql`
        update market.price_lists set status='vigente',row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.listings.syncVisibility(
        listing,
        listing.status === "publicada",
      );
      await this.touch(listingId);
      await this.audit.record(ctx, {
        action: "market.price.activate",
        entityType: "price_list",
        entityId: id,
        result: "ok",
      });
      return this.catalog.managedRecord(ctx, listingId);
    });
  }

  slots(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      await this.listings.lock(ctx, id);
      return this.readSlots(id);
    });
  }

  replaceSlots(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof availabilityReplace>,
  ) {
    return this.db.run(ctx, async () => {
      const listing = await this.listings.lock(ctx, id, expected);
      const tx = this.db.tx();
      const reserved = await tx.execute(
        sql`select id from market.availability_slots where listing_id=${id} and committed>0 for update`,
      );
      if (reserved.rowCount)
        throw new AppError(
          409,
          "INVALID_STATE",
          "Hay franjas con capacidad reservada.",
        );
      await tx.execute(
        sql`delete from market.availability_slots where listing_id=${id}`,
      );
      for (const slot of body.slots)
        await tx.execute(sql`
        insert into market.availability_slots(organization_id,listing_id,period,capacity,is_public,created_by)
        values(${listing.organization_id},${id},tstzrange(${slot.start},${slot.end},'[)'),${slot.capacity},${listing.status === "publicada"},${ctx.userId})
      `);
      await this.touch(id);
      await this.audit.record(ctx, {
        action: "market.availability.update",
        entityType: "listing",
        entityId: id,
        result: "ok",
      });
      return this.readSlots(id);
    });
  }

  private async readSlots(id: string) {
    const rows = await this.db.tx().execute(sql`
      select id,to_char(lower(period) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as start,
      to_char(upper(period) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as end,
      capacity::text,committed::text from market.availability_slots where listing_id=${id} order by lower(period)
    `);
    return rows.rows.map((row) => availabilitySlot.parse(row));
  }

  private async touch(id: string) {
    await this.db
      .tx()
      .execute(
        sql`update market.listings set row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`,
      );
  }
}
