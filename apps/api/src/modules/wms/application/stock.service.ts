import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  handlingUnit,
  kardexMovement,
  placementChoice,
  quarantineEvidence,
  type kardexQuery,
  type putawayInput,
  type quarantineInput,
  type quarantineResolutionInput,
  type splitInput,
  type unitsQuery,
} from "@repo/contracts/agd/reception";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";
import {
  isoTime,
  itemIsDiscrete,
  requireWarehouseActor,
} from "./receipt.service.js";

const activeAtLocation = sql`location_id=l.id and quantity>0`;
const relations = sql`
  from wms.handling_units h join wms.lots t on t.id=h.lot_id join wms.items m on m.id=t.item_id
  join wms.receipt_lines rl on rl.id=t.receipt_line_id join wms.receipts r on r.id=rl.receipt_id
  join wms.warehouses w on w.id=r.warehouse_id left join wms.locations l on l.id=h.location_id
`;
const fields = sql`h.id,h.lpn,h.sscc,t.code as lot,m.name as description,h.quantity::text,m.uom_code as uom,
  h.stock_status as "stockStatus",l.code as location,r.warehouse_id as "warehouseId",h.row_version as "rowVersion",
  case when h.stock_status='cuarentena' then (
    select json_build_object('id',q.id,'reason',q.reason) from wms.quarantine_cases q
    where q.handling_unit_id=h.id and q.resolved_at is null
  ) end as "openQuarantine"`;
const reviewEvidence = sql`from docs.release_versions active
  join docs.document_versions v on v.id=active.id join docs.documents d on d.id=v.document_id
  where d.organization_id=core.current_org() and d.type_code='AGD-WMS-DOC-INF-006'`;
const splitCount = (quantity: ReturnType<typeof sql>) =>
  sql`case when ${itemIsDiscrete} then ${quantity} else 1 end`;
const sums = sql`from wms.receipt_lines l join wms.items m on m.id=l.item_id
  join wms.receipt_counts a on a.receipt_line_id=l.id and a.attempt=1
  left join wms.receipt_counts b on b.receipt_line_id=l.id and b.attempt=2
  cross join lateral (select coalesce(b.quantity,a.quantity)-coalesce(b.damaged,a.damaged) as good,
    coalesce(b.damaged,a.damaged) as damaged) q`;

function stockScope(ctx: SessionContext) {
  return sql`h.organization_id=${requireWarehouseActor(ctx)} and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)`;
}
type PlacementLoad = {
  id: string;
  kind: "almacenaje" | "cuarentena";
  units: number;
  weight: string | null;
  cargoClass: string;
};
type LockedUnit = z.output<typeof handlingUnit> & {
  lotId: string;
  locationId: string | null;
  grossWeight: string | null;
  cargoClass: string;
  depositorId: string;
  reserved: string;
};

@Injectable()
export class StockService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {}

  choices(ctx: SessionContext, warehouseId: string) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select l.id,l.code,z.code as zone,z.kind,l.max_handling_units as "maxUnits",l.max_weight_kg::text as "maxWeightKg",
          (select count(*)::int from wms.handling_units where ${activeAtLocation}) as "usedUnits"
        from wms.locations l join wms.zones z on z.id=l.zone_id join wms.warehouses w on w.id=z.warehouse_id
        where w.id=${warehouseId} and w.organization_id=${org}
          and w.recinto_id=coalesce(${ctx.recintoId ?? null}::uuid,w.recinto_id)
          and z.kind in ('almacenaje','cuarentena') and l.blocked_reason is null order by z.code,l.code,l.id
      `);
      return rows.map((row) => placementChoice.parse(row));
    });
  }

  list(ctx: SessionContext, query: z.output<typeof unitsQuery>) {
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select ${fields} ${relations} where ${stockScope(ctx)}
          and (${query.receiptId ?? null}::uuid is null or r.id=${query.receiptId ?? null})
          and (${query.lpn ?? null}::text is null or h.lpn=upper(${query.lpn ?? null}))
          and (${query.sscc ?? null}::text is null or h.sscc=${query.sscc ?? null})
          and (${query.cursor ?? null}::uuid is null or h.id<${query.cursor ?? null})
        order by h.id desc limit ${query.limit + 1}
      `);
      const items = rows
        .slice(0, query.limit)
        .map((row) => handlingUnit.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  kardex(ctx: SessionContext, query: z.output<typeof kardexQuery>) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        with visible as not materialized (
          select s.id,s.performed_at,s.kind,s.delta::text,s.handling_unit_id,
            w.code as warehouse,dir.trade_name as owner,s.counterparty_org_id as "ownerId",
            t.code as lot,h.lpn,m.uom_code as uom,s.from_status as "fromStatus",
            s.to_status as "toStatus",s.from_location_id,s.to_location_id,s.reason
          ${relations}
          join wms.stock_moves s on s.handling_unit_id=h.id
            and s.lot_id=t.id and s.organization_id=h.organization_id
          left join core.organization_directory dir on dir.id=s.counterparty_org_id
          where ${stockScope(ctx)}
            and s.organization_id=${org}
            and (${query.ownerId ?? null}::uuid is null or s.counterparty_org_id=${query.ownerId ?? null})
            and (${query.owner ?? null}::text is null or strpos(lower(dir.trade_name),lower(${query.owner ?? null}))>0)
            and (${query.lot ?? null}::text is null or t.code=${query.lot ?? null})
            and (${query.lpn ?? null}::text is null or h.lpn=${query.lpn ?? null})
            and (${query.from ?? null}::date is null
              or s.performed_at>=(${query.from ?? null}::date::timestamp at time zone 'America/Caracas'))
            and (${query.through ?? null}::date is null
              or s.performed_at<((${query.through ?? null}::date+1)::timestamp at time zone 'America/Caracas'))
        ), page as (
          select v.* from visible v
          where (${query.cursor ?? null}::uuid is null or (v.performed_at,v.id)<(
            select anchor.performed_at,anchor.id from visible anchor where anchor.id=${query.cursor ?? null}
          ))
          order by v.performed_at desc,v.id desc limit ${query.limit + 1}
        )
        select v.*,${isoTime(sql`v.performed_at`)} as "performedAt",
          origin.code as "fromLocation",destination.code as "toLocation",
          (select sum(history.delta)::text from wms.stock_moves history
            where history.organization_id=${org} and history.handling_unit_id=v.handling_unit_id
              and (history.performed_at,history.id)<=(v.performed_at,v.id)) as balance
        from page v
        left join wms.locations origin on origin.id=v.from_location_id
        left join wms.locations destination on destination.id=v.to_location_id
        order by v.performed_at desc,v.id desc
      `);
      const items = rows
        .slice(0, query.limit)
        .map((row) => kardexMovement.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  async receive(
    ctx: SessionContext,
    receipt: {
      id: string;
      code: string;
      warehouseId: string;
      depositorId: string;
    },
    storageLocationId?: string,
    quarantineLocationId?: string,
  ) {
    const org = requireWarehouseActor(ctx);
    const tx = this.db.tx();
    const counts = await tx.execute<{ good: number; damaged: number }>(sql`
      select coalesce(sum(case when q.good>0 then ${splitCount(sql`q.good`)} else 0 end),0)::float8 as good,
        coalesce(sum(case when q.damaged>0 then ${splitCount(sql`q.damaged`)} else 0 end),0)::float8 as damaged
      ${sums} where l.receipt_id=${receipt.id}
    `);
    const numbers = counts.rows[0]!;
    if (numbers.good + numbers.damaged > 10000)
      throw new AppError(
        422,
        "RECEIPT_TOO_LARGE",
        "La confirmación admite hasta 10.000 unidades de manejo por recepción.",
      );
    const loads: PlacementLoad[] = [];
    if (storageLocationId && numbers.good)
      loads.push({
        id: storageLocationId,
        kind: "almacenaje",
        units: numbers.good,
        weight: null,
        cargoClass: "general",
      });
    if (quarantineLocationId && numbers.damaged)
      loads.push({
        id: quarantineLocationId,
        kind: "cuarentena",
        units: numbers.damaged,
        weight: null,
        cargoClass: "general",
      });
    await this.checkLocations(ctx, receipt.warehouseId, loads);
    const lotRows = await tx.execute<{
      id: string;
      code: string;
      receiptLineId: string;
    }>(sql`
      insert into wms.lots(organization_id,counterparty_org_id,item_id,code,receipt_line_id,external_ref,created_by)
      select ${org},${receipt.depositorId},m.id,${receipt.code}||'-L'||l.line_no,l.id,source.bl_reference,${ctx.userId}
      ${sums} join agd.inbound_lines source on source.id=l.source_line_id
      where l.receipt_id=${receipt.id} and q.good+q.damaged>0 returning id,code,receipt_line_id as "receiptLineId"
    `);
    await tx.execute(sql`
      with allocation as (
        select uuidv7() as id,t.id as lot_id,
          case when ${itemIsDiscrete} then 1 else part.quantity end as quantity,
          case when part.damaged then 'cuarentena' when ${storageLocationId ?? null}::uuid is not null then 'disponible' else 'recepcion' end as status,
          case when part.damaged then ${quarantineLocationId ?? null}::uuid else ${storageLocationId ?? null}::uuid end as location_id
        ${sums} join wms.lots t on t.receipt_line_id=l.id
          cross join lateral (values(q.good,false),(q.damaged,true)) part(quantity,damaged)
          cross join lateral generate_series(1,case when part.quantity<=0 then 0 else (${splitCount(sql`part.quantity`)})::int end) units
        where l.receipt_id=${receipt.id}
      ), inventory as (
        insert into wms.handling_units(id,organization_id,counterparty_org_id,lpn,lot_id,quantity,stock_status,location_id,created_by)
        select id,${org},${receipt.depositorId},'HU-'||upper(replace(id::text,'-','')),lot_id,quantity,status,location_id,${ctx.userId}
        from allocation returning id,lot_id,quantity,stock_status,location_id
      ), movements as (
        insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,to_location_id,to_status,
          source_type,source_id,performed_by,created_by)
        select ${org},${receipt.depositorId},id,lot_id,'entrada',quantity,location_id,stock_status,'receipt',${receipt.id},
          ${ctx.userId},${ctx.userId} from inventory
      )
      insert into wms.quarantine_cases(organization_id,counterparty_org_id,handling_unit_id,reason,opened_by,created_by)
      select ${org},${receipt.depositorId},id,'Daño registrado en la recepción',${ctx.userId},${ctx.userId}
      from inventory where stock_status='cuarentena'
    `);
    return lotRows.rows;
  }

  putaway(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof putawayInput>,
  ) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const unit = await this.lockUnit(ctx, id, expected);
      if (
        !["recepcion", "disponible", "cuarentena"].includes(unit.stockStatus) ||
        Number(unit.reserved) > 0 ||
        Number(unit.quantity) <= 0
      )
        throw new AppError(
          409,
          "INVALID_STATE",
          "La unidad no puede ubicarse en su estado actual.",
        );
      const kind =
        unit.stockStatus === "cuarentena" ? "cuarentena" : "almacenaje";
      const weight = body.grossWeightKg ?? unit.grossWeight;
      await this.checkLocations(
        ctx,
        unit.warehouseId,
        [
          {
            id: body.locationId,
            kind,
            units: 1,
            weight,
            cargoClass: unit.cargoClass,
          },
        ],
        id,
        unit.locationId,
      );
      const status = kind === "cuarentena" ? "cuarentena" : "disponible";
      await tx.execute(sql`
        update wms.handling_units set location_id=${body.locationId},gross_weight_kg=${weight},stock_status=${status},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await tx.execute(sql`
        insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,from_location_id,to_location_id,
          from_status,to_status,source_type,source_id,performed_by,created_by)
        values(${org},${unit.depositorId},${id},${unit.lotId},'ubicacion',0,${unit.locationId},${body.locationId},
          ${unit.stockStatus},${status},'handling_unit',${id},${ctx.userId},${ctx.userId})
      `);
      await this.audit.record(ctx, {
        action: "wms.stock.putaway",
        entityType: "wms_handling_unit",
        entityId: id,
        result: "ok",
      });
      const updated = await tx.execute(
        sql`select ${fields} ${relations} where h.id=${id} and ${stockScope(ctx)}`,
      );
      return handlingUnit.parse(updated.rows[0]);
    });
  }

  split(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof splitInput>,
  ) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const unit = await this.lockUnit(ctx, id, expected);
      if (
        !["recepcion", "disponible"].includes(unit.stockStatus) ||
        Number(unit.reserved) > 0
      )
        throw new AppError(
          409,
          "INVALID_STATE",
          "Solo se puede dividir una unidad libre en recepción o disponible.",
        );
      const remainingKg = body.weights?.remainingKg ?? null;
      const splitKg = body.weights?.splitKg ?? null;
      if (unit.grossWeight && !body.weights)
        throw new AppError(
          422,
          "VALIDATION",
          "Registra el peso medido de las dos partes.",
        );
      const result = await tx.execute<{
        remaining: string;
        totalWeight: string | null;
        validQuantity: boolean;
      }>(sql`
        select (${unit.quantity}::numeric-${body.quantity}::numeric)::text as remaining,
          (${remainingKg}::numeric+${splitKg}::numeric)::text as "totalWeight",
          (${body.quantity}::numeric<${unit.quantity}::numeric
            and (${unit.uom} not in ('PAL','CAJ','UND') or trunc(${body.quantity}::numeric)=${body.quantity}::numeric)) as "validQuantity"
      `);
      const amounts = result.rows[0]!;
      if (!amounts.validQuantity)
        throw new AppError(
          422,
          "VALIDATION",
          "La parte debe ser menor a la unidad y entera para mercancía indivisible.",
        );
      if (unit.locationId)
        await this.checkLocations(
          ctx,
          unit.warehouseId,
          [
            {
              id: unit.locationId,
              kind: "almacenaje",
              units: 2,
              weight: amounts.totalWeight,
              cargoClass: unit.cargoClass,
            },
          ],
          id,
        );
      const child = await tx.execute<{ id: string }>(sql`
        with identifier as (select uuidv7() as id)
        insert into wms.handling_units(id,organization_id,counterparty_org_id,lpn,lot_id,
          quantity,gross_weight_kg,stock_status,location_id,created_by)
        select id,${org},${unit.depositorId},'HU-'||upper(replace(id::text,'-','')),
          ${unit.lotId},${body.quantity},${splitKg},${unit.stockStatus},${unit.locationId},${ctx.userId}
        from identifier returning id
      `);
      const childId = child.rows[0]!.id;
      await tx.execute(sql`
        update wms.handling_units set quantity=${amounts.remaining},gross_weight_kg=${remainingKg},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await tx.execute(sql`
        insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,
          from_location_id,to_location_id,from_status,to_status,source_type,source_id,performed_by,created_by)
        values
          (${org},${unit.depositorId},${id},${unit.lotId},'division',-${body.quantity}::numeric,
            ${unit.locationId},${unit.locationId},${unit.stockStatus},${unit.stockStatus},'handling_unit_split',${childId},${ctx.userId},${ctx.userId}),
          (${org},${unit.depositorId},${childId},${unit.lotId},'division',${body.quantity},
            null,${unit.locationId},null,${unit.stockStatus},'handling_unit_split',${childId},${ctx.userId},${ctx.userId})
      `);
      await this.audit.record(ctx, {
        action: "wms.stock.split",
        entityType: "wms_handling_unit",
        entityId: id,
        result: "ok",
      });
      const updated = await tx.execute(sql`
        select ${fields} ${relations} where h.id in (${id},${childId}) and ${stockScope(ctx)}
      `);
      return {
        original: handlingUnit.parse(updated.rows.find((row) => row.id === id)),
        child: handlingUnit.parse(
          updated.rows.find((row) => row.id === childId),
        ),
      };
    });
  }

  registerSscc(
    ctx: SessionContext,
    id: string,
    expected: number,
    sscc: string,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const unit = await this.lockUnit(ctx, id, expected);
      if (unit.sscc === sscc) return handlingUnit.parse(unit);
      if (unit.sscc || ["despachado", "baja"].includes(unit.stockStatus))
        throw new AppError(
          409,
          "INVALID_STATE",
          "El SSCC ya está asignado o la unidad ya salió del almacén.",
        );
      await tx.execute(sql`
        update wms.handling_units set sscc=${sscc},row_version=row_version+1,
          updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "wms.stock.sscc.register",
        entityType: "wms_handling_unit",
        entityId: id,
        result: "ok",
      });
      return handlingUnit.parse({
        ...unit,
        sscc,
        rowVersion: unit.rowVersion + 1,
      });
    });
  }

  quarantineEvidence(ctx: SessionContext) {
    requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select v.id,d.code||' · '||d.title as title ${reviewEvidence} order by d.code,v.id
      `);
      return rows.map((row) => quarantineEvidence.parse(row));
    });
  }

  quarantine(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof quarantineInput>,
  ) {
    const org = requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const unit = await this.lockUnit(ctx, id, expected);
      if (
        !["recepcion", "disponible", "preparado"].includes(unit.stockStatus) ||
        Number(unit.quantity) <= 0
      )
        throw new AppError(
          409,
          "INVALID_STATE",
          "La unidad no se puede poner en cuarentena en su estado actual.",
        );
      if (body.locationId)
        await this.quarantinePlacement(
          ctx,
          unit,
          body.locationId,
          "cuarentena",
        );
      const tx = this.db.tx();
      const result = await tx.execute<{ id: string }>(sql`
        insert into wms.quarantine_cases(organization_id,counterparty_org_id,handling_unit_id,reason,opened_by,created_by)
        values (${org},${unit.depositorId},${id},${body.reason},${ctx.userId},${ctx.userId}) returning id
      `);
      const caseId = result.rows[0]!.id;
      await tx.execute(sql`
        update wms.reservations set status='liberada',quarantine_case_id=${caseId},
          row_version=row_version+1,updated_at=clock_timestamp()
        where handling_unit_id=${id} and organization_id=${org} and status='activa'
      `);
      return this.changeQuarantine(
        ctx,
        unit,
        caseId,
        body.locationId ?? unit.locationId,
        "cuarentena",
        body.reason,
      );
    });
  }

  resolveQuarantine(
    ctx: SessionContext,
    caseId: string,
    expected: number,
    body: z.output<typeof quarantineResolutionInput>,
  ) {
    requireWarehouseActor(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const result = await tx.execute<{ unitId: string; openedBy: string }>(sql`
        select h.id as "unitId",q.opened_by as "openedBy" ${relations}
        join wms.quarantine_cases q on q.handling_unit_id=h.id
        where q.id=${caseId} and ${stockScope(ctx)}
      `);
      const record = result.rows[0];
      if (!record) throw new AppError(404, "NOT_FOUND");
      const unit = await this.lockUnit(ctx, record.unitId, expected);
      if (
        unit.openQuarantine?.id !== caseId ||
        unit.stockStatus !== "cuarentena" ||
        Number(unit.quantity) <= 0
      )
        throw new AppError(
          409,
          "INVALID_STATE",
          "La cuarentena ya no está abierta.",
        );
      if (record.openedBy === ctx.userId)
        throw new AppError(
          422,
          "VALIDATION",
          "Otra persona debe resolver la cuarentena.",
        );
      await this.quarantinePlacement(ctx, unit, body.locationId, "almacenaje");
      const evidence = await tx.execute(sql`
        select v.id ${reviewEvidence} and v.id=${body.versionId} for share of d,v
      `);
      if (!evidence.rows.length)
        throw new AppError(
          422,
          "VALIDATION",
          "Selecciona un acta de cuarentena aprobada y vigente de este AGD.",
        );
      await tx.execute(sql`
        update wms.quarantine_cases set resolution=${body.resolution},resolution_version_id=${body.versionId},
          resolved_by=${ctx.userId},resolved_at=clock_timestamp(),row_version=row_version+1,updated_at=clock_timestamp()
        where id=${caseId} and resolved_at is null
      `);
      return this.changeQuarantine(
        ctx,
        unit,
        caseId,
        body.locationId,
        "disponible",
        body.resolution,
      );
    });
  }

  private quarantinePlacement(
    ctx: SessionContext,
    unit: LockedUnit,
    id: string,
    kind: PlacementLoad["kind"],
  ) {
    return this.checkLocations(
      ctx,
      unit.warehouseId,
      [
        {
          id,
          kind,
          units: 1,
          weight: unit.grossWeight,
          cargoClass: unit.cargoClass,
        },
      ],
      unit.id,
      unit.locationId,
    );
  }

  private async changeQuarantine(
    ctx: SessionContext,
    unit: LockedUnit,
    caseId: string,
    locationId: string | null,
    status: "cuarentena" | "disponible",
    reason: string,
  ) {
    const org = requireWarehouseActor(ctx);
    const tx = this.db.tx();
    const opened = status === "cuarentena";
    await tx.execute(sql`
      update wms.handling_units set stock_status=${status},location_id=${locationId},reserved=0,
        row_version=row_version+1,updated_at=clock_timestamp() where id=${unit.id}
    `);
    await tx.execute(sql`
      insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,kind,delta,
        from_location_id,to_location_id,from_status,to_status,source_type,source_id,reason,performed_by,created_by)
      values (${org},${unit.depositorId},${unit.id},${unit.lotId},'cambio_estado',0,
        ${unit.locationId},${locationId},${unit.stockStatus},${status},'quarantine_case',${caseId},${reason},${ctx.userId},${ctx.userId})
    `);
    await this.audit.record(ctx, {
      action: opened ? "wms.quarantine.open" : "wms.quarantine.resolve",
      entityType: "wms_quarantine_case",
      entityId: caseId,
      result: "ok",
    });
    await this.events.emit({
      name: opened ? "wms.stock.quarantined" : "wms.stock.quarantine_resolved",
      version: 1,
      organizationId: org,
      aggregateType: "quarantine_case",
      aggregateId: caseId,
      payload: { handlingUnitId: unit.id, lotId: unit.lotId },
    });
    const updated = await tx.execute(
      sql`select ${fields} ${relations} where h.id=${unit.id} and ${stockScope(ctx)}`,
    );
    return handlingUnit.parse(updated.rows[0]);
  }

  private async lockUnit(ctx: SessionContext, id: string, expected: number) {
    const { rows } = await this.db.tx().execute<LockedUnit>(sql`
      select ${fields},h.lot_id as "lotId",h.location_id as "locationId",h.gross_weight_kg::text as "grossWeight",
        m.cargo_class as "cargoClass",h.counterparty_org_id as "depositorId",h.reserved::text
      ${relations} where h.id=${id} and ${stockScope(ctx)} for update of h
    `);
    const unit = rows[0];
    if (!unit) throw new AppError(404, "NOT_FOUND");
    assertVersion(unit, expected);
    return unit;
  }

  private async checkLocations(
    ctx: SessionContext,
    warehouseId: string,
    loads: PlacementLoad[],
    movingId?: string,
    origin?: string | null,
  ) {
    if (!loads.length) return;
    const tx = this.db.tx();
    const ids = [
      ...new Set([
        ...loads.map((load) => load.id),
        ...(origin ? [origin] : []),
      ]),
    ];
    const locked = await tx.execute<{
      id: string;
      kind: string;
      blocked: boolean;
      allowed: string[];
    }>(sql`
      select l.id,z.kind,l.blocked_reason is not null as blocked,z.allowed_cargo_classes as allowed
      from wms.locations l join wms.zones z on z.id=l.zone_id
      where z.warehouse_id=${warehouseId} and l.organization_id=${requireWarehouseActor(ctx)}
        and l.id in (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`,`,
        )})
      order by l.id for update of l
    `);
    for (const load of loads) {
      const location = locked.rows.find((row) => row.id === load.id);
      if (
        !location ||
        location.blocked ||
        location.kind !== load.kind ||
        !location.allowed.includes(load.cargoClass)
      )
        throw new AppError(
          422,
          "LOCATION_NOT_ELIGIBLE",
          "La ubicación está bloqueada o no admite esta mercancía y condición.",
        );
      const { rows } = await tx.execute<{
        fits: boolean;
        weightFits: boolean;
      }>(sql`
        select (count(h.id)+${load.units}::int<=l.max_handling_units) as fits,
          (l.max_weight_kg is null or (${load.weight}::numeric is not null and count(h.id)=count(h.gross_weight_kg)
            and coalesce(sum(h.gross_weight_kg),0)+${load.weight}::numeric<=l.max_weight_kg)) as "weightFits"
        from wms.locations l left join wms.handling_units h on h.location_id=l.id and h.quantity>0
          and h.id is distinct from ${movingId ?? null}::uuid
        where l.id=${load.id} group by l.id
      `);
      if (!rows[0]?.fits)
        throw new AppError(
          422,
          "LOCATION_CAPACITY_EXCEEDED",
          "La ubicación no tiene espacio para esas unidades de manejo.",
        );
      if (!rows[0]?.weightFits)
        throw new AppError(
          422,
          "LOCATION_WEIGHT_LIMIT",
          "Registra el peso de las unidades y revisa el límite de la ubicación.",
        );
    }
  }
}
