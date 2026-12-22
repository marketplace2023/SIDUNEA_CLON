import { sql } from "drizzle-orm";
import {
  type DashboardSource,
  site,
  today,
} from "../../platform/db/dashboard.js";
export const terminalDashboard: DashboardSource = (code, ctx) => {
  if (code !== "tos") return [];
  const scope = sql`t.organization_id=core.current_org() and ${site(sql`t.recinto_id`, ctx)}`;
  return [
    {
      label: "Rechazos en puerta",
      section: "blocked",
      query: sql`select e.id,concat_ws(' · ',t.name,e.reason,e.occurred_at::date) title from tos.gate_events e join tos.terminals t on t.id=e.terminal_id where ${scope} and e.kind='rechazo'`,
    },
    {
      label: "Citas de hoy",
      section: "due",
      query: sql`select a.id,concat_ws(' · ',a.code,to_char(lower(w.period) at time zone 'America/Caracas','HH24:MI')) title,a.status bucket from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id join tos.terminals t on t.id=w.terminal_id where ${scope} and a.status in ('solicitada','confirmada') and (lower(w.period) at time zone 'America/Caracas')::date=${today}`,
    },
    {
      label: "Citas",
      query: sql`select a.id,concat_ws(' · ',a.code,lower(w.period)) title,a.status bucket from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id join tos.terminals t on t.id=w.terminal_id where ${scope}`,
    },
    {
      label: "Escalas",
      query: sql`select v.id,concat_ws(' · ',v.code,v.voyage) title,v.status bucket from tos.vessel_calls v join tos.terminals t on t.id=v.terminal_id where ${scope}`,
    },
    {
      label: "Ocupación de patio",
      unit: "TEU",
      query: sql`select v.id,concat_ws(' · ',t.name,k.number) title,k.teu amount from tos.yard_placements p join tos.container_visits v on v.id=p.visit_id join tos.containers k on k.id=v.container_id join tos.terminals t on t.id=v.terminal_id where ${scope} and p.period @> now() and v.left_at is null`,
    },
    {
      label: "Capacidad instalada",
      unit: "TEU",
      query: sql`select t.id,t.name title,t.teu_capacity amount from tos.terminals t where ${scope}`,
    },
  ];
};
