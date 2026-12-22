import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { Database } from "../../src/platform/db/database.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { Outbox } from "../../src/platform/events/outbox.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
} from "../setup/database.js";

it("respeta el orden de un agregado y confirma cada efecto una vez", async () => {
  const fixture = await createTestDatabase();
  const database = new Database(fixture.workerUrl);
  try {
    await seedBranches(fixture.adminUrl);
    const outbox = new Outbox(database);
    const registry = new EventRegistry();
    const dispatcher = new EventDispatcher(database, registry);
    const org = branches[0].org;
    const aggregateId = randomUUID();
    const [first, second] = await database.run(
      { mode: "tenant", orgId: org },
      async () => {
        const event = {
          name: "test.recinto.changed",
          version: 1,
          organizationId: org,
          aggregateType: "recinto",
          aggregateId,
        };
        const one = await outbox.emit({ ...event, payload: { number: 1 } });
        const two = await outbox.emit({ ...event, payload: { number: 2 } });
        return [one, two];
      },
    );

    let fail = true;
    registry.add({
      code: "fixture",
      name: "test.recinto.changed",
      version: 1,
      receive: async (event) => {
        if (fail) throw new Error("ConsumerFailure");
        const count = String(event.payload.number);
        await database.tx().execute(sql`
        insert into ops.incident_reports(organization_id,code,kind,severity,summary)
        values (${org},${count},'operativo','baja','evento de prueba')
      `);
      },
    });

    await dispatcher.drain();
    const status = () =>
      database.run({ mode: "worker" }, async () => {
        return (
          await database
            .tx()
            .execute(
              sql`select id,status,attempts from ops.outbox_events order by created_at,id`,
            )
        ).rows;
      });
    expect(await status()).toEqual([
      { id: first, status: "pendiente", attempts: 1 },
      { id: second, status: "pendiente", attempts: 0 },
    ]);
    fail = false;
    await database.run({ mode: "worker" }, async () => {
      await database
        .tx()
        .execute(
          sql`update ops.outbox_events set next_attempt_at=now() where id=${first}`,
        );
    });
    await dispatcher.drain();
    await database.run({ mode: "worker" }, async () => {
      await database
        .tx()
        .execute(
          sql`update ops.outbox_events set next_attempt_at=now(), status='pendiente' where id=${first}`,
        );
    });
    await dispatcher.drain();
    expect((await status()).every((row) => row.status === "entregado")).toBe(
      true,
    );
    const visits = await database.run(
      { orgId: org, mode: "tenant" },
      async () => {
        return (
          await database
            .tx()
            .execute(
              sql`select code from ops.incident_reports order by created_at,id`,
            )
        ).rows;
      },
    );
    expect(visits).toEqual([{ code: "1" }, { code: "2" }]);
  } finally {
    await database.onApplicationShutdown();
    await fixture.close();
  }
});
