import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  cycleCountDetail,
  cycleCountSession,
  type cycleCountInput,
  type cycleCountReading,
} from "@repo/contracts/agd/cycle-counts";
import type { setupPageQuery } from "@repo/contracts/agd/setup";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";
import {
  isoTime,
  itemIsDiscrete,
  requireWarehouseActor,
} from "./receipt.service.js";

const siteScope = (ctx: SessionContext) =>
  sql`w.organization_id=${requireWarehouseActor(ctx)}
    and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)`;
const pending = sql`(i.first_qty is null or (i.first_qty<>i.system_qty and i.second_qty is null))`;
const stage = sql`case when i.first_qty is null then 'conteo' when ${pending} then 'reconteo' else 'completa' end`;
const summary = sql`
  select s.id,w.code warehouse,s.status,${isoTime(sql`s.created_at`)} "openedAt",s.row_version "rowVersion",
    z.code zone,l.code location,o.trade_name owner,p.total,p.pending
  from wms.count_sessions s join wms.warehouses w on w.id=s.warehouse_id
  left join wms.zones z on z.id=s.zone_id
  left join wms.locations l on l.id=s.location_id
  left join core.organization_directory o on o.id=s.depositor_id
  cross join lateral (
    select count(*)::int total,count(*) filter (where ${pending})::int pending
    from wms.count_lines i where i.session_id=s.id
  ) p`;
type LockedSession = { id: string; status: string; rowVersion: number };

@Injectable()
export class CycleCountService extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }

  list(ctx: SessionContext, query: z.output<typeof setupPageQuery>) {
    this.requireReader(ctx);
    return this.db.run(ctx, async () => {
      const rows = await this.rows(sql`${summary}
        where ${siteScope(ctx)} and (${query.cursor ?? null}::uuid is null or s.id<${query.cursor ?? null})
        order by s.id desc limit ${query.limit + 1}`);
      const items = rows
        .slice(0, query.limit)
        .map((row) => cycleCountSession.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  read(ctx: SessionContext, id: string) {
    this.requireReader(ctx);
    return this.db.run(ctx, () => this.details(ctx, id), true);
  }

  open(ctx: SessionContext, body: z.output<typeof cycleCountInput>) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      await this.one(
        sql`select w.id from wms.warehouses w where w.id=${body.warehouseId} and ${siteScope(ctx)}`,
      );
      if (body.zoneId)
        await this.one(
          sql`select id from wms.zones where id=${body.zoneId} and warehouse_id=${body.warehouseId}`,
        );
      if (body.locationId)
        await this
          .one(sql`select l.id from wms.locations l join wms.zones z on z.id=l.zone_id
          where l.id=${body.locationId} and z.warehouse_id=${body.warehouseId}
            and (${body.zoneId ?? null}::uuid is null or z.id=${body.zoneId ?? null})`);
      if (body.ownerId)
        await this.one(sql`select h.id from wms.handling_units h
          join wms.locations l on l.id=h.location_id join wms.zones z on z.id=l.zone_id
          where h.organization_id=${org} and h.counterparty_org_id=${body.ownerId}
            and z.warehouse_id=${body.warehouseId} limit 1`);
      const session = await this.one(sql`
        insert into wms.count_sessions(organization_id,warehouse_id,zone_id,location_id,depositor_id,created_by)
        values(${org},${body.warehouseId},${body.zoneId ?? null},${body.locationId ?? null},${body.ownerId ?? null},${ctx.userId})
        returning id`);
      const lines = await this.rows(sql`
        insert into wms.count_lines(organization_id,session_id,location_id,handling_unit_id,unit_version,system_qty,created_by)
        select ${org},${session.id},h.location_id,h.id,h.row_version,h.quantity,${ctx.userId}
        from wms.handling_units h join wms.locations l on l.id=h.location_id join wms.zones z on z.id=l.zone_id
        where h.organization_id=${org} and z.warehouse_id=${body.warehouseId} and h.quantity>0
          and (${body.zoneId ?? null}::uuid is null or z.id=${body.zoneId ?? null})
          and (${body.locationId ?? null}::uuid is null or l.id=${body.locationId ?? null})
          and (${body.ownerId ?? null}::uuid is null or h.counterparty_org_id=${body.ownerId ?? null})
        order by h.id limit 1001 returning id`);
      if (!lines.length || lines.length > 1000)
        throw new AppError(
          422,
          "VALIDATION",
          lines.length
            ? "Reduce el alcance a 1.000 unidades por sesión."
            : "El alcance no contiene unidades ubicadas.",
        );
      await this.record(ctx, session.id, "opened");
      return this.details(ctx, session.id);
    });
  }

  register(
    ctx: SessionContext,
    lineId: string,
    expected: number,
    body: z.output<typeof cycleCountReading>,
  ) {
    return this.db.run(ctx, async () => {
      const session = await this.lock(
        ctx,
        sql`s.id=(select session_id from wms.count_lines where id=${lineId})`,
        expected,
      );
      if (session.status === "cerrada")
        throw new AppError(409, "INVALID_STATE");
      const line = await this.one<{
        stage: string;
        firstBy: string | null;
        discrete: boolean;
      }>(sql`
        select ${stage} stage,i.first_by "firstBy",${itemIsDiscrete} discrete
        from wms.count_lines i join wms.handling_units h on h.id=i.handling_unit_id
        join wms.lots t on t.id=h.lot_id join wms.items m on m.id=t.item_id where i.id=${lineId}`);
      if (body.stage !== line.stage)
        throw new AppError(409, "INVALID_STATE", "El turno de conteo cambió.");
      if (line.firstBy === ctx.userId)
        throw new AppError(
          422,
          "SAME_PERSON",
          "El reconteo requiere otra persona.",
        );
      if (line.discrete && !/^\d+(?:\.0+)?$/.test(body.quantity))
        throw new AppError(
          422,
          "VALIDATION",
          "Cuenta unidades enteras para este producto.",
        );
      const reading =
        body.stage === "conteo"
          ? sql`first_qty=${body.quantity},first_by=${ctx.userId},first_at=clock_timestamp()`
          : sql`second_qty=${body.quantity},second_by=${ctx.userId},second_at=clock_timestamp()`;
      await this
        .rows(sql`update wms.count_lines set ${reading},row_version=row_version+1,
        updated_at=clock_timestamp() where id=${lineId}`);
      await this.rows(sql`update wms.count_sessions s set status=case
        when not exists(select 1 from wms.count_lines i where i.session_id=s.id and ${pending}) then 'conciliada'
        when exists(select 1 from wms.count_lines i where i.session_id=s.id and i.first_qty<>i.system_qty and i.second_qty is null)
          then 'en_reconteo' else 'abierta' end, row_version=row_version+1,updated_at=clock_timestamp()
        where s.id=${session.id}`);
      await this.record(
        ctx,
        session.id,
        body.stage === "conteo" ? "counted" : "recounted",
        lineId,
      );
      return this.details(ctx, session.id);
    });
  }

  close(ctx: SessionContext, id: string, expected: number) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const session = await this.lock(ctx, sql`s.id=${id}`, expected);
      if (session.status !== "conciliada")
        throw new AppError(
          409,
          "INVALID_STATE",
          "Completa los conteos y reconteos antes de cerrar.",
        );
      await this
        .rows(sql`select h.id from wms.handling_units h join wms.count_lines i on i.handling_unit_id=h.id
        where i.session_id=${id} order by h.id for share of h`);
      await this
        .rows(sql`update wms.count_lines i set stale_at_close=h.row_version<>i.unit_version,
        row_version=i.row_version+1,updated_at=clock_timestamp() from wms.handling_units h
        where i.session_id=${id} and h.id=i.handling_unit_id`);
      await this
        .rows(sql`update wms.count_sessions set status='cerrada',closed_at=clock_timestamp(),
        closed_by=${ctx.userId},row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`);
      await this.record(ctx, id, "closed");
      await this.events.emit({
        name: "wms.count.closed",
        version: 1,
        organizationId: org,
        aggregateId: id,
        aggregateType: "count_session",
        payload: { id },
      });
      return this.details(ctx, id);
    });
  }

  private requireReader(ctx: SessionContext) {
    requireWarehouseActor(ctx);
    if (
      !ctx.permissions.has("wms.count.manage") &&
      !ctx.permissions.has("wms.count.execute")
    )
      throw new AppError(403, "FORBIDDEN");
  }

  private async lock(
    ctx: SessionContext,
    target: ReturnType<typeof sql>,
    expected: number,
  ) {
    const session = await this
      .one<LockedSession>(sql`select s.id,s.status,s.row_version "rowVersion"
      from wms.count_sessions s join wms.warehouses w on w.id=s.warehouse_id
      where ${siteScope(ctx)} and ${target} for update of s`);
    assertVersion(session, expected);
    return session;
  }

  private async details(ctx: SessionContext, id: string) {
    const session = await this.one(
      sql`${summary} where s.id=${id} and ${siteScope(ctx)}`,
    );
    const manager = ctx.permissions.has("wms.count.manage");
    const lines = await this.rows(sql`
      select i.id,l.code location,h.lpn,m.name description,m.uom_code uom,${stage} stage,
        (${ctx.permissions.has("wms.count.execute")} and ${session.status !== "cerrada"} and ${pending}
          and i.first_by is distinct from ${ctx.userId}::uuid) "canCount",
        coalesce(i.stale_at_close,h.row_version<>i.unit_version) stale,
        case when ${manager} then i.system_qty::text end expected,
        case when ${manager} then i.first_qty::text end as "first",
        case when ${manager} then i.second_qty::text end as "second",
        case when ${manager} and not ${pending}
          then (coalesce(i.second_qty,i.first_qty)-i.system_qty)::text end difference
      from wms.count_lines i join wms.handling_units h on h.id=i.handling_unit_id
      join wms.lots t on t.id=h.lot_id join wms.items m on m.id=t.item_id
      join wms.locations l on l.id=i.location_id where i.session_id=${id}
      order by l.code,h.lpn,i.id`);
    return cycleCountDetail.parse({ ...session, lines });
  }

  private record(
    ctx: SessionContext,
    id: string,
    action: string,
    line?: string,
  ) {
    return this.audit.record(ctx, {
      action: "wms.count." + action,
      entityType: line ? "wms_count_line" : "wms_count_session",
      entityId: line ?? id,
      result: "ok",
    });
  }
}
