import { sql } from "drizzle-orm";
import {
  type DashboardSource,
  site,
  today,
} from "../../platform/db/dashboard.js";
export const depositDashboard: DashboardSource = (code, ctx) => {
  if (code === "cliente" && ctx.permissions.has("agd.custody.read"))
    return [
      {
        label: "Mercancía en custodia",
        query: sql`select id,code title,received_qty+adjusted_qty-released_qty amount,uom_code bucket from agd.custody_records where counterparty_org_id=core.current_org() and received_qty+adjusted_qty>released_qty`,
      },
    ];
  const sites = sql`s.organization_id=core.current_org() and ${site(sql`s.recinto_id`, ctx)}`;
  const contracts = sql`agd.deposit_contracts c join agd.agd_sites s on s.id=c.site_id`;
  const capacity = sql`from agd.agd_sites s join core.recintos r on r.id=s.recinto_id cross join lateral(select coalesce(sum(k.received_qty+k.adjusted_qty-k.released_qty),0) used from agd.custody_records k join agd.deposit_contracts c on c.id=k.contract_id where c.site_id=s.id) stock`;
  if (code === "operaciones")
    return [
      {
        label: "Ingresos de hoy",
        section: "due",
        query: sql`select i.id,concat_ws(' · ',i.code,i.status) title from ${contracts} join agd.inbound_orders i on i.contract_id=c.id where ${sites} and (coalesce(i.arrived_at,i.expected_at) at time zone 'America/Caracas')::date=${today} and i.status not in ('cancelada','borrador')`,
      },
      {
        label: "Capacidad libre",
        note: "Proyección acumulada con ocupación actual e ingresos autorizados, sin anticipar salidas.",
        query: sql`select s.id,r.name title,concat(${today}+d,' · ',s.capacity_uom) bucket,s.capacity_units-stock.used-coalesce((select sum(l.expected_qty) from agd.deposit_contracts c join agd.inbound_orders i on i.contract_id=c.id join agd.inbound_lines l on l.inbound_order_id=i.id where c.site_id=s.id and i.status in ('autorizada','en_recepcion') and (i.expected_at at time zone 'America/Caracas')::date<=${today}+d),0) amount ${capacity} cross join generate_series(0,6) d where ${sites}`,
      },
    ];
  if (code !== "gerencia") return [];
  return [
    {
      label: "Discrepancias abiertas",
      section: "blocked",
      query: sql`select d.id,concat_ws(' · ',d.code,d.kind,d.status) title from agd.discrepancies d where d.organization_id=core.current_org() and d.status<>'resuelta'`,
    },
    {
      label: "Cargos sin facturar",
      query: sql`select a.id,concat_ws(' · ',c.code,a.concept,a.status) title,a.amount,a.currency bucket from ${contracts} join agd.custody_charges a on a.contract_id=c.id where ${sites} and a.status in ('calculado','aprobado')`,
    },
    {
      label: "Ocupación",
      mode: "ratio",
      unit: "%",
      query: sql`select s.id,r.name title,s.capacity_uom bucket,stock.used amount,s.capacity_units base ${capacity} where ${sites}`,
    },
    {
      label: "Recepciones confirmadas",
      query: sql`select a.id,concat_ws(' · ',a.code,a.confirmed_at::date) title from ${contracts} join agd.inbound_orders i on i.contract_id=c.id join agd.reception_acts a on a.inbound_order_id=i.id where ${sites}`,
    },
    {
      label: "Permanencia media en custodia",
      mode: "average",
      unit: "días",
      query: sql`select k.id,k.code title,round(extract(epoch from now()-k.started_at)/86400,2) amount from ${contracts} join agd.custody_records k on k.contract_id=c.id where ${sites} and k.started_at is not null and k.ended_at is null`,
    },
  ];
};
