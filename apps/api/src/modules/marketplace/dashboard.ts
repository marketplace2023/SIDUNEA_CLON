import { sql } from "drizzle-orm";
import { type DashboardSource, site } from "../../platform/db/dashboard.js";
export const marketDashboard: DashboardSource = (code, ctx) => {
  if (code === "cliente")
    return [
      {
        label: "Pedidos en curso",
        query: sql`select id,concat_ws(' · ',code,status) title from market.orders where organization_id=core.current_org() and status in ('confirmado','en_ejecucion')`,
      },
    ];
  if (code === "operaciones")
    return [
      {
        label: "Servicios pendientes",
        note: "Líneas AGD activas del recinto sin ejecución aceptada por la cantidad total.",
        query: sql`select i.id,concat_ws(' · ',s.code,i.description) title from market.order_items i join market.seller_orders s on s.id=i.seller_order_id join market.listings l on l.id=i.listing_id where s.organization_id=core.current_org() and ${site(sql`l.recinto_id`, ctx)} and i.executor='agd' and s.status in ('confirmado','en_ejecucion') and i.quantity>coalesce((select sum(e.executed_qty) from market.executions e where e.order_item_id=i.id and e.status='aceptada'),0)`,
      },
    ];
  return [];
};
