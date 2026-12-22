import { sql } from "drizzle-orm";
import type { CommandQueries } from "../../../platform/db/command-queries.js";
import { AppError } from "../../../platform/http/app-error.js";
import { today } from "./certificates.js";

export async function assertCompetency(
  q: CommandQueries,
  user: string,
  permission: string,
) {
  const [missing] = await q.rows<{
    code: string;
  }>(sql`select t.competency_code code from lms.task_requirements t
 where t.organization_id=core.current_org() and t.permission_code=${permission} and t.enforced_from<=${today}
 and not exists(select from lms.competency_records r where r.organization_id=t.organization_id and r.user_id=${user}
 and r.competency_code=t.competency_code and r.status='vigente' and r.valid_from<=${today} and (r.valid_until is null or r.valid_until>=${today}) for share)
 order by t.competency_code limit 1`);
  if (missing)
    throw new AppError(
      422,
      "COMPETENCY_REQUIRED",
      "Se requiere la competencia vigente " + missing.code + ".",
    );
}
