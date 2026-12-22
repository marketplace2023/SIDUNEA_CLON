import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  charge,
  chargeOptions,
  chargeResult,
  type chargeInput,
} from "@repo/contracts/agd/operations";
import type { setupPageQuery } from "@repo/contracts/agd/setup";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";
import { contractScope } from "./contracts.service.js";
import { caracasDay, requireAgd } from "./site.service.js";

const fields = sql`a.id,k.code as "custodyCode",a.concept,a.charge_basis as "chargeBasis",a.quantity::text,
  lower(a.period)::text as "from",(upper(a.period)-1)::text as through,a.days,a.unit_price::text as "unitPrice",
  a.currency,a.amount::text,a.status,a.calculation,a.row_version as "rowVersion"`;
const relations = sql`from agd.custody_charges a join agd.custody_records k on k.id=a.custody_id
  join agd.deposit_contracts c on c.id=a.contract_id`;
type Contract = {
  id: string;
  currency: string;
  organizationId: string;
  depositorId: string;
  status: string;
};
type Input = z.output<typeof chargeInput>;

@Injectable()
export class ChargesService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  options(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const contract = await this.contract(ctx, id);
      const { rows } = await this.db.tx().execute(sql`
        select id,concept,charge_basis as "chargeBasis",unit_price::text as "unitPrice",uom_code as "uomCode"
        from agd.contract_rates where contract_id=${id} and charge_basis in ('unidad','unidad_dia') order by concept,id
      `);
      return chargeOptions.parse({ currency: contract.currency, rates: rows });
    });
  }

  list(
    ctx: SessionContext,
    id: string,
    query: z.output<typeof setupPageQuery>,
  ) {
    return this.db.run(ctx, async () => {
      await this.contract(ctx, id);
      const { rows } = await this.db.tx().execute(sql`
        select ${fields} ${relations} where a.contract_id=${id} and ${contractScope(ctx)}
          and (${query.cursor ?? null}::uuid is null or a.id<${query.cursor ?? null}) order by a.id desc limit ${query.limit + 1}
      `);
      const items = rows.slice(0, query.limit).map((row) => charge.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  calculate(ctx: SessionContext, body: Input) {
    const org = requireAgd(ctx);
    const rates = sql`array[${sql.join(
      body.rateIds.map((id) => sql`${id}::uuid`),
      sql`,`,
    )}]`;
    const period = sql`daterange(${body.from}::date,${body.through}::date,'[]')`;
    return this.db.run(ctx, async () => {
      const contract = await this.contract(ctx, body.contractId, org);
      if (["borrador", "en_revision", "anulado"].includes(contract.status))
        throw new AppError(
          422,
          "CONTRACT_NOT_ACTIVE",
          "El contrato debe haber entrado en vigencia para calcular cargos.",
        );
      const tx = this.db.tx();
      const valid = await tx.execute<{ dates: boolean; rates: number }>(sql`
        select (${body.through}::date<=${caracasDay} and ${body.through}::date-${body.from}::date<366) as dates,
          (select count(*)::int from agd.contract_rates where contract_id=${contract.id}
            and id=any(${rates}) and charge_basis in ('unidad','unidad_dia')) as rates
      `);
      if (!valid.rows[0]?.dates)
        throw new AppError(
          422,
          "VALIDATION",
          "Selecciona hasta 366 días y una fecha final que no sea posterior a hoy.",
        );
      if (valid.rows[0].rates !== body.rateIds.length)
        throw new AppError(
          422,
          "VALIDATION",
          "Selecciona tarifas de almacenaje o de entrada de este contrato.",
        );
      const overlap = await tx.execute(sql`
        select 1 from agd.custody_charges where contract_id=${contract.id} and status<>'anulado' and rate_id=any(${rates})
          and period && ${period} and period<>${period} limit 1
      `);
      if (overlap.rowCount)
        throw new AppError(
          409,
          "CHARGE_PERIOD_OVERLAP",
          "El período se solapa con cargos previos. Repite sus fechas o elige días sin calcular.",
        );
      await tx.execute(sql`
        with custody as (
          select k.id,k.lot_id,k.uom_code,k.received_qty,k.started_at,k.ended_at,
            (k.started_at at time zone 'America/Caracas') as local_start,
            (k.ended_at at time zone 'America/Caracas')::date as local_end,
            c.day_count_rule
          from agd.custody_records k join agd.deposit_contracts c on c.id=k.contract_id
          where c.id=${contract.id} and k.organization_id=${org} and k.status<>'en_proceso'
        ), per_day as (
          select k.id,b.day::date as day,k.day_count_rule,k.uom_code,
            k.received_qty+coalesce(changes.delta,0) as quantity
          from custody k
          cross join lateral generate_series(
            greatest(k.local_start::date,${body.from}::date)::timestamp,
            least(coalesce(k.local_end,${body.through}::date),${body.through}::date)::timestamp,
            interval '1 day'
          ) b(day)
          cross join lateral (
            select case when k.day_count_rule='periodos_24h'
              then (b.day::date+k.local_start::time) at time zone 'America/Caracas'
              else b.day at time zone 'America/Caracas' end as at
          ) boundary
          left join lateral (
            select sum(m.delta) as delta from wms.stock_moves m
            where m.lot_id=k.lot_id and m.performed_at>=k.started_at and m.kind in ('salida','devolucion','ajuste')
              and (m.performed_at<boundary.at or
                (k.day_count_rule='periodos_24h' and m.performed_at=boundary.at))
          ) changes on true
          where boundary.at<=clock_timestamp()
            and (k.day_count_rule='calendario_entrada_incluida' or k.ended_at is null or boundary.at<k.ended_at)
        ), segments as (
          select id,day_count_rule,uom_code,min(day) as first_day,max(day) as last_day,quantity,count(*)::int as days
          from (
            select *,day-(row_number() over(partition by id,quantity order by day))::int as section
            from per_day where quantity>0
          ) active group by id,day_count_rule,uom_code,quantity,section
        ), storage as (
          select s.id,s.uom_code,s.day_count_rule,max(s.quantity) as quantity,sum(s.days)::int as days,
            sum(s.quantity*s.days) as billable,
            jsonb_agg(jsonb_build_object('from',s.first_day,'through',s.last_day,'quantity',s.quantity::text,'days',s.days)
              order by s.first_day) as segments
          from segments s group by s.id,s.uom_code,s.day_count_rule
        ), bases as (
          select id,uom_code,quantity,days,billable,${period} as period,'unidad_dia' as basis,
            jsonb_build_object('dayCountRule',day_count_rule,'segments',segments) as calculation from storage
          union all
          select id,uom_code,received_qty,null,received_qty,null,'unidad',
            jsonb_build_object('dayCountRule',null,'segments','[]'::jsonb)
          from custody where local_start::date between ${body.from}::date and ${body.through}::date
        )
        insert into agd.custody_charges(organization_id,counterparty_org_id,contract_id,custody_id,rate_id,source_id,
          concept,charge_basis,period,quantity,days,unit_price,currency,amount,calculation,created_by)
        select ${org},${contract.depositorId},${contract.id},b.id,r.id,b.id,r.concept,r.charge_basis,b.period,
          b.quantity,b.days,r.unit_price,${contract.currency},round(b.billable*r.unit_price,2),b.calculation,${ctx.userId}
        from bases b join agd.contract_rates r on r.contract_id=${contract.id} and r.id=any(${rates})
          and r.charge_basis=b.basis and (r.uom_code is null or r.uom_code=b.uom_code)
        on conflict do nothing
      `);
      const { rows } = await tx.execute<{ amount: string; total: string }>(sql`
        select ${fields},sum(a.amount) over()::text as total ${relations}
        where a.contract_id=${contract.id} and a.rate_id=any(${rates}) and a.status<>'anulado'
          and (a.period=${period} or (a.period is null and (k.started_at at time zone 'America/Caracas')::date
            between ${body.from}::date and ${body.through}::date))
        order by a.charge_basis desc,k.code,a.id
      `);
      await this.audit.record(ctx, {
        action: "agd.charge.calculated",
        entityType: "deposit_contract",
        entityId: contract.id,
        result: "ok",
      });
      return chargeResult.parse({
        items: rows.map((row) => charge.parse(row)),
        total: rows[0]?.total ?? "0.00",
        currency: contract.currency,
      });
    });
  }

  approve(ctx: SessionContext, id: string, version: number) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const { rows } = await tx.execute(sql`
        select ${fields} ${relations} where a.id=${id} and a.organization_id=${org} and ${contractScope(ctx)}
        for update of a
      `);
      if (!rows[0]) throw new AppError(404, "NOT_FOUND");
      const item = charge.parse(rows[0]);
      if (item.status === "aprobado") return item;
      assertVersion(item, version);
      if (item.status !== "calculado")
        throw new AppError(
          409,
          "INVALID_STATE",
          "Solo se pueden aprobar cargos calculados.",
        );
      await tx.execute(sql`
        update agd.custody_charges set status='aprobado',approved_by=${ctx.userId},approved_at=clock_timestamp(),
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "agd.charge.approved",
        entityType: "custody_charge",
        entityId: id,
        result: "ok",
      });
      await this.outbox.emit({
        organizationId: org,
        name: "agd.charge.approved",
        version: 1,
        aggregateType: "custody_charge",
        aggregateId: id,
        payload: { chargeId: id },
      });
      const updated = await tx.execute(
        sql`select ${fields} ${relations} where a.id=${id}`,
      );
      return charge.parse(updated.rows[0]);
    });
  }

  private async contract(ctx: SessionContext, id: string, owner?: string) {
    const { rows } = await this.db.tx().execute<Contract>(sql`
      select c.id,c.currency,c.status,c.organization_id as "organizationId",c.counterparty_org_id as "depositorId"
      from agd.deposit_contracts c where c.id=${id} and ${contractScope(ctx)}
        ${owner ? sql`and c.organization_id=${owner} for update of c` : sql``}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }
}
