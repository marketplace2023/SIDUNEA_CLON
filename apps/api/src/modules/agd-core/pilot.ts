import { sql } from "drizzle-orm";
import type { PilotSource } from "../../platform/db/pilot.js";
export const receptionPilot: PilotSource = ({ start, end, sites }) => {
  const receipts = sql`select a.id,a.code,a.inbound_order_id,a.receipt_id,a.signed_version_id,a.pdf_version_id from agd.reception_acts a join agd.inbound_orders i on i.id=a.inbound_order_id join agd.deposit_contracts c on c.id=i.contract_id join agd.agd_sites s on s.id=c.site_id where a.organization_id=core.current_org() and s.recinto_id=any(${sites}) and a.confirmed_at between ${start} and ${end}`;
  return {
    events: sql`select concat(a.code,' · ',a.id) operation,f.code,
(e.user_id is not null and (not f.document or v.id is not null)) ok,
concat_ws(' · ',e.id,e.user_id,v.id,case when e.user_id is null then 'Sin evento con autor' end,case when f.document and v.id is null then 'Falta acta' end) detail,
v.storage_ref file,v.sha256 hash
from (${receipts}) a cross join lateral(values ('agd.inbound.authorized',a.inbound_order_id,false),('agd.inbound.arrived',a.inbound_order_id,false),('agd.reception.confirmed',a.id,true)) f(code,id,document)
left join lateral(select id,user_id from ops.audit_events where organization_id=core.current_org() and entity_id=f.id and action=f.code and result='ok' and occurred_at<=${end} order by occurred_at desc,id desc limit 1)e on true
left join lateral(select id,storage_ref,sha256 from docs.document_versions where id in(a.signed_version_id,a.pdf_version_id) and f.document and created_at<=${end} and status not in ('rechazado','cuarentena') order by version_no desc,id limit 1)v on true
order by a.id,f.code`,
    lines: sql`select l.id,concat(a.code,' · Línea ',l.line_no,' · ',l.id) reference,
concat('Previsto ',l.expected_qty,' · Conteo ',coalesce(n.quantity::text,'ausente'),' · Daño ',n.damaged,' · Entrada ',coalesce(k.qty::text,'ausente'),' · Ajuste ',k.adjustment) detail,
coalesce(d.alerts,'{}'::text[]) alerts,
(n.quantity is null or k.qty is null or (n.quantity<>k.qty+k.adjustment and not coalesce(d.explains,false))) unexplained
from (${receipts}) a join wms.receipt_lines l on l.receipt_id=a.receipt_id
left join lateral(select quantity,damaged from wms.receipt_counts where receipt_line_id=l.id and counted_at<=${end} order by attempt desc limit 1)n on true
cross join lateral(select sum(m.delta) filter(where m.kind='entrada') qty,coalesce(sum(m.delta) filter(where m.kind='ajuste'),0) adjustment from wms.lots t join wms.stock_moves m on m.lot_id=t.id where t.receipt_line_id=l.id and m.performed_at<=${end})k
cross join lateral(select array_agg(distinct kind order by kind) alerts,bool_or((kind='faltante' and n.quantity<k.qty+k.adjustment or kind='sobrante' and n.quantity>k.qty+k.adjustment) and quantity=abs(n.quantity-k.qty-k.adjustment)) explains from agd.discrepancies where inbound_line_id=l.source_line_id and created_at<=${end})d order by l.id`,
  };
};
