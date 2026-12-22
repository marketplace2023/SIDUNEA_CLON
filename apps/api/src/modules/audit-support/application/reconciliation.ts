import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import {
  comparisons,
  type Comparison,
} from "../../../platform/db/comparison.js";

@Injectable()
export class NightlyComparisons extends CommandQueries {
  constructor(
    db: Database,
    @Inject(comparisons) private readonly definitions: Comparison[],
  ) {
    super(db);
  }
  async run() {
    await this.rows(
      sql`select pg_advisory_xact_lock(hashtextextended('ops.reconcile',0))`,
    );
    const orgs = await this.rows<{ id: string; kind: string }>(
      sql`select id,kind from core.organizations order by id`,
    );
    for (const org of orgs)
      await this.db.withOrganization(org.id, "trabajo_programado", async () => {
        for (const def of this.definitions) {
          if (def.organization && def.organization !== org.kind) continue;
          await this.check(def);
        }
      });
  }
  private async check(def: Comparison) {
    // A single snapshot drives both detection and closure. A changed mismatch needs a fresh explanation.
    await this.rows(sql`with live as materialized (${def.query}), closed as (
update ops.reconciliation_items x set status='corregida',corrected_at=clock_timestamp(),updated_at=clock_timestamp(),row_version=row_version+1
where x.organization_id=core.current_org() and x.kind=${def.kind} and x.status<>'corregida'
and not exists(select from live l where l.entity_id=x.entity_id and l.reference=x.reference and l.expected=x.expected and l.found=x.found and l.recinto_id is not distinct from x.recinto_id)
returning id)
insert into ops.reconciliation_items(organization_id,recinto_id,kind,entity_type,entity_id,reference,expected,found)
select core.current_org(),l.recinto_id,${def.kind},${def.entity},l.entity_id,l.reference,l.expected,l.found from live l cross join (select count(*) from closed) barrier
on conflict(organization_id,kind,entity_id,reference) where status<>'corregida' do update set last_seen=clock_timestamp(),updated_at=clock_timestamp()`);
    await this.rows(
      sql`insert into ops.reconciliation_checks(organization_id,kind) values(core.current_org(),${def.kind}) on conflict(organization_id,kind) do update set checked_at=clock_timestamp(),updated_at=clock_timestamp()`,
    );
  }
}
