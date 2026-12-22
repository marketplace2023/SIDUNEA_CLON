import { sql } from "drizzle-orm";
import type { PilotSource } from "../../platform/db/pilot.js";
export const customsPilot: PilotSource = ({ start, end, sites }) => ({
  documents: sql`
select concat(c.code,' · ',c.id) operation,r.document_type_code code,r.is_critical critical,
v.storage_ref file,v.sha256 hash,coalesce(v.status not in ('cuarentena','rechazado','recibido') and v.size_bytes>0,false) covered,
coalesce(r.status='conforme' and v.status='aprobado' and d.current_version_id=v.id and (v.valid_from is null or v.valid_from<=(${end} at time zone 'America/Caracas')::date)
and (v.valid_until is null or v.valid_until>=(${end} at time zone 'America/Caracas')::date) and v.updated_at<=${end},false) conforming,
concat_ws(' · ',r.needed_for,r.status,v.id,v.sha256,case when r.updated_at>${end} then 'Vínculo modificado después del corte' end) detail
from customs.customs_cases c join customs.case_requirements r on r.case_id=c.id
left join docs.documents d on d.id=r.document_id and d.type_code=r.document_type_code and r.updated_at<=${end}
left join docs.document_versions v on v.id=r.version_id and v.document_id=d.id and v.created_at<=${end}
where c.organization_id=core.current_org() and c.recinto_id=any(${sites}) and c.created_at between ${start} and ${end} and r.created_at<=${end}
and (r.status<>'no_aplica' or r.updated_at>${end}) order by c.id,r.document_type_code,r.id`,
});
