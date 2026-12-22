import { sql } from "drizzle-orm";
import {
  type DashboardSource,
  site,
  today,
} from "../../platform/db/dashboard.js";
export const customsDashboard: DashboardSource = (code, ctx) => {
  if (code === "cliente" && ctx.permissions.has("customs.case.read"))
    return [
      {
        label: "Documentos aduaneros faltantes",
        section: "blocked",
        query: sql`select r.id,concat_ws(' · ',c.code,r.document_type_code) title from customs.case_requirements r join customs.customs_cases c on c.id=r.case_id where c.counterparty_org_id=core.current_org() and c.status<>'cerrado' and r.status<>'no_aplica' and r.document_id is null`,
      },
    ];
  if (code !== "aduana") return [];
  const scope = sql`c.organization_id=core.current_org() and ${site(sql`c.recinto_id`, ctx)}`;
  return [
    {
      label: "Requisitos críticos pendientes",
      section: "blocked",
      query: sql`select r.id,concat_ws(' · ',c.code,r.document_type_code,r.status) title from customs.case_requirements r join customs.customs_cases c on c.id=r.case_id where ${scope} and c.status<>'cerrado' and r.is_critical and r.status not in ('conforme','no_aplica')`,
    },
    {
      label: "Retenciones activas",
      section: "blocked",
      query: sql`select h.id,concat_ws(' · ',c.code,h.reason) title from customs.customs_holds h join customs.customs_cases c on c.id=h.case_id where ${scope} and h.lifted_at is null`,
    },
    {
      label: "Documentos por vencer",
      section: "due",
      note: "Documentos exigidos vencidos o con vencimiento en los próximos 30 días.",
      query: sql`select r.id,concat_ws(' · ',c.code,r.document_type_code,v.valid_until) title,case when v.valid_until<${today} then 'Vencidos' when v.valid_until=${today} then 'Hoy' else 'Próximos 30 días' end bucket from customs.case_requirements r join customs.customs_cases c on c.id=r.case_id join docs.document_versions v on v.id=r.version_id where ${scope} and c.status<>'cerrado' and r.status<>'no_aplica' and v.valid_until<=${today}+30`,
    },
    {
      label: "Tránsitos en camino",
      section: "due",
      note: "Salidas validadas que la aduana de destino todavía no confirma.",
      query: sql`select t.id,concat_ws(' · ',c.code,t.number,t.destination_office) title,case when t.due_at<now() then 'Fuera de plazo' else 'En plazo' end bucket from customs.transit_operations t join customs.customs_cases c on c.id=t.case_id where ${scope} and t.status='en_transito'`,
    },
    {
      label: "Cuentas In Bond con saldo",
      section: "due",
      note: "Mercancía en depósito que falta nacionalizar o reexportar.",
      query: sql`select a.id,concat_ws(' · ',c.code,a.number,b.balance::float8||' '||a.uom_code) title,case when a.due_on<${today} then 'Vencidas' when a.due_on<=${today}+30 then 'Próximos 30 días' else 'Más de 30 días' end bucket from customs.bonded_accounts a join customs.bonded_balances b on b.account_id=a.id join customs.customs_cases c on c.id=a.case_id where ${scope} and b.balance>0`,
    },
    {
      label: "Expedientes por fase",
      query: sql`select c.id,concat_ws(' · ',c.code,c.status) title,c.phase bucket from customs.customs_cases c where ${scope}`,
    },
  ];
};
