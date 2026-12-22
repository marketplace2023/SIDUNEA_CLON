import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { AuditWriter } from "../../src/platform/audit/audit-writer.js";
import { CommandRunner } from "../../src/platform/command-runner.js";
import { sha256 } from "../../src/platform/crypto.js";
import { Database } from "../../src/platform/db/database.js";
import { Outbox } from "../../src/platform/events/outbox.js";
import { AppError } from "../../src/platform/http/app-error.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
} from "../setup/database.js";

it("protege la idempotencia concurrente y registra solo datos auditables", async () => {
  const fixture = await createTestDatabase();
  const db = new Database(fixture.appUrl);
  const admin = new Client({ connectionString: fixture.adminUrl });
  try {
    await admin.connect();
    await seedBranches(fixture.adminUrl);
    const orgId = branches[0].org;
    const context = { mode: "tenant", orgId, traceId: randomUUID() } as const;
    const runner = new CommandRunner(db, new AuditWriter(db));
    const outbox = new Outbox(db);
    const command = {
      action: "register_recinto",
      entityType: "recinto",
      idempotencyKey: "one",
      requestHash: sha256("seed"),
    };
    const addRecinto = async (code: string) => {
      const id = randomUUID();
      await db.tx()
        .execute(sql`insert into core.recintos(id,organization_id,code,name,address,kind)
        values(${id},${orgId},${code},'Test','Test','almacen')`);
      await outbox.emit({
        name: "test.recinto.created",
        version: 1,
        organizationId: orgId,
        aggregateType: "recinto",
        aggregateId: id,
        payload: { id },
      });
      return {
        status: 201,
        body: { id },
        changes: {
          name: "Test",
          newPassword: "private",
          nested: { secret: "private" },
        },
      };
    };
    const [first, replay] = await Promise.all(
      Array.from({ length: 2 }, () =>
        runner.run(context, command, () => addRecinto("once")),
      ),
    );
    expect(first?.body).toEqual(replay?.body);

    await expect(
      runner.run(
        context,
        { action: "fail", entityType: "recinto" },
        async () => {
          await addRecinto("rollback");
          throw new AppError(422, "RULE_VIOLATION");
        },
      ),
    ).rejects.toMatchObject({ status: 422 });

    const records = await admin.query(
      "select code from core.recintos where code in ('once','rollback')",
    );
    expect(records.rows).toEqual([{ code: "once" }]);
    const events = await admin.query(
      "select count(*)::int n from ops.outbox_events",
    );
    expect(events.rows[0].n).toBe(1);
    const audit = await admin.query(
      "select action, result, changes from ops.audit_events order by occurred_at",
    );
    expect(audit.rows).toEqual([
      {
        action: "register_recinto",
        result: "ok",
        changes: { name: "Test", nested: {} },
      },
      { action: "fail", result: "denegado", changes: null },
    ]);
  } finally {
    await admin.end();
    await db.onApplicationShutdown();
    await fixture.close();
  }
});
