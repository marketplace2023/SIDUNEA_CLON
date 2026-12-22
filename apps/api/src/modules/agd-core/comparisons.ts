import { sql } from "drizzle-orm";
import type { Comparison } from "../../platform/db/comparison.js";
export const custodyComparisons: Comparison[] = [
  {
    kind: "wms_agd",
    organization: "agd",
    entity: "lot",
    query: sql`
select l.id entity_id,w.recinto_id,l.code reference,coalesce((k.received_qty+k.adjusted_qty-k.released_qty)::text||' '||k.uom_code,'Sin custodia') expected,
 stock.qty::text||' '||m.uom_code found
from wms.lots l join wms.items m on m.id=l.item_id join wms.receipt_lines i on i.id=l.receipt_line_id join wms.receipts r on r.id=i.receipt_id join wms.warehouses w on w.id=r.warehouse_id
left join agd.custody_records k on k.lot_id=l.id and k.organization_id=l.organization_id
cross join lateral(select coalesce(sum(quantity),0) qty from wms.handling_units where lot_id=l.id and organization_id=l.organization_id) stock
where l.organization_id=core.current_org() and (stock.qty is distinct from k.received_qty+k.adjusted_qty-k.released_qty or k.uom_code is distinct from m.uom_code)`,
  },
];
