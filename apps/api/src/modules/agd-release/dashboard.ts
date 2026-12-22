import { sql } from "drizzle-orm";
import {
  type DashboardSource,
  site,
  today,
} from "../../platform/db/dashboard.js";
export const releaseDashboard: DashboardSource = (code, ctx) => {
  if (code !== "despacho") return [];
  const orders = sql`agd.release_orders r join agd.deposit_contracts c on c.id=r.contract_id join agd.agd_sites s on s.id=c.site_id`;
  const scope = sql`r.organization_id=core.current_org() and ${site(sql`s.recinto_id`, ctx)}`;
  return [
    {
      label: "Bloqueos",
      section: "blocked",
      note: "Última evaluación de cada salida bloqueada. Motivos por frecuencia.",
      query: sql`select distinct r.id,r.code title,e.code bucket from ${orders} join agd.eligibility_checks e on e.release_order_id=r.id where ${scope} and r.status='bloqueada' and e.result in ('no_cumple','desconocido') and e.round=(select max(round) from agd.eligibility_checks where release_order_id=r.id)`,
    },
    {
      label: "Autorizaciones que vencen hoy",
      section: "due",
      query: sql`select r.id,concat_ws(' · ',r.code,to_char(a.valid_until at time zone 'America/Caracas','HH24:MI')) title from ${orders} join agd.release_authorizations a on a.release_order_id=r.id where ${scope} and r.status in ('autorizada','preparada') and a.revoked_at is null and (a.valid_until at time zone 'America/Caracas')::date=${today}`,
    },
    {
      label: "Salidas por estado",
      query: sql`select r.id,r.code title,r.status bucket from ${orders} where ${scope}`,
    },
    {
      label: "Tiempo medio hasta entrega",
      mode: "average",
      unit: "h",
      query: sql`select r.id,r.code title,round(extract(epoch from a.delivered_at-r.requested_at)/3600,2) amount from ${orders} join agd.delivery_acts a on a.release_order_id=r.id where ${scope} and r.status='entregada'`,
    },
  ];
};
