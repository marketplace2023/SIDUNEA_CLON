import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  stockAdjustment,
  type adjustmentApproval,
  type adjustmentInput,
} from "@repo/contracts/agd/cycle-counts";
import type { setupPageQuery } from "@repo/contracts/agd/setup";
import { quarantineEvidence } from "@repo/contracts/agd/reception";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";
import { requireWarehouseActor } from "./receipt.service.js";

const source = sql`from wms.count_lines i join wms.count_sessions s on s.id=i.session_id
  join wms.warehouses w on w.id=s.warehouse_id join wms.handling_units h on h.id=i.handling_unit_id
  join wms.lots lot on lot.id=h.lot_id join wms.items m on m.id=lot.item_id`;
const fields = sql`a.id,h.lpn,w.code warehouse,a.delta::text,m.uom_code uom,a.cause,
  case when a.approved_at is null then 'solicitado' else 'aprobado' end status,a.row_version "rowVersion"`;
const evidence = sql`from docs.release_versions r join docs.document_versions v on v.id=r.id
  join docs.documents d on d.id=v.document_id
  where d.organization_id=core.current_org() and d.type_code='AGD-WMS-DOC-INF-012'`;
const scope = (
  ctx: SessionContext,
) => sql`w.organization_id=${requireWarehouseActor(ctx)}
  and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)`;

@Injectable()
export class AdjustmentService extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }

  list(ctx: SessionContext, query: z.output<typeof setupPageQuery>) {
    const filter = scope(ctx);
    if (
      !ctx.permissions.has("wms.adjustment.request") &&
      !ctx.permissions.has("wms.adjustment.approve")
    )
      throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const rows = await this.rows(sql`select ${fields} ${source}
        join wms.adjustments a on a.count_line_id=i.id where ${filter}
          and (${query.cursor ?? null}::uuid is null or a.id<${query.cursor ?? null})
        order by a.id desc limit ${query.limit + 1}`);
      const items = rows
        .slice(0, query.limit)
        .map((row) => stockAdjustment.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  evidence(ctx: SessionContext) {
    requireWarehouseActor(ctx);
    return this.db.run(ctx, async () =>
      (
        await this.rows(sql`
      select v.id,d.code||' · '||d.title title ${evidence} order by d.code,v.id
    `)
      ).map((row) => quarantineEvidence.parse(row)),
    );
  }

  request(ctx: SessionContext, body: z.output<typeof adjustmentInput>) {
    const filter = scope(ctx);
    return this.db.run(ctx, async () => {
      const line = await this.one<{ ready: boolean; delta: string }>(sql`
        select (s.status='cerrada' and i.stale_at_close=false and i.unit_version=h.row_version
          and i.second_qty is not null and i.second_qty<>i.system_qty) ready,
          (i.second_qty-i.system_qty)::text delta ${source} where i.id=${body.countLineId} and ${filter} for share of h
      `);
      if (!line.ready)
        throw new AppError(
          409,
          "INVALID_STATE",
          "El ajuste exige una diferencia vigente de un reconteo cerrado.",
        );
      await this.checkEvidence(body.versionId);
      const saved = await this
        .one(sql`insert into wms.adjustments(organization_id,count_line_id,delta,cause,version_id,requested_by,created_by)
        values(core.current_org(),${body.countLineId},${line.delta},${body.cause},${body.versionId},${ctx.userId},${ctx.userId}) returning id`);
      await this.record(ctx, saved.id, "requested");
      return this.result(ctx, saved.id);
    });
  }

  approve(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof adjustmentApproval>,
  ) {
    const filter = scope(ctx);
    return this.db.run(ctx, async () => {
      const adjustment = await this.one<{
        rowVersion: number;
        approved: boolean;
        requester: string;
        versionId: string;
        unitId: string;
        unitVersion: number;
        lotId: string;
        delta: string;
        cause: string;
      }>(sql`select a.row_version "rowVersion",a.approved_at is not null approved,a.requested_by requester,
        a.version_id "versionId",h.id "unitId",i.unit_version "unitVersion",h.lot_id "lotId",a.delta::text,a.cause ${source}
        join wms.adjustments a on a.count_line_id=i.id where a.id=${id} and ${filter} for update of a`);
      assertVersion(adjustment, expected);
      if (adjustment.approved) throw new AppError(409, "INVALID_STATE");
      if (adjustment.requester === ctx.userId)
        throw new AppError(422, "SAME_PERSON");
      const increase = Number(adjustment.delta) > 0;
      if (increase)
        await this
          .one(sql`select s.id from agd.agd_sites s join agd.deposit_contracts c on c.site_id=s.id
          join agd.custody_records k on k.contract_id=c.id
          where k.lot_id=${adjustment.lotId} and s.organization_id=core.current_org() for update of s`);
      const custody = await this.one<{
        id: string;
        site: string;
        uom: string;
      }>(sql`
        select k.id,c.site_id site,k.uom_code uom from agd.custody_records k
        join agd.deposit_contracts c on c.id=k.contract_id where k.lot_id=${adjustment.lotId}
          and k.organization_id=core.current_org() for update of k`);
      const available = await this
        .rows(sql`select k.id from agd.custody_records k where k.id=${custody.id}
        and k.received_qty+k.adjusted_qty-k.released_qty+${adjustment.delta}::numeric >=
          (select coalesce(sum(r.quantity),0) from agd.custody_reservations r
            where r.custody_id=k.id and r.status='activa' and r.expires_at>clock_timestamp())`);
      if (!available.length)
        throw new AppError(
          409,
          "STOCK_UNAVAILABLE",
          "El ajuste dejaría un saldo inferior al reservado en custodia.",
        );
      const unit = await this.one<{
        id: string;
        location: string | null;
        state: string;
        measured: boolean;
        empty: boolean;
      }>(sql`
        select id,location_id location,stock_status state,gross_weight_kg is not null measured,
          quantity+${adjustment.delta}::numeric=0 empty from wms.handling_units
        where id=${adjustment.unitId} and organization_id=core.current_org() for update`);
      const eligible = await this
        .rows(sql`select id from wms.handling_units where id=${unit.id}
        and row_version=${adjustment.unitVersion} and reserved=0
        and stock_status in ('recepcion','disponible') and quantity+${adjustment.delta}::numeric>=0`);
      if (!eligible.length)
        throw new AppError(
          409,
          "INVALID_STATE",
          "La unidad cambió, está reservada o requiere resolver su estado.",
        );
      if (!unit.empty && unit.measured && !body.grossWeightKg)
        throw new AppError(
          422,
          "VALIDATION",
          "Registra el nuevo peso bruto medido.",
        );
      const gross = unit.empty ? null : (body.grossWeightKg ?? null);
      if (unit.location) {
        await this.one(
          sql`select id from wms.locations where id=${unit.location} for update`,
        );
        await this.one(
          sql`select l.id from wms.locations l where l.id=${unit.location}
          and (${unit.empty} or l.max_weight_kg is null or (${gross}::numeric is not null and
            not exists(select 1 from wms.handling_units h where h.location_id=l.id and h.id<>${unit.id} and h.quantity>0 and h.gross_weight_kg is null) and
            coalesce((select sum(h.gross_weight_kg) from wms.handling_units h where h.location_id=l.id and h.id<>${unit.id} and h.quantity>0),0)+${gross}::numeric<=l.max_weight_kg))`,
          "El nuevo peso supera la capacidad de la ubicación o está pendiente de medir.",
        );
      }
      if (increase) {
        await this.one(
          sql`select s.id from agd.agd_sites s where s.id=${custody.site}
          and s.capacity_uom=${custody.uom} and s.capacity_units>=${adjustment.delta}::numeric+
            (select coalesce(sum(k.received_qty+k.adjusted_qty-k.released_qty),0) from agd.custody_records k
              join agd.deposit_contracts c on c.id=k.contract_id where c.site_id=s.id)
            +(select coalesce(sum(l.expected_qty),0) from agd.deposit_contracts c
              join agd.inbound_orders i on i.contract_id=c.id and i.status in ('autorizada','en_recepcion')
              join agd.inbound_lines l on l.inbound_order_id=i.id where c.site_id=s.id)`,
          "El aumento excede la capacidad del recinto.",
        );
      }
      await this.checkEvidence(adjustment.versionId);
      const nextStatus = unit.empty ? "baja" : unit.state;
      const nextLocation = unit.empty ? null : unit.location;
      await this
        .rows(sql`update wms.handling_units set quantity=quantity+${adjustment.delta}::numeric,
        stock_status=${nextStatus},location_id=${nextLocation},gross_weight_kg=${gross},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${unit.id}`);
      await this
        .rows(sql`insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,
        from_location_id,to_location_id,from_status,to_status,source_type,source_id,reason,performed_by,created_by)
        select organization_id,counterparty_org_id,id,lot_id,'ajuste',${adjustment.delta},${unit.location},${nextLocation},
          ${unit.state},${nextStatus},'stock_adjustment',${id},${adjustment.cause},${ctx.userId},${ctx.userId}
        from wms.handling_units where id=${unit.id}`);
      await this
        .rows(sql`update agd.custody_records set adjusted_qty=adjusted_qty+${adjustment.delta}::numeric,
        status=case when received_qty+adjusted_qty+${adjustment.delta}::numeric=released_qty then 'liberado'
          when status='liberado' then 'en_custodia' else status end,
        ended_at=case when received_qty+adjusted_qty+${adjustment.delta}::numeric=released_qty then clock_timestamp() end,
        row_version=row_version+1,updated_at=clock_timestamp() where id=${custody.id}`);
      await this
        .rows(sql`update wms.adjustments set approved_by=${ctx.userId},approved_at=clock_timestamp(),
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`);
      await this.record(ctx, id, "approved");
      await this.events.emit({
        name: "wms.adjustment.approved",
        version: 1,
        organizationId: requireWarehouseActor(ctx),
        aggregateId: id,
        aggregateType: "stock_adjustment",
        payload: { id, handlingUnitId: unit.id },
      });
      return this.result(ctx, id);
    });
  }

  private async checkEvidence(id: string) {
    await this.one(
      sql`select v.id ${evidence} and v.id=${id} for share of d,v`,
      "Selecciona un acta de ajuste aprobada y vigente del AGD.",
    );
  }

  private async result(ctx: SessionContext, id: string) {
    return stockAdjustment.parse(
      await this.one(sql`select ${fields} ${source}
      join wms.adjustments a on a.count_line_id=i.id where a.id=${id} and ${scope(ctx)}`),
    );
  }

  private record(ctx: SessionContext, id: string, action: string) {
    return this.audit.record(ctx, {
      action: "wms.adjustment." + action,
      entityType: "wms_adjustment",
      entityId: id,
      result: "ok",
    });
  }
}
