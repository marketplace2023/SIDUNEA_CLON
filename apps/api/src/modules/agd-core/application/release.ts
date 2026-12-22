import { sql } from "drizzle-orm";
import type { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
export async function changeCustody(
  db: Database,
  id: string,
  quantity: string,
  restore: boolean,
) {
  const delta = restore ? "-" + quantity : quantity;
  const result = await db.tx()
    .execute(sql`update agd.custody_records set released_qty=released_qty+${delta}::numeric,
status=case when released_qty+${delta}::numeric=received_qty+adjusted_qty then 'liberado' else 'en_custodia' end,
ended_at=case when released_qty+${delta}::numeric=received_qty+adjusted_qty then clock_timestamp() end,row_version=row_version+1,updated_at=now()
where id=${id} and organization_id=core.current_org() and released_qty+${delta}::numeric between 0 and received_qty+adjusted_qty`);
  if (!result.rowCount) throw new AppError(409, "CONCURRENT_UPDATE");
}
