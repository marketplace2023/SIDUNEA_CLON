import { sql } from "drizzle-orm";
import { type DashboardSource, today } from "../../platform/db/dashboard.js";
export const financeDashboard: DashboardSource = (code) => {
  const outstanding = sql`kind<>'nota_credito' and status in ('emitida','parcial') and total>paid+credited`;
  if (code === "cliente")
    return [
      {
        label: "Pagos con vencimiento hoy",
        section: "due",
        query: sql`select id,number title,total-paid-credited amount,currency bucket from erp.invoices where counterparty_org_id=core.current_org() and ${outstanding} and due_on=${today}`,
      },
      {
        label: "Saldo por pagar",
        query: sql`select id,concat_ws(' · ',number,due_on) title,total-paid-credited amount,currency bucket from erp.invoices where counterparty_org_id=core.current_org() and ${outstanding}`,
      },
    ];
  if (code !== "finanzas") return [];
  return [
    {
      label: "Comprobantes por revisar",
      section: "approval",
      query: sql`select id,concat_ws(' · ',code,reference) title from erp.payments where organization_id=core.current_org() and status in ('pendiente','en_verificacion')`,
    },
    {
      label: "Facturas que vencen hoy",
      section: "due",
      query: sql`select id,number title,total-paid-credited amount,currency bucket from erp.invoices where organization_id=core.current_org() and ${outstanding} and due_on=${today}`,
    },
    {
      label: "Saldo por cobrar",
      query: sql`select id,concat_ws(' · ',number,due_on) title,total-paid-credited amount,concat_ws(' · ',currency,case when due_on is null then 'Sin fecha' when due_on=${today} then 'Vence hoy' when due_on>${today} then 'Por vencer' when ${today}-due_on<=30 then '1–30 días' when ${today}-due_on<=60 then '31–60 días' else 'Más de 60 días' end) bucket from erp.invoices where organization_id=core.current_org() and ${outstanding}`,
    },
    {
      label: "Facturación neta",
      query: sql`select id,concat_ws(' · ',number,kind) title,case when kind='nota_credito' then -total else total end amount,currency bucket from erp.invoices where organization_id=core.current_org() and status in ('emitida','parcial','pagada')`,
    },
    {
      label: "Cobrado",
      query: sql`select id,concat_ws(' · ',code,paid_on) title,amount,currency bucket from erp.payments where organization_id=core.current_org() and direction='cobro' and status='aprobado'`,
    },
  ];
};
