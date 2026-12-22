import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  layout,
  warehouse,
  zone,
  location,
  type warehouseInput,
  type zoneInput,
  type locationInput,
  type locationEdit,
} from "@repo/contracts/agd/setup";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";

const locationCols = sql`id,code,max_handling_units as "maxHandlingUnits",max_weight_kg::text as "maxWeightKg",
  blocked_reason as "blockedReason",row_version as "rowVersion"`;

@Injectable()
export class LayoutService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  list(ctx: SessionContext) {
    const org = this.organization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const facilities = await tx.execute(sql`
        select id,code,name from core.recintos where organization_id=${org} and kind='almacen' and active
          and id=coalesce(${ctx.recintoId ?? null}::uuid,id) order by name,id
      `);
      const warehouses = await tx.execute(sql`
        select w.id,w.code,w.name,w.recinto_id as "recintoId",
          coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'code',z.code,'kind',z.kind,
            'locations',coalesce((select jsonb_agg(to_jsonb(l) order by l.code)
              from (select ${locationCols} from wms.locations where zone_id=z.id) l),'[]'::jsonb)) order by z.code)
            from wms.zones z where z.warehouse_id=w.id),'[]'::jsonb) as zones
        from wms.warehouses w where w.organization_id=${org}
          and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id) order by w.code,w.id
      `);
      return layout.parse({
        facilities: facilities.rows,
        warehouses: warehouses.rows,
      });
    });
  }

  createWarehouse(ctx: SessionContext, body: z.output<typeof warehouseInput>) {
    const org = this.organization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const facility = await tx.execute(sql`
        select id from core.recintos where id=${body.recintoId} and organization_id=${org} and kind='almacen' and active
          and id=coalesce(${ctx.recintoId ?? null}::uuid,id) for share
      `);
      if (!facility.rowCount) throw new AppError(404, "NOT_FOUND");
      const result = await tx.execute(sql`
        insert into wms.warehouses(organization_id,recinto_id,code,name,created_by)
        values(${org},${body.recintoId},${body.code},${body.name},${ctx.userId}) returning id,code,name,recinto_id as "recintoId"
      `);
      const item = warehouse.parse({ ...result.rows[0], zones: [] });
      await this.record(ctx, "warehouse", item.id, "created");
      return item;
    });
  }

  createZone(ctx: SessionContext, body: z.output<typeof zoneInput>) {
    const org = this.organization(ctx);
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        insert into wms.zones(organization_id,warehouse_id,code,kind,created_by)
        select w.organization_id,w.id,${body.code},${body.kind},${ctx.userId} from wms.warehouses w
        join core.recintos r on r.id=w.recinto_id and r.active
        where w.id=${body.warehouseId} and w.organization_id=${org} and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)
        returning id,code,kind
      `);
      if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
      const item = zone.parse({ ...result.rows[0], locations: [] });
      await this.record(ctx, "zone", item.id, "created");
      return item;
    });
  }

  createLocation(ctx: SessionContext, body: z.output<typeof locationInput>) {
    const org = this.organization(ctx);
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        insert into wms.locations(organization_id,zone_id,code,max_handling_units,max_weight_kg,blocked_reason,created_by)
        select w.organization_id,z.id,${body.code},${body.maxHandlingUnits},${body.maxWeightKg},${body.blockedReason},${ctx.userId}
        from wms.zones z join wms.warehouses w on w.id=z.warehouse_id join core.recintos r on r.id=w.recinto_id and r.active
        where z.id=${body.zoneId} and w.organization_id=${org} and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)
        returning ${locationCols}
      `);
      if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
      const item = location.parse(result.rows[0]);
      await this.record(ctx, "location", item.id, "created");
      return item;
    });
  }

  editLocation(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof locationEdit>,
  ) {
    const org = this.organization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const found = await tx.execute<{ rowVersion: number }>(sql`
        select l.row_version as "rowVersion" from wms.locations l join wms.zones z on z.id=l.zone_id
        join wms.warehouses w on w.id=z.warehouse_id where l.id=${id} and l.organization_id=${org}
          and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id) for update of l
      `);
      if (!found.rows[0]) throw new AppError(404, "NOT_FOUND");
      assertVersion(found.rows[0], expected);
      const occupancy = await tx.execute<{ fits: boolean }>(sql`
        select count(*)<=${body.maxHandlingUnits}::int
          and (${body.maxWeightKg}::numeric is null or (count(*)=count(gross_weight_kg)
            and coalesce(sum(gross_weight_kg),0)<=${body.maxWeightKg}::numeric)) as fits
        from wms.handling_units where location_id=${id} and quantity>0
      `);
      if (!occupancy.rows[0]?.fits)
        throw new AppError(
          422,
          "LOCATION_CAPACITY_EXCEEDED",
          "La capacidad y el peso deben cubrir las unidades ubicadas.",
        );
      const result = await tx.execute(sql`
        update wms.locations set max_handling_units=${body.maxHandlingUnits},max_weight_kg=${body.maxWeightKg},
          blocked_reason=${body.blockedReason},updated_at=clock_timestamp(),row_version=row_version+1
        where id=${id} returning ${locationCols}
      `);
      await this.record(ctx, "location", id, "updated");
      return location.parse(result.rows[0]);
    });
  }

  private organization(ctx: SessionContext) {
    if (ctx.orgKind !== "agd" || !ctx.orgId)
      throw new AppError(403, "FORBIDDEN");
    return ctx.orgId;
  }

  private record(
    ctx: SessionContext,
    entity: string,
    id: string,
    action: string,
  ) {
    return this.audit.record(ctx, {
      action: `wms.${entity}.${action}`,
      entityType: `wms_${entity}`,
      entityId: id,
      result: "ok",
    });
  }
}
