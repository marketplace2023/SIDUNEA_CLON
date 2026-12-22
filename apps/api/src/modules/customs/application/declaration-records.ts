import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import { declarationRecord } from "@repo/contracts/customs/operations";
import { Database } from "../../../platform/db/database.js";

export const fineColumns = sql`f.id,f.letter,f.line_no as line,f.restricted,f.base_amount::text as base,f.amount::text,f.currency,f.units_min as "unitsMin",f.units_max as "unitsMax",
f.units,f.unit_value::text as "unitValue",f.unit_currency as "unitCurrency",f.status,f.number,f.decision_note as note`;
// Último pago del boletín `l`; uno rechazado deja lugar a otro.
export const paymentRecord = (userId: string) =>
  sql`(select json_build_object('id',p.id,'bank',p.bank,'operation',p.operation,'securityCode',p.security_code,'paidOn',p.paid_on,'amount',p.amount::text,'currency',p.currency,'equivalent',p.equivalent::text,
'difference',(p.equivalent-l.total)::text,'officialNumber',p.official_number,'status',p.status,'note',p.review_note,'mine',p.recorded_by=${userId},'versionId',p.version_id) from customs.duty_payments p where p.bulletin_id=l.id order by p.id desc limit 1)`;
type Shown = z.output<typeof declarationRecord>;
type Check = Shown["checks"][number];
// Datos con los que se contrasta la declaración: B/L del expediente, manifiesto, régimen y requisitos.
type Context = {
  direction: string | null;
  // Lo propio de cada destino aduanero lo comprueba customs.procedure_checks.
  procedure: Check[];
  billPackages: string;
  billWeight: string;
  manifest: string | null;
  registry: string | null;
  consigneeOk: boolean | null;
  manifestPackages: string | null;
  manifestWeight: string | null;
  manifestOffice: string | null;
  manifestMode: string | null;
  opensOn: string;
  tooEarly: boolean;
  dueOn: string | null;
  missing: string | null;
};
const units = (value: string) => Math.round(Number(value) * 10_000);
const same = (a: string | null, b: string) =>
  a !== null && units(a) === units(b);
const codes = (d: Shown) =>
  [...new Set(d.lines.map((l) => l.tariff))].sort().join(", ");

function verify(d: Shown, c: Context, dai?: Shown): Check[] {
  const sum = (key: "fob" | "freight" | "insurance" | "weight") =>
    d.lines.reduce((total, line) => total + units(line[key]), 0);
  const result: Check[] = [];
  const add = (ok: boolean, title: string, detail: string | null = null) =>
    result.push({ ok, title, detail });
  add(!!c.direction, "Régimen seleccionado");
  add(
    (["fob", "freight", "insurance"] as const).every(
      (key) => sum(key) === units(d[key]),
    ),
    "Las partidas suman el FOB, el flete y el seguro",
  );
  add(
    sum("weight") === units(d.weight),
    "Las partidas suman el peso bruto",
    `${sum("weight") / 10_000} de ${Number(d.weight)} kg`,
  );
  // La salida de un depósito es parcial y su manifiesto ya se cotejó en la DUA de entrada.
  if (!d.exWarehouse)
    add(
      same(c.billPackages, d.packages) && same(c.billWeight, d.weight),
      "Bultos y peso iguales al B/L del expediente",
      `B/L ${Number(c.billPackages)} bultos · ${Number(c.billWeight)} kg`,
    );
  result.push(...c.procedure);
  if (d.exWarehouse || d.procedure === "exportacion") {
    if (d.kind === "DAI") add(false, "La exportación se declara con DUA");
  } else if (d.kind === "DAI") {
    add(
      !c.tooEarly,
      "Dentro de la ventana de transmisión",
      `Desde ${c.opensOn} hasta ${c.dueOn}`,
    );
  } else {
    add(
      c.manifest === "registrado",
      "Manifiesto con arribo confirmado",
      c.registry ??
        (c.manifest
          ? "Transmitido, sin arribo confirmado"
          : "Ningún manifiesto transmitido incluye este B/L"),
    );
    add(c.consigneeOk === true, "RIF del consignatario igual al manifiesto");
    add(
      same(c.manifestPackages, d.packages) && same(c.manifestWeight, d.weight),
      "Bultos y peso iguales al manifiesto",
      c.manifestPackages &&
        `Manifiesto ${Number(c.manifestPackages)} bultos · ${Number(c.manifestWeight)} kg`,
    );
    add(
      c.manifestOffice === d.office && c.manifestMode === d.mode,
      "Aduana y vía de transporte iguales al manifiesto",
      c.manifestOffice && `${c.manifestOffice} · ${c.manifestMode}`,
    );
    if (d.daiExemption)
      add(true, "DAI no exigida", d.daiExemption.replaceAll("_", " "));
    else {
      add(!!dai, "DAI registrada", dai?.registry ?? null);
      add(
        !!dai &&
          same(dai.packages, d.packages) &&
          same(dai.weight, d.weight) &&
          codes(dai) === codes(d),
        "Bultos, peso y códigos arancelarios iguales a la DAI",
        dai
          ? `DAI ${Number(dai.packages)} bultos · ${Number(dai.weight)} kg · ${codes(dai)}`
          : null,
      );
    }
  }
  if (d.kind === "DUA")
    add(!c.missing, "Requisitos críticos de la declaración", c.missing);
  return result;
}

@Injectable()
export class DeclarationRecords {
  constructor(private readonly db: Database) {}
  async list(caseId: string, userId: string): Promise<Shown[]> {
    const { rows } = await this.db.tx().execute<{
      record: Shown;
      context: Context;
    }>(sql`select json_build_object('id',d.id,'kind',d.kind,'blId',d.bl_id,'number',b.number,'procedure',d.procedure,'previous',(select registry_number from customs.declarations a where a.id=d.previous_id),'exWarehouse',d.ex_warehouse,'version',d.version_no,'status',d.status,
'office',d.office_code,'mode',d.transport_mode,'arrivalOn',d.arrival_on,'packages',d.packages::text,'weight',d.gross_weight_kg::text,
'incoterm',d.incoterm,'valuationMethod',d.valuation_method,'valuationNote',d.valuation_note,'daiExemption',d.dai_exemption,
'invoice',d.invoice_number,'origin',d.origin_country,'provenance',d.provenance_country,'currency',d.currency,
'fob',d.fob::text,'freight',d.freight::text,'insurance',d.insurance::text,'cif',d.cif::text,'registry',d.registry_number,
'registeredAt',d.registered_at,'dueOn',d.due_on,'late',d.late,'official',d.official_number,'dai',(select registry_number from customs.declarations a where a.id=d.dai_id),
'lines',(select coalesce(json_agg(json_build_object('description',l.description,'quantity',l.quantity::text,'uom',l.uom_code,'weight',l.weight_kg::text,'tariff',l.tariff_code,
 'fob',l.fob::text,'freight',l.freight::text,'insurance',l.insurance::text) order by l.line_no),'[]') from customs.declaration_lines l where l.declaration_id=d.id),
'selectivity',(select json_build_object('id',s.id,'channel',s.channel,'reference',s.reference,'inspector',s.inspector_name,'releasedAt',s.released_at,'confrontDue',s.confront_due,'confrontedAt',s.confronted_at,'inspectOn',s.inspect_on,'sets',s.dossier_sets,'official',s.official_channel) from customs.selectivity s where s.declaration_id=d.id),
'act',(select json_build_object('number',a.number,'result',a.result,'findings',a.findings,'falseData',a.false_data,'by',a.recorded_name,'at',a.created_at,'packages',a.packages::text,'origin',a.origin_country,
 'lines',(select coalesce(json_agg(json_build_object('line',l.line_no,'declared',l.declared_line_no,'description',l.description,'quantity',l.quantity::text,'uom',l.uom_code,'weight',l.weight_kg::text,'tariff',l.tariff_code,
 'fob',l.fob::text,'freight',l.freight::text,'insurance',l.insurance::text) order by l.line_no),'[]') from customs.recognition_lines l where l.act_id=a.id)) from customs.recognition_acts a where a.declaration_id=d.id),
'fines',(select coalesce(json_agg(row_to_json(x)),'[]') from (select ${fineColumns} from customs.fines f where f.declaration_id=d.id order by f.id) x),
'bulletins',(select coalesce(json_agg(json_build_object('id',l.id,'number',l.number,'kind',l.kind,'currency',l.currency,'taxes',l.taxes::text,'fines',l.fines::text,'total',l.total::text,'issuedAt',l.created_at,'lines',l.lines,'payment',${paymentRecord(userId)}) order by l.id),'[]') from fiscal.liquidation_bulletins l where l.declaration_id=d.id),
'exitPass',(select json_build_object('id',x.id,'number',x.number,'quantity',x.quantity::text,'used',(select coalesce(sum(u.quantity),0)::text from customs.exit_pass_usages u where u.pass_id=x.id and u.reversed_at is null),'uom',x.uom_code,'issuedAt',x.created_at,'official',x.official_number,'validation',x.validation_number,
 'valid',(select s.settled from customs.duty_state s where s.declaration_id=d.id)) from customs.exit_passes x where x.declaration_id=d.id),
'assessment',(select json_build_object('code',r.code,'total',r.total::text,'declared',(select o.total::text from fiscal.liquidation_runs o where o.declaration_id=d.id and o.act_id is null),'lines',(select coalesce(json_agg(json_build_object('concept',x.concept,'code',coalesce(t.code,a.code),'base',x.base_amount::text,'rate',x.rate::text,'amount',x.amount::text) order by x.sequence),'[]')
 from fiscal.liquidation_lines x left join fiscal.tax_rule_versions t on t.id=x.rule_id left join fiscal.tariff_lines a on a.id=x.tariff_line_id where x.run_id=r.id)) from fiscal.liquidation_runs r where r.declaration_id=d.id order by r.act_id nulls last limit 1)) as record,
json_build_object('direction',g.direction,'procedure',(select coalesce(json_agg(json_build_object('ok',k.ok,'title',k.title,'detail',k.detail)),'[]') from customs.procedure_checks(d.id) k where d.status='borrador'),'billPackages',b.packages::text,'billWeight',b.gross_weight_kg::text,'manifest',t.status,'registry',t.registry_number,'consigneeOk',t.consignee_ok,
'manifestPackages',t.packages::text,'manifestWeight',t.weight::text,'manifestOffice',t.office_code,'manifestMode',t.mode,
'opensOn',w.arrival-o.amount,'tooEarly',(now() at time zone 'America/Caracas')::date<w.arrival-o.amount,
'dueOn',case when d.kind='DAI' then core.add_business_days(w.arrival,-p.amount)
 when d.ex_warehouse then (select a.due_on from customs.bonded_accounts a where a.entry_id=d.previous_id)
 when d.procedure='exportacion' then (select core.add_business_days((a.created_at at time zone 'America/Caracas')::date,x.amount) from customs.inspection_requests r join customs.conformity_acts a on a.request_id=r.id
  join customs.deadline_rules x on x.code='DUA_EXPORTACION' where r.bl_id=d.bl_id and r.status='ejecutado') else core.add_business_days(w.entry,p.amount) end,
'missing',(select string_agg(y.name,', ') from customs.case_requirements q join docs.document_types y on y.code=q.document_type_code
 where q.case_id=d.case_id and q.is_critical and q.needed_for='declaracion' and q.status not in ('conforme','no_aplica'))) as context
from customs.declarations d join customs.bills_of_lading b on b.id=d.bl_id join customs.customs_cases c on c.id=d.case_id
left join customs.regime_rule_versions g on g.id=c.regime_rule_id
left join core.case_transport(${caseId}) t on t.bl_id=d.bl_id
cross join lateral (select coalesce(case when t.consignee_ok then (coalesce(t.arrived_at,t.eta) at time zone 'America/Caracas')::date end,d.arrival_on) arrival,
 coalesce((coalesce(t.received_at,case when t.consignee_ok then t.arrived_at end) at time zone 'America/Caracas')::date,d.arrival_on) entry) w
join customs.deadline_rules o on o.code='DAI_APERTURA'
join customs.deadline_rules p on p.code=case d.kind when 'DAI' then 'DAI_'||upper(d.transport_mode) else 'DUA' end
where d.case_id=${caseId} and d.status<>'reemplazado' order by d.id desc`);
    const records = rows.map((row) => row.record);
    return rows.map(({ record, context }) => ({
      ...record,
      dueOn: record.dueOn ?? context.dueOn,
      checks:
        record.status === "borrador"
          ? verify(
              record,
              context,
              records.find(
                (item) =>
                  item.kind === "DAI" &&
                  item.blId === record.blId &&
                  item.status === "registrada",
              ),
            )
          : [],
    }));
  }
  async deadlines(caseId: string) {
    const limit = (code: string) =>
      sql`(select amount from customs.deadline_rules where code=${code})`;
    return (
      await this.db.tx()
        .execute(sql`with bills as (select b.id,b.number,(t.arrived_at at time zone 'America/Caracas')::date arrived,(t.received_at at time zone 'America/Caracas')::date received,
a.registry_number dai,a.late dai_late,a.due_on dai_due,u.registry_number dua,u.late dua_late,u.due_on dua_due
from customs.customs_cases c join core.case_transport(${caseId}) t on true join customs.bills_of_lading b on b.id=t.bl_id
left join customs.regime_rule_versions g on g.id=c.regime_rule_id
left join customs.declarations a on a.bl_id=b.id and a.kind='DAI' and a.status='registrada'
left join customs.declarations u on u.bl_id=b.id and u.kind='DUA' and u.status in ('registrada','validada') and not u.ex_warehouse
where c.id=${caseId} and g.direction is distinct from 'exportacion'),
dated as (select b.id,b.number,x.* from bills b cross join lateral (values
('DAI_MARITIMO','DAI',b.dai_due,b.dai is not null,b.dai_late,b.dai),
('LOCALIZACION','Recepción y localización',core.add_business_days(b.arrived,${limit("LOCALIZACION")}),b.received is not null,b.received>core.add_business_days(b.arrived,${limit("LOCALIZACION")}),null),
('DUA','DUA',coalesce(b.dua_due,core.add_business_days(coalesce(b.received,b.arrived),${limit("DUA")})),b.dua is not null,b.dua_late,b.dua)
) x(rule,concept,due,done,overdue,reference))
select d.id,d.concept||' · '||d.number title,
case when d.done and coalesce(d.overdue,false) then 'extemporáneo' when d.done then 'cumplido' when d.due is null then 'sin iniciar'
when d.due<(now() at time zone 'America/Caracas')::date then 'vencido' else 'en plazo' end status,
concat_ws(' · ',case when d.due is not null then 'Límite '||to_char(d.due,'DD/MM/YYYY') when d.rule='DAI_MARITIMO' then 'El límite se calcula al guardar la DAI' when d.done then 'Sin arribo confirmado' else 'Empieza con el arribo' end,d.reference,r.legal_source) note
from dated d join customs.deadline_rules r on r.code=d.rule
union all
select x.id,x.title,case when x.done then 'cumplido' when x.due<(now() at time zone 'America/Caracas')::date then 'vencido' else 'en plazo' end,concat_ws(' · ','Límite '||to_char(x.due,'DD/MM/YYYY'),x.reference,r.legal_source)
from (select a.id,'Permanencia In Bond · '||b.number title,'BOND' rule,a.due_on due,z.balance=0 done,a.number reference from customs.bonded_accounts a join customs.bills_of_lading b on b.id=a.bl_id join customs.bonded_balances z on z.account_id=a.id where a.case_id=${caseId}
union all select q.id,'DUA de exportación · '||b.number,'DUA_EXPORTACION',core.add_business_days((c.created_at at time zone 'America/Caracas')::date,${limit("DUA_EXPORTACION")}),exists(select from customs.declarations u where u.bl_id=q.bl_id and u.kind='DUA' and u.status in ('registrada','validada')),c.number
 from customs.inspection_requests q join customs.conformity_acts c on c.request_id=q.id join customs.bills_of_lading b on b.id=q.bl_id where q.case_id=${caseId} and q.status='ejecutado') x join customs.deadline_rules r on r.code=x.rule
union all
select t.id,'Llegada del tránsito '||t.number,case when t.arrived_at>t.due_at then 'extemporáneo' when t.arrived_at is not null then 'cumplido' when t.due_at<now() then 'vencido' else 'en plazo' end,
'Límite '||to_char(t.due_at at time zone 'America/Caracas','DD/MM/YYYY HH24:MI')||' · Fijado por la aduana de partida' from customs.transit_operations t where t.case_id=${caseId} and t.due_at is not null
order by 2`)
    ).rows;
  }
}
