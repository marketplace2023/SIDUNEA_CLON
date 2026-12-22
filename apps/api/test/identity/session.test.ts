import { Client } from "pg";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
  testConfig,
} from "../setup/database.js";
import { post, sessionFrom, strongPassword } from "./session-helper.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";

it("renueva cookies al cambiar de empresa y aplica vigencia absoluta, inactividad y revocación", async () => {
  const database = await createTestDatabase();
  const admin = new Client({ connectionString: database.adminUrl });
  const app = await createApp(testConfig(database.appUrl));
  try {
    await seedBranches(database.adminUrl);
    await admin.connect();
    await admin.query(
      `insert into core.users(login,full_name,password_hash,status)
      values('prueba.session','Prueba',$1,'activo')`,
      [await createPasswordHash(strongPassword)],
    );
    for (const branch of branches) {
      await admin.query(
        `insert into core.memberships(user_id,organization_id,role_id)
        select u.id,$1,r.id from core.users u cross join core.roles r where u.login='prueba.session' and r.code='comprador'`,
        [branch.org],
      );
    }
    const login = () =>
      post(app, "login", { login: "prueba.session", password: strongPassword });
    let cookie = sessionFrom(await login());
    let me = await app.inject({ url: "/v1/auth/me", headers: cookie });
    expect(me.json().active.organizationId).toBe(branches[0].org);

    const refused = await post(
      app,
      "context",
      { organizationId: branches[1].org },
      { cookie: cookie.cookie },
    );
    expect(refused.json().code).toBe("BAD_CSRF");
    const switched = await post(
      app,
      "context",
      { organizationId: branches[1].org },
      cookie,
    );
    expect(switched.statusCode).toBe(200);
    expect(switched.json().active.organizationId).toBe(branches[1].org);
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: cookie })).statusCode,
    ).toBe(401);
    const newCookie = sessionFrom(switched);
    expect(
      (
        await post(app, "logout", undefined, {
          ...newCookie,
          "x-csrf-token": cookie["x-csrf-token"],
        })
      ).json().code,
    ).toBe("BAD_CSRF");

    await admin.query(
      "update core.sessions set expires_at=clock_timestamp()-interval '1 minute'",
    );
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: newCookie })).statusCode,
    ).toBe(401);
    cookie = sessionFrom(await login());
    await admin.query(
      "update core.sessions set last_seen_at=clock_timestamp()-interval '31 minutes'",
    );
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: cookie })).statusCode,
    ).toBe(401);
    cookie = sessionFrom(await login());
    me = await app.inject({ url: "/v1/auth/me", headers: cookie });
    await admin.query(
      "update core.memberships set status='revocada' where organization_id=$1",
      [me.json().active.organizationId],
    );
    expect(
      (await app.inject({ url: "/v1/auth/me", headers: cookie })).statusCode,
    ).toBe(401);
  } finally {
    await admin.end();
    await app.close();
    await database.close();
  }
});
