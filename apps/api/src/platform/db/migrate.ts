import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "pg";
import { readAdminConfig } from "../config.js";

const DEFAULT_DIRECTORY = fileURLToPath(
  new URL("../../../migrations/", import.meta.url),
);
const lockKey = "60927022026";

export async function migrate(
  connectionString: string,
  directory = DEFAULT_DIRECTORY,
) {
  const migrations = (await readdir(directory))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  if (!migrations.length)
    throw new Error("No se encontraron migraciones de la API.");

  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1::bigint)", [lockKey]);
    await client.query(`create table if not exists public.schema_migrations (
      name text primary key, sha256 char(64) not null, applied_at timestamptz not null default now()
    )`);
    const { rows } = await client.query<{ name: string; sha256: string }>(
      "select name, sha256 from public.schema_migrations",
    );
    const applied = new Map(rows.map((row) => [row.name, row.sha256]));
    for (const name of applied.keys()) {
      if (!migrations.includes(name))
        throw new Error("Falta una migración aplicada: " + name);
    }

    const pending = [];
    for (const name of migrations) {
      const sql = (await readFile(join(directory, name), "utf8")).replace(
        /\r\n/g,
        "\n",
      );
      const sha256 = createHash("sha256").update(sql).digest("hex");
      const recorded = applied.get(name);
      if (recorded && recorded !== sha256)
        throw new Error("Cambió una migración aplicada: " + name);
      if (!recorded) pending.push({ name, sql, sha256 });
    }

    for (const entry of pending) {
      await client.query("begin");
      try {
        await client.query(entry.sql);
        await client.query(
          "insert into public.schema_migrations(name, sha256) values ($1, $2)",
          [entry.name, entry.sha256],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => {});
        throw error;
      }
    }
    return pending.map((m) => m.name);
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const pending = await migrate(readAdminConfig().DATABASE_OWNER_URL);
  console.log(
    pending.length
      ? "Migraciones aplicadas: " + pending.join(", ")
      : "Migraciones al día.",
  );
}
