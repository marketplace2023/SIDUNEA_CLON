import { sql } from "drizzle-orm";
import type { Comparison } from "../../platform/db/comparison.js";
export const transferComparisons: Comparison[] = [
  {
    kind: "tos_agd",
    organization: "agd",
    entity: "transfer_order",
    query: sql`
select t.id entity_id,s.recinto_id,t.code reference,concat(t.expected_packages,' · Precinto ',t.seal_number) expected,
 case when a.id is null then 'Falta acta de recepción' else concat(q.qty,' · Precinto ',a.snapshot->>'receivedSeal') end found
from tos.transfer_orders t join agd.transfer_intakes i on i.id=t.intake_id
join agd.deposit_contracts c on c.id=i.contract_id join agd.agd_sites s on s.id=c.site_id
left join agd.reception_acts a on a.inbound_order_id=i.inbound_order_id
cross join lateral(select sum((line->>'received')::numeric) qty from jsonb_array_elements(a.snapshot->'lines') line) q
where t.counterparty_org_id=core.current_org() and i.organization_id=core.current_org() and (a.id is not null or t.received_at is not null)
and (q.qty is distinct from t.expected_packages or a.snapshot->>'receivedSeal' is distinct from t.seal_number)`,
  },
];
