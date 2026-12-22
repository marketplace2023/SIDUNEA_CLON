import { hash } from "@node-rs/argon2";
import { Client } from "pg";
import { z } from "zod";
import { randomToken } from "./crypto.js";

const adminInput = z.object({
  login: z
    .string()
    .min(3)
    .max(60)
    .regex(/^[a-z0-9._-]+$/),
  name: z.string().trim().min(1).max(120),
});

export async function createPlatformAdmin(
  connectionString: string,
  input: z.input<typeof adminInput>,
  role: "superadmin" | "moderador" | "soporte" = "superadmin",
) {
  const { login, name } = adminInput.parse(input);
  const password = randomToken();
  const passwordHash = await hash(password, {
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });

  const client = new Client({ connectionString });
  await client.connect();
  try {
    await client.query("begin");
    await client.query("set local role agd_app");
    await client.query("select set_config('app.mode','platform',true)");
    const seed = await client.query<{ org_id: string; role_id: string }>(
      `
      select o.id as org_id, r.id as role_id from core.organizations o cross join core.roles r
      where o.tax_id = 'J-00000000-0' and o.kind='plataforma' and r.code=$1 and r.scope='plataforma'
    `,
      [role],
    );
    const target = seed.rows[0];
    if (!target)
      throw new Error("Ejecuta la semilla antes de crear el administrador.");
    await client.query("select set_config('app.org_id',$1,true)", [
      target.org_id,
    ]);
    const created = await client.query<{ id: string }>(
      `
      insert into core.users(login,full_name,password_hash,status,must_change_password)
      values($1,$2,$3,'activo',true) on conflict(lower(login)) do nothing returning id
    `,
      [login, name, passwordHash],
    );
    const userId = created.rows[0]?.id;
    if (!userId) throw new Error("El nombre de usuario ya está en uso.");
    await client.query(
      "insert into core.memberships(user_id, organization_id, role_id) values ($1,$2,$3)",
      [userId, target.org_id, target.role_id],
    );
    await client.query(
      `
      insert into ops.audit_events(organization_id, action, entity_type, entity_id, result, access_mode, trace_id)
      values ($1,$2,'user',$3,'ok','platform',$4)
    `,
      [
        target.org_id,
        role === "moderador"
          ? "create_market_moderator"
          : role === "soporte"
            ? "create_support_agent"
            : "create_platform_admin",
        userId,
        randomToken(),
      ],
    );
    await client.query("commit");
    return { userId, password };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}
