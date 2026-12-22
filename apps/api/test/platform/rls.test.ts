import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { Database } from "../../src/platform/db/database.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
} from "../setup/database.js";

it("conserva aislamiento, RLS forzado y el contexto en reversiones parciales", async () => {
  const database = await createTestDatabase();
  const db = new Database(database.appUrl);
  try {
    await seedBranches(database.adminUrl);
    async function readRecintos() {
      const result = await db
        .tx()
        .execute<{ id: string }>(sql`select id from core.recintos order by id`);
      return result.rows.map((row) => row.id);
    }
    const [a, b] = branches;
    const observations = await Promise.all(
      Array.from({ length: 60 }, (_, index) => {
        const branch = index % 2 === 0 ? a : b;
        return db.run({ mode: "tenant", orgId: branch.org }, readRecintos);
      }),
    );
    observations.forEach((ids, index) =>
      expect(ids).toEqual((index % 2 === 0 ? a : b).recintos),
    );
    expect(await db.run({ mode: "public" }, readRecintos)).toEqual([]);
    await db.run({ mode: "tenant", orgId: a.org }, async () => {
      await expect(
        db.withOrganization(b.org, "trabajo_programado", async () => {
          expect(await readRecintos()).toEqual(b.recintos);
          throw new Error("cancelled");
        }),
      ).rejects.toThrow("cancelled");
      expect(await readRecintos()).toEqual(a.recintos);
    });
    await db.run({ mode: "public" }, async () => {
      const result = await db.tx().execute(sql`
        select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname = any(array['core','market','agd','tos','wms','customs','fiscal','lms','erp','docs','ops'])
          and (not c.relrowsecurity or not c.relforcerowsecurity)
      `);
      expect(result.rows).toEqual([]);
      const roles = await db.tx().execute<{
        role: string;
        elevated: boolean;
      }>(sql`
        select current_user as role, pg_has_role('agd_security','MEMBER') as elevated
      `);
      expect(roles.rows[0]).toEqual({ role: "agd_api", elevated: false });
    });
  } finally {
    await db.onApplicationShutdown();
    await database.close();
  }
});
