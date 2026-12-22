import { verify } from "@node-rs/argon2";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createPlatformAdmin } from "../../src/platform/bootstrap-admin.js";
import { createTestDatabase } from "../setup/database.js";

it("crea el administrador inicial y guarda el hash de su contraseña temporal", async () => {
  const fixture = await createTestDatabase();
  const admin = new Client({ connectionString: fixture.adminUrl });
  try {
    const actor = await createPlatformAdmin(fixture.ownerUrl, {
      login: "fixture.admin",
      name: "Test",
    });
    await admin.connect();
    const created = await admin.query(
      `select u.password_hash,u.must_change_password,r.code
      from core.users u join core.memberships m on m.user_id=u.id join core.roles r on r.id=m.role_id where u.id=$1`,
      [actor.userId],
    );
    expect(created.rows[0]).toMatchObject({
      must_change_password: true,
      code: "superadmin",
    });
    expect(created.rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(await verify(created.rows[0].password_hash, actor.password)).toBe(
      true,
    );
    await expect(
      createPlatformAdmin(fixture.ownerUrl, {
        login: "fixture.admin",
        name: "Test",
      }),
    ).rejects.toThrow("ya está en uso");
    const moderator = await createPlatformAdmin(
      fixture.ownerUrl,
      {
        login: "fixture.moderador",
        name: "Moderador",
      },
      "moderador",
    );
    const assigned = await admin.query(
      `
      select u.must_change_password,r.requires_mfa,rp.permission_code
      from core.users u join core.memberships m on m.user_id=u.id
      join core.roles r on r.id=m.role_id join core.role_permissions rp on rp.role_id=r.id
      where u.id=$1
    `,
      [moderator.userId],
    );
    expect(assigned.rows).toContainEqual({
      must_change_password: true,
      requires_mfa: true,
      permission_code: "market.listing.moderate",
    });
    expect(assigned.rows.map((row) => row.permission_code)).not.toContain(
      "identity.org.verify",
    );
    const support = await createPlatformAdmin(
      fixture.ownerUrl,
      { login: "fixture.soporte", name: "Soporte" },
      "soporte",
    );
    const supportRole = await admin.query(
      `select r.code,r.requires_mfa,u.must_change_password
      from core.users u join core.memberships m on m.user_id=u.id
      join core.roles r on r.id=m.role_id where u.id=$1`,
      [support.userId],
    );
    expect(supportRole.rows).toEqual([
      { code: "soporte", requires_mfa: true, must_change_password: true },
    ]);
  } finally {
    await admin.end();
    await fixture.close();
  }
});
