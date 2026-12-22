import { Client } from "pg";
import { TOTP } from "otpauth";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { createTestDatabase, testConfig } from "../setup/database.js";
import { origin, post, sessionFrom, strongPassword } from "./session-helper.js";

it("crea una empresa, protege la concurrencia y revoca el acceso del miembro invitado", async () => {
  const fixture = await createTestDatabase();
  const admin = new Client({ connectionString: fixture.adminUrl });
  const app = await createApp(testConfig(fixture.appUrl));
  try {
    await admin.connect();
    await admin.query(
      `insert into core.users(login,full_name,password_hash,status)
      values('prueba.org','Org',$1,'activo'),('prueba.member','Member',$1,'activo')`,
      [await createPasswordHash(strongPassword)],
    );
    const invitee = { login: "prueba.member", password: strongPassword };
    let actor = sessionFrom(
      await post(app, "login", {
        login: "prueba.org",
        password: strongPassword,
      }),
    );
    const created = await app.inject({
      method: "POST",
      url: "/v1/organizations",
      headers: { ...actor, origin },
      payload: {
        legalName: "Depósito de prueba",
        tradeName: "Depósito",
        taxId: "J-00880880-9",
        kind: "agd",
      },
    });
    expect(created.statusCode).toBe(201);
    const organization = created.json();
    actor = sessionFrom(created);
    const configured = await post(
      app,
      "mfa/setup",
      { password: strongPassword },
      actor,
    );
    expect(configured.statusCode).toBe(200);
    const otp = new TOTP({
      issuer: "AGD",
      label: "prueba.org",
      secret: configured.json().secret,
    }).generate();
    const confirmed = await post(app, "mfa/confirm", { code: otp }, actor);
    expect(confirmed.statusCode).toBe(200);
    actor = sessionFrom(confirmed);

    const facility = await app.inject({
      method: "POST",
      url: "/v1/recintos",
      headers: { ...actor, origin },
      payload: {
        code: "PRUEBA",
        name: "Recinto de pruebas",
        address: "Local",
        kind: "almacen",
      },
    });
    expect(facility.statusCode).toBe(201);

    const patch = (header?: string) =>
      app.inject({
        method: "PATCH",
        url: "/v1/organizations/current",
        headers: {
          ...actor,
          origin,
          ...(header ? { "if-match": header } : {}),
        },
        payload: { tradeName: "Nuevo nombre" },
      });
    expect((await patch()).statusCode).toBe(428);
    const changed = await patch(String(created.headers.etag));
    expect(changed.statusCode).toBe(200);
    expect(changed.json().rowVersion).toBe(2);
    expect((await patch(String(created.headers.etag))).statusCode).toBe(409);

    const invitation = await app.inject({
      method: "POST",
      url: "/v1/organizations/current/invitations",
      headers: { ...actor, origin },
      payload: { login: invitee.login, roleCode: "comprador" },
    });
    expect(invitation.statusCode).toBe(201);
    const memberSession = sessionFrom(await post(app, "login", invitee));
    const accept = await app.inject({
      method: "POST",
      url: "/v1/invitations/accept",
      headers: { ...memberSession, origin },
      payload: { code: invitation.json().code },
    });
    expect(accept.statusCode).toBe(204);
    const switched = await post(
      app,
      "context",
      { organizationId: organization.id },
      memberSession,
    );
    expect(switched.statusCode).toBe(200);
    const currentMember = sessionFrom(switched);
    const members = await app.inject({
      url: "/v1/organizations/current/members",
      headers: actor,
    });
    expect(members.statusCode).toBe(200);
    const rows = members.json() as {
      login: string;
      id: string;
      rowVersion: number;
      roleCode: string;
    }[];
    const regular = rows.find((row) => row.login === invitee.login);
    const owner = rows.find((row) => row.roleCode === "org_admin");
    if (!regular || !owner) throw new Error("Expected both memberships");

    const revoke = (id: string, rowVersion: number) =>
      app.inject({
        method: "POST",
        url: "/v1/memberships/" + id + "/revoke",
        headers: { ...actor, origin, "if-match": '"' + rowVersion + '"' },
        payload: { reason: "Validación de la baja" },
      });
    expect((await revoke(owner.id, owner.rowVersion)).json().code).toBe(
      "LAST_ADMIN",
    );
    expect((await revoke(regular.id, regular.rowVersion)).statusCode).toBe(204);
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: currentMember }))
        .statusCode,
    ).toBe(401);
  } finally {
    await admin.end();
    await app.close();
    await fixture.close();
  }
});
