import {
  NightlyComparisons,
  sealComparisons,
} from "../../src/modules/audit-support/index.js";
import { Client } from "pg";
import { expect, it } from "vitest";
import { JobRunner } from "../../src/platform/jobs/runner.js";
import { JobScheduler } from "../../src/platform/jobs/scheduler.js";
import { Database } from "../../src/platform/db/database.js";
import { createTestDatabase } from "../setup/database.js";

it("sella tramos, evita trabajos duplicados y reporta un sello inconsistente", async () => {
  const fixture = await createTestDatabase();
  const worker = new Database(fixture.workerUrl);
  const client = new Client({ connectionString: fixture.adminUrl });
  try {
    await client.connect();
    await client.query(`insert into ops.audit_events(action,entity_type,result,access_mode,trace_id,occurred_at)
      values('fixture','example','ok','worker','trace',clock_timestamp()-interval '8 minutes')`);
    const scheduler = new JobScheduler(worker);
    const time = new Date("2020-01-01T06:00:00.000Z");
    await Promise.all([scheduler.schedule(time), scheduler.schedule(time)]);
    await new JobRunner(worker).drain();
    const jobs = await client.query(
      "select kind, status from ops.internal_jobs order by kind",
    );
    expect(jobs.rows).toEqual([
      { kind: "ops.seal-audit", status: "hecho" },
      { kind: "ops.verify-audit", status: "hecho" },
    ]);
    const sealed = await client.query(
      "select row_count::int from ops.audit_seals",
    );
    expect(sealed.rows).toEqual([{ row_count: 1 }]);
    expect(
      (await client.query("select ops.broken_audit_seals() as seq")).rows,
    ).toEqual([]);
    await client.query("begin");
    await client.query(
      "alter table ops.audit_events disable trigger inalterable",
    );
    await client.query("delete from ops.audit_events where trace_id='trace'");
    expect(
      (await client.query("select ops.broken_audit_seals() as seq")).rows,
    ).toEqual([{ seq: "1" }]);
    await client.query("rollback");
    await client.query(`insert into ops.audit_seals(seq,from_at,to_at,row_count,prev_digest,digest)
      select seq+1,to_at,to_at+interval '1 minute',0,digest,repeat('x',64) from ops.audit_seals where seq=1`);
    expect(
      (await client.query("select ops.broken_audit_seals() as seq")).rows,
    ).toEqual([{ seq: "2" }]);
    const auditCheck = new NightlyComparisons(worker, sealComparisons);
    await worker.run({ mode: "worker" }, () => auditCheck.run());
    expect(
      (
        await client.query(
          "select x.kind,x.reference,o.kind as owner from ops.reconciliation_items x join core.organizations o on o.id=x.organization_id",
        )
      ).rows,
    ).toEqual([
      { kind: "bitacora", reference: "Tramo 2", owner: "plataforma" },
    ]);
  } finally {
    await client.end();
    await worker.onApplicationShutdown();
    await fixture.close();
  }
});
