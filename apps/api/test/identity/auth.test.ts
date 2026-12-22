import { Client } from "pg";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createTestDatabase, testConfig } from "../setup/database.js";
import { post, strongPassword } from "./session-helper.js";

it("registra una cuenta pendiente, requiere el origen web y protege el acceso ante fallos repetidos", async () => {
  const database = await createTestDatabase();
  const app = await createApp(testConfig(database.appUrl));
  const admin = new Client({ connectionString: database.adminUrl });
  try {
    const credentials = { login: "prueba.login", password: strongPassword };
    const payload = { ...credentials, fullName: "Prueba" };
    expect(
      (
        await post(app, "register", payload, {
          origin: "http://example.invalid",
        })
      ).statusCode,
    ).toBe(403);
    const registered = await post(app, "register", payload);
    expect(registered.statusCode).toBe(202);
    expect(registered.json()).toEqual({ status: "recibido" });
    expect((await post(app, "register", payload)).json()).toEqual({
      status: "recibido",
    });

    const login = () => post(app, "login", credentials);
    const pending = await login();
    expect(pending.statusCode).toBe(401);
    const unknown = await post(app, "login", {
      ...credentials,
      login: "unknown",
    });
    expect(unknown.json().code).toBe(pending.json().code);

    await admin.connect();
    await admin.query("update core.users set status='activo' where login=$1", [
      credentials.login,
    ]);
    expect((await login()).statusCode).toBe(200);
    for (let index = 0; index < 4; index++) {
      expect(
        (await post(app, "login", { ...credentials, password: "Incorrecta" }))
          .statusCode,
      ).toBe(401);
    }
    expect((await login()).statusCode).toBe(429);
  } finally {
    await admin.end();
    await app.close();
    await database.close();
  }
});
