import { TOTP } from "otpauth";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createPlatformAdmin } from "../../src/platform/bootstrap-admin.js";
import { createTestDatabase, testConfig } from "../setup/database.js";
import { post, sessionFrom, strongPassword } from "./session-helper.js";

it("obliga a cambiar la contraseña inicial, activa MFA y consume un código de respaldo una vez", async () => {
  const database = await createTestDatabase();
  const app = await createApp(testConfig(database.appUrl));
  try {
    const loginName = "prueba.mfa";
    const user = await createPlatformAdmin(database.ownerUrl, {
      login: loginName,
      name: "Prueba",
    });
    const initial = await post(app, "login", {
      login: loginName,
      password: user.password,
    });
    expect(initial.json().next).toBe("change_password");
    let cookie = sessionFrom(initial);
    const password = await post(
      app,
      "password",
      { currentPassword: user.password, newPassword: strongPassword },
      cookie,
    );
    expect(password.statusCode).toBe(204);
    cookie = sessionFrom(password);
    expect(
      (await app.inject({ url: "/v1/auth/sessions", headers: cookie })).json()
        .code,
    ).toBe("MFA_REQUIRED");
    const setup = await post(
      app,
      "mfa/setup",
      { password: strongPassword },
      cookie,
    );
    expect(setup.statusCode).toBe(200);
    const code = new TOTP({
      issuer: "AGD",
      label: loginName,
      secret: setup.json().secret,
    }).generate();
    const confirmed = await post(app, "mfa/confirm", { code }, cookie);
    expect(confirmed.statusCode).toBe(200);
    const backup: string[] = confirmed.json().recoveryCodes;
    expect(new Set(backup).size).toBe(10);
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: cookie })).statusCode,
    ).toBe(401);

    cookie = sessionFrom(
      await post(app, "login", { login: loginName, password: strongPassword }),
    );
    expect((await post(app, "mfa/verify", { code }, cookie)).statusCode).toBe(
      422,
    );
    const taken = await post(
      app,
      "mfa/verify",
      { recoveryCode: backup[0] },
      cookie,
    );
    expect(taken.statusCode).toBe(204);
    cookie = sessionFrom(taken);
    expect(
      (await app.inject({ url: "/v1/auth/sessions", headers: cookie }))
        .statusCode,
    ).toBe(200);

    cookie = sessionFrom(
      await post(app, "login", { login: loginName, password: strongPassword }),
    );
    for (let i = 0; i < 4; i++) {
      expect(
        (await post(app, "mfa/verify", { recoveryCode: backup[0] }, cookie))
          .statusCode,
      ).toBe(422);
    }
    expect(
      (await post(app, "mfa/verify", { recoveryCode: backup[0] }, cookie))
        .statusCode,
    ).toBe(429);
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: cookie })).statusCode,
    ).toBe(401);
  } finally {
    await app.close();
    await database.close();
  }
});
