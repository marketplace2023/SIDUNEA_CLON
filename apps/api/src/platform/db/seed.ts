import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { Client } from "pg";
import { readAdminConfig } from "../config.js";

async function readCsv(file: string): Promise<Record<string, string>[]> {
  const text = await readFile(
    new URL("../../../seeds/" + file, import.meta.url),
    "utf8",
  );
  const records = text
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => {
      const field = /(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g;
      return [...line.matchAll(field)].map(
        (match) => match[1]?.replaceAll('""', '"') ?? match[2] ?? "",
      );
    });
  const [header, ...rows] = records;
  if (!header) throw new Error("Semilla sin cabecera: " + file);
  return rows.map((row) => {
    if (row.length !== header.length)
      throw new Error("Semilla con columnas inválidas: " + file);
    return Object.fromEntries(
      header.map((key, index) => [key, row[index] ?? ""]),
    );
  });
}

export async function seed(connectionString: string) {
  const [roles, permissions, conflicts, documentTypes, offices] =
    await Promise.all([
      readCsv("roles.csv"),
      readCsv("permisos.csv"),
      readCsv("conflictos-roles.csv"),
      readCsv("tipos-documentales.csv"),
      readCsv("aduanas.csv"),
    ]);
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("set local role agd_app");
    await client.query("select set_config('app.mode', 'platform', true)");
    await client.query(`insert into core.organizations(legal_name, trade_name, tax_id, kind, status)
      values ('Plataforma AGD', 'Plataforma', 'J-00000000-0', 'plataforma', 'verificada')
      on conflict(tax_id) do nothing`);
    await client.query(`insert into core.users(login, full_name, password_hash, status)
      values ('sistema', 'Sistema', 'login-disabled', 'bloqueado')
      on conflict (lower(login)) do nothing`);

    for (const role of roles) {
      await client.query(
        `insert into core.roles(code, name, profile_code, org_kinds, requires_mfa, scope)
        values ($1, $2, $3, $4, $5, $6)
        on conflict(code) do update set name=excluded.name, profile_code=excluded.profile_code,
          org_kinds=excluded.org_kinds, requires_mfa=excluded.requires_mfa, scope=excluded.scope`,
        [
          role.code,
          role.name,
          role.profile_code,
          role.org_kinds?.split(/\s+/),
          role.requires_mfa === "true",
          role.scope,
        ],
      );
    }
    for (const permission of permissions) {
      if (!permission.code) throw new Error("Permiso sin código");
      await client.query(
        `insert into core.permissions(code, module, description, is_critical, acts_on)
        values ($1, $2, $3, $4, $5)
        on conflict(code) do update set description=excluded.description, is_critical=excluded.is_critical,
          acts_on=excluded.acts_on`,
        [
          permission.code,
          permission.code.split(".")[0],
          permission.description,
          permission.is_critical === "true",
          permission.acts_on,
        ],
      );
      const profiles = permission.roles?.split(/\s+/).filter(Boolean) ?? [];
      const inserted = await client.query(
        `insert into core.role_permissions(role_id, permission_code)
        select id, $1 from core.roles where profile_code = any($2::text[])
        on conflict(role_id,permission_code) do update set permission_code=excluded.permission_code
        returning role_id`,
        [permission.code, profiles],
      );
      if (inserted.rowCount !== profiles.length)
        throw new Error("Perfil inválido: " + permission.code);
    }
    for (const conflict of conflicts) {
      const result = await client.query(
        `insert into core.role_conflicts(role_a, role_b, reason)
        select least(a.id,b.id), greatest(a.id,b.id), $3 from core.roles a cross join core.roles b
        where a.profile_code=$1 and b.profile_code=$2
        on conflict(role_a,role_b) do update set reason=excluded.reason`,
        [conflict.profile_a, conflict.profile_b, conflict.reason],
      );
      if (result.rowCount !== 1)
        throw new Error("Conflicto de perfiles inválido");
    }
    await client.query(`insert into core.uom(code, name, dimension, factor_to_base) values
      ('UND', 'Unidad', 'unidad', 1), ('PAL', 'Pallet', 'unidad', 1), ('CAJ', 'Caja', 'unidad', 1),
      ('KG', 'Kilogramo', 'peso', 1), ('TON', 'Tonelada', 'peso', 1000), ('M3', 'Metro cúbico', 'volumen', 1),
      ('DIA', 'Día', 'tiempo', 1) on conflict(code) do nothing`);
    await client.query(`insert into core.currencies(code,name) values
      ('VES','Bolívar'), ('USD','Dólar estadounidense'), ('UM','Unidad monetaria')
      on conflict(code) do nothing`);
    const typesExist = await client.query<{ exists: boolean }>(
      "select to_regclass('docs.document_types') is not null as exists",
    );
    if (typesExist.rows[0]?.exists) {
      for (const type of documentTypes) {
        await client.query(
          `insert into docs.document_types(code, engine, name, sensitivity, requires_expiry)
          values ($1,$2,$3,$4,$5)
          on conflict(code) do update set engine=excluded.engine, name=excluded.name`,
          [
            type.code,
            type.engine,
            type.name,
            type.sensitivity,
            type.requires_expiry === "true",
          ],
        );
      }
    }
    for (const office of offices) {
      await client.query(
        `insert into customs.customs_offices(code,name) values($1,$2)
        on conflict(code) do update set name=excluded.name`,
        [office.code, office.name],
      );
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await seed(readAdminConfig().DATABASE_OWNER_URL);
  console.log("Catálogos base cargados.");
}
