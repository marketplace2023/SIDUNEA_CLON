import { TOTP } from "otpauth";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { createPlatformAdmin } from "../../src/platform/bootstrap-admin.js";
import { createTestDatabase, testConfig } from "../setup/database.js";
import {
  origin,
  post,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";

it("mantiene la respuesta de solicitud uniforme y canjea la recuperación una sola vez", async () => {
  const db = await createTestDatabase();
  const app = await createApp(testConfig(db.appUrl));
  const admin = new Client({ connectionString: db.adminUrl });
  try {
    await admin.connect();
    await admin.query(
      "insert into core.users(login,full_name,status,password_hash) values('cuenta.prueba','Prueba','activo',$1)",
      [await createPasswordHash(strongPassword)],
    );
    const root = await createPlatformAdmin(db.ownerUrl, {
      login: "revisor.prueba",
      name: "Revisor",
    });
    let platform = sessionFrom(
      await post(app, "login", {
        login: "revisor.prueba",
        password: root.password,
      }),
    );
    platform = sessionFrom(
      await post(
        app,
        "password",
        { currentPassword: root.password, newPassword: strongPassword },
        platform,
      ),
    );
    const factor = await post(
      app,
      "mfa/setup",
      { password: strongPassword },
      platform,
    );
    const code = new TOTP({
      issuer: "AGD",
      label: "revisor.prueba",
      secret: factor.json().secret,
    }).generate();
    platform = sessionFrom(await post(app, "mfa/confirm", { code }, platform));

    const target = sessionFrom(
      await post(app, "login", {
        login: "cuenta.prueba",
        password: strongPassword,
      }),
    );
    const request = (login: string) =>
      post(app, "recovery-requests", { login, reason: "Solicitud de prueba" });
    const missing = await request("cuenta.inexistente"),
      received = await request("cuenta.prueba");
    expect(received.statusCode, received.body).toBe(202);
    expect(missing.json()).toEqual(received.json());
    const pending = await app.inject({
      url: "/v1/platform/recovery-requests",
      headers: platform,
    });
    expect(pending.statusCode, pending.body).toBe(200);
    expect(pending.json()).toHaveLength(1);
    const id = pending.json()[0].id;
    const approved = await app.inject({
      method: "POST",
      url: "/v1/platform/recovery-requests/" + id + "/approve",
      headers: { ...platform, origin },
      payload: { resetMfa: true },
    });
    expect(approved.statusCode, approved.body).toBe(200);
    const complete = () =>
      post(app, "recovery/complete", {
        login: "cuenta.prueba",
        newPassword: "Brisa-Rio-42!Luz",
        code: approved.json().code,
      });
    const outcomes = await Promise.all([complete(), complete()]);
    expect(outcomes.map((result) => result.statusCode).sort()).toEqual([
      204, 422,
    ]);
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: target })).statusCode,
    ).toBe(401);
    expect(
      (
        await post(app, "login", {
          login: "cuenta.prueba",
          password: "Brisa-Rio-42!Luz",
        })
      ).statusCode,
    ).toBe(200);
  } finally {
    await admin.end();
    await app.close();
    await db.close();
  }
});
