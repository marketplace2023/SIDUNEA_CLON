import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import { specialRegimes } from "@repo/contracts/customs/regimes";
import { Database } from "../../../platform/db/database.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { ready } from "./transit.service.js";

const instant = (column: SQL) => sql`to_json(${column})#>>'{}'`;
const today = sql`(now() at time zone 'America/Caracas')::date`;
const company = (column: SQL) =>
  sql`coalesce((select d.trade_name from core.organization_directory d where d.id=${column}),'Cliente')`;

@Injectable()
export class RegimeRecords {
  constructor(private readonly db: Database) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  list(ctx: SessionContext) {
    const site = sql`(${ctx.recintoId ?? null}::uuid is null or c.recinto_id=${ctx.recintoId ?? null})`;
    return this.db.run(ctx, async () => {
      const guarantees = await this
        .rows(sql`select g.id,g.kind,g.issuer,g.number,g.amount::text,g.currency,g.valid_until::text as until,${company(sql`g.counterparty_org_id`)} as company,g.counterparty_org_id as "companyId",g.version_id as "versionId",
x.available::text,x.usable,g.status,g.review_note as note,g.recorded_by=${ctx.userId} as mine,
(select coalesce(json_agg(json_build_object('kind',m.kind,'amount',m.amount::text,'reference',m.reference,'at',m.created_at,'transit',t.number) order by m.id desc),'[]')
 from customs.guarantee_movements m join customs.transit_operations t on t.id=m.transit_id where m.guarantee_id=g.id) as movements
from customs.transit_guarantees g join customs.guarantee_balances x on x.guarantee_id=g.id order by g.id desc limit 200`);
      const transits = await this
        .rows(sql`select t.id,t.case_id as "caseId",c.code as "case",d.id as "declarationId",d.registry_number as declaration,b.number as bill,t.number,t.status,d.office_code as origin,t.destination_office as destination,
g.issuer||' · '||g.number as guarantee,t.carrier,t.vehicle_plate as plate,t.driver_name as driver,t.driver_national_id as "driverId",t.route,
coalesce(a.packages,d.packages)::text as packages,coalesce((select sum(l.weight_kg) from customs.final_lines l where l.declaration_id=d.id),d.gross_weight_kg)::text as weight,
t.status='garantizado' and coalesce((select s.settled from customs.duty_state s where s.declaration_id=d.id),false) and ${ready} as ready,
t.status='en_transito' and t.due_at<now() as overdue,
case when t.departed_at is not null then json_build_object('seal',t.departure_seal,'at',t.departed_at,'dueAt',t.due_at,'by',t.departed_name) end as departure,
case when t.arrived_at is not null then json_build_object('seal',t.arrival_seal,'packages',t.arrival_packages::text,'weight',t.arrival_weight_kg::text,'at',t.arrived_at,'by',t.arrived_name,'note',t.arrival_note) end as arrival,
coalesce(t.departed_by=${ctx.userId},false) as "departedByMe",coalesce(t.arrived_by=${ctx.userId},false) as "arrivedByMe",t.differences,t.resolution,
(select json_build_object('kind',m.kind,'reference',m.reference,'amount',m.amount::text,'currency',g.currency) from customs.guarantee_movements m where m.transit_id=t.id and m.kind<>'afectacion') as message
from customs.transit_operations t join customs.customs_cases c on c.id=t.case_id join customs.declarations d on d.id=t.declaration_id join customs.bills_of_lading b on b.id=d.bl_id join customs.transit_guarantees g on g.id=t.guarantee_id
left join customs.recognition_acts a on a.declaration_id=d.id where ${site} order by t.id desc limit 200`);
      const accounts = await this
        .rows(sql`select a.id,a.case_id as "caseId",c.code as "case",a.number,b.number as bill,e.registry_number as entry,a.uom_code as uom,x.packages::text,x.committed::text,x.dispatched::text,x.balance::text,x.available::text,
a.suspended_amount::text as suspended,a.currency,a.opened_on::text as "openedOn",a.due_on::text as "dueOn",a.due_on-${today} as "daysLeft",
(select json_agg(json_build_object('line',l.line_no,'description',l.description,'tariff',l.tariff_code,'uom',l.uom_code,'quantity',l.quantity::text,'available',l.available::text) order by l.line_no) from customs.bonded_line_balances l where l.account_id=a.id) as lines,
(select json_agg(json_build_object('kind',m.kind,'reference',m.reference,'packages',m.packages::text,'at',m.at) order by m.at,m.kind) from (
 select 'ingreso' as kind,e.registry_number as reference,a.packages,a.created_at as at
 union all select d.procedure,d.registry_number,coalesce(r.packages,d.packages),d.registered_at from customs.declarations d left join customs.recognition_acts r on r.declaration_id=d.id where d.previous_id=e.id and d.ex_warehouse and d.status in ('registrada','validada')
 union all select 'despacho',p.number,u.quantity,u.created_at from customs.exit_pass_usages u join customs.exit_passes p on p.id=u.pass_id join customs.declarations d on d.id=p.declaration_id where d.previous_id=e.id and d.ex_warehouse and u.reversed_at is null) m) as movements
from customs.bonded_accounts a join customs.customs_cases c on c.id=a.case_id join customs.bills_of_lading b on b.id=a.bl_id join customs.declarations e on e.id=a.entry_id join customs.bonded_balances x on x.account_id=a.id
where ${site} order by x.balance=0,a.due_on limit 200`);
      const exporters = await this
        .rows(sql`select e.id,e.legal_name as company,e.counterparty_org_id as "companyId",e.tax_id as "taxId",e.activity,e.status,e.review_note as note,e.recorded_by=${ctx.userId} as mine,
(select coalesce(json_agg(json_build_object('kind',d.kind,'versionId',d.version_id) order by d.kind),'[]') from customs.exporter_documents d where d.exporter_id=e.id) as documents,
(select coalesce(json_agg(json_build_object('id',p.id,'name',p.name,'tariff',p.tariff_code,'uom',p.uom_code,'versionId',p.version_id,'status',p.status,'note',p.review_note,'mine',p.recorded_by=${ctx.userId}) order by p.id),'[]') from customs.export_products p where p.exporter_id=e.id) as products
from customs.exporters e order by e.id desc limit 200`);
      const requests = await this
        .rows(sql`select q.id,q.case_id as "caseId",c.code as "case",b.number as bill,q.number,q.status,q.requested_on::text as "requestedOn",q.shipment_on::text as "shipmentOn",q.place,
${instant(sql`q.scheduled_at`)} as "scheduledAt",${instant(sql`q.due_at`)} as "dueAt",q.void_reason as reason,q.security_version_id as "securityVersionId",q.cini_version_id as "requestVersionId",
(select coalesce(json_agg(json_build_object('id',p.id,'agency',p.agency,'name',p.name,'express',p.express,'dueOn',p.due_on,'status',p.effective,'note',p.note) order by p.id),'[]') from customs.export_permit_state p where p.request_id=q.id) as permits,
(select json_build_object('number',a.number,'result',a.result,'packages',a.packages::text,'weight',a.weight_kg::text,'seal',a.seal_number,'guard',a.guard_name||' · '||a.guard_national_id,'notes',a.notes,'late',a.late,'by',a.recorded_name,'at',a.created_at,'chainClosedAt',a.chain_closed_at,
 'declareBy',core.add_business_days((a.created_at at time zone 'America/Caracas')::date,(select amount from customs.deadline_rules where code='DUA_EXPORTACION')),
 'photos',(select coalesce(json_agg(json_build_object('versionId',f.version_id,'caption',f.caption) order by f.id),'[]') from customs.conformity_photos f where f.act_id=a.id)) from customs.conformity_acts a where a.request_id=q.id) as act
from customs.inspection_requests q join customs.customs_cases c on c.id=q.case_id join customs.bills_of_lading b on b.id=q.bl_id where ${site} order by q.id desc limit 200`);
      const mandates = ctx.permissions.has("customs.case.edit")
        ? await this
            .rows(sql`select m.id,${company(sql`m.counterparty_org_id`)} as title,m.counterparty_org_id as "companyId" from customs.mandates m
where core.mandate_active(m.id) and core.current_org() in (m.organization_id,m.agent_org_id) order by m.id desc`)
        : [];
      const offices = await this.rows(
        sql`select code as id,code||' · '||name as title from customs.customs_offices order by code`,
      );
      return specialRegimes.parse({
        guarantees,
        transits,
        accounts,
        exporters,
        requests,
        mandates,
        offices,
      });
    });
  }
}
