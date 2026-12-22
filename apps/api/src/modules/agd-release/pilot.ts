import { sql } from "drizzle-orm";
import type { PilotSource } from "../../platform/db/pilot.js";
export const gatePilot: PilotSource = ({ start, end, sites }) => {
  const crossings = sql`select g.id,g.exited_at,g.release_order_id,o.code,a.id act_id,a.final_round,a.delivered_at,a.authorization_id
from agd.gate_passes g join agd.release_orders o on o.id=g.release_order_id join agd.deposit_contracts c on c.id=o.contract_id join agd.agd_sites s on s.id=c.site_id
left join agd.delivery_acts a on a.release_order_id=o.id and a.delivered_at<=g.exited_at
where g.organization_id=core.current_org() and s.recinto_id=any(${sites}) and g.exited_at between ${start} and ${end}`;
  return {
    events: sql`select concat(g.code,' · ',g.id) operation,f.code,e.user_id is not null and f.doc is not null ok,concat_ws(' · ',e.id,e.user_id,f.doc,case when e.user_id is null then 'Sin evento con autor' end,case when f.doc is null then 'Sin evidencia' end) detail
from (${crossings})g cross join lateral(values ('agd.release.deliver',g.act_id),('agd.release.exit',g.id)) f(code,doc)
left join lateral(select id,user_id from ops.audit_events where organization_id=core.current_org() and entity_id=g.release_order_id and action=f.code and result='ok' and occurred_at<=g.exited_at order by occurred_at desc,id desc limit 1)e on true order by g.id,f.code`,
    exits: sql`select concat(g.code,' · ',g.id) operation,
coalesce(g.act_id is not null and a.id is not null and v.round=g.final_round and v.passed=8 and not h.held,false) ok,
concat_ws(' · ',g.exited_at,coalesce(g.act_id::text,'Sin acta'),case when a.id is null then 'Sin autorización válida' end,case when v.round is distinct from g.final_round then 'Ronda distinta' end,coalesce(v.checks,'Sin evaluación'),case when h.held then 'Retención al cruce' end) detail
from (${crossings})g left join agd.release_authorizations a on a.id=g.authorization_id and a.release_order_id=g.release_order_id and a.valid_until>=g.delivered_at and (a.revoked_at is null or a.revoked_at>g.delivered_at)
left join lateral(select round,count(*) filter(where result in ('cumple','no_aplica')) passed,string_agg(condition||'='||result,', ' order by condition) checks from agd.eligibility_checks where release_order_id=g.release_order_id and checked_at<=g.exited_at group by round order by round desc limit 1)v on true
cross join lateral(select exists(select from agd.release_lines l left join customs.exit_pass_usages u on u.release_line_id=l.id left join customs.custody_dossiers d on d.custody_id=l.custody_id and d.created_at<=g.exited_at join customs.customs_holds b on b.custody_id=l.custody_id or b.case_id=u.case_id or b.case_id=d.case_id where l.release_order_id=g.release_order_id and b.placed_at<=g.exited_at and (b.lifted_at is null or b.lifted_at>g.exited_at)) held)h order by g.id`,
  };
};
