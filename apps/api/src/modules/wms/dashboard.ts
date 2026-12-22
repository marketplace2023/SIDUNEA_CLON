import { sql } from "drizzle-orm";
import { type DashboardSource, site } from "../../platform/db/dashboard.js";
export const stockDashboard: DashboardSource = (code, ctx) => {
  if (code !== "wms") return [];
  const scope = sql`w.organization_id=core.current_org() and ${site(sql`w.recinto_id`, ctx)}`;
  return [
    {
      label: "Cuarentenas abiertas",
      section: "blocked",
      query: sql`select q.id,concat_ws(' · ',h.lpn,q.reason) title,case when now()-q.created_at<interval '1 day' then 'Menos de 24 h' when now()-q.created_at<interval '7 days' then '1–6 días' else '7 días o más' end bucket from wms.quarantine_cases q join wms.handling_units h on h.id=q.handling_unit_id join wms.lots l on l.id=h.lot_id join wms.receipt_lines i on i.id=l.receipt_line_id join wms.receipts r on r.id=i.receipt_id join wms.warehouses w on w.id=r.warehouse_id where ${scope} and q.resolved_at is null`,
    },
    {
      label: "Ajustes por aprobar",
      section: "approval",
      note: "Solicitudes de ajuste pendientes de revisión independiente.",
      query: sql`select a.id,concat_ws(' · ',h.lpn,a.cause) title,w.code bucket
        from wms.adjustments a join wms.count_lines i on i.id=a.count_line_id
        join wms.count_sessions s on s.id=i.session_id join wms.warehouses w on w.id=s.warehouse_id
        join wms.handling_units h on h.id=i.handling_unit_id
        where ${scope} and a.approved_at is null`,
    },
    {
      label: "Ocupación por zona",
      unit: "%",
      mode: "ratio",
      note: "Unidades de manejo sobre capacidad de las ubicaciones.",
      query: sql`select l.id,l.code title,concat_ws(' / ',w.code,z.code) bucket,l.max_handling_units base,(select count(*) from wms.handling_units h where h.location_id=l.id and quantity>0) amount from wms.locations l join wms.zones z on z.id=l.zone_id join wms.warehouses w on w.id=z.warehouse_id where ${scope}`,
    },
    {
      label: "Exactitud de inventario",
      unit: "%",
      mode: "ratio",
      note: "Lotes con cantidad WMS igual al saldo de custodia sobre lotes recibidos.",
      query: sql`select l.id,concat_ws(' · ',l.code,'WMS '||stock.qty,'Custodia '||coalesce((k.received_qty+k.adjusted_qty-k.released_qty)::text,'sin registro')) title,case when stock.qty=k.received_qty+k.adjusted_qty-k.released_qty then 1 else 0 end amount,1 base from wms.lots l join wms.receipt_lines i on i.id=l.receipt_line_id join wms.receipts r on r.id=i.receipt_id join wms.warehouses w on w.id=r.warehouse_id left join agd.custody_records k on k.lot_id=l.id cross join lateral(select coalesce(sum(quantity),0) qty from wms.handling_units where lot_id=l.id) stock where ${scope}`,
    },
  ];
};
