import { cp, mkdtemp, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { migrate } from "../../src/platform/db/migrate.js";
import { seed } from "../../src/platform/db/seed.js";
import { createTestDatabase } from "../setup/database.js";
import { Client } from "pg";

it("verifica hashes de migraciones aplicadas y mantiene la semilla idempotente", async () => {
  const database = await createTestDatabase();
  const temp = await mkdtemp(join(tmpdir(), "agd-migrations-"));
  try {
    expect(await migrate(database.ownerUrl)).toEqual([]);
    await seed(database.ownerUrl);
    const admin = new Client({ connectionString: database.adminUrl });
    await admin.connect();
    try {
      const result = await admin.query(`select
        (select count(*)::int from core.roles) roles,
        (select count(*)::int from core.permissions) permissions,
        (select count(*)::int from core.role_conflicts) conflicts`);
      expect(result.rows[0]).toEqual({
        roles: 39,
        permissions: 130,
        conflicts: 39,
      });
    } finally {
      await admin.end();
    }
    await cp(new URL("../../migrations/", import.meta.url), temp, {
      recursive: true,
    });
    await appendFile(join(temp, "0001_base.sql"), "\n-- change fixture\n");
    await expect(migrate(database.ownerUrl, temp)).rejects.toThrow(
      "Cambió una migración aplicada",
    );
  } finally {
    await database.close();
    await rm(temp, { recursive: true, force: true });
  }
});
