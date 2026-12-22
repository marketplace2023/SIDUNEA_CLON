import { TOTP } from "otpauth";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { NotificationConsumers } from "../../src/modules/audit-support/index.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { Database } from "../../src/platform/db/database.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
import {
  origin,
  post,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
  testConfig,
} from "../setup/database.js";

it("respeta los permisos del ticket, el plazo hábil y la visibilidad del centro de ayuda", async () => {
  const fixture = await createTestDatabase();
  const admin = new Client({ connectionString: fixture.adminUrl });
  const worker = new Database(fixture.workerUrl);
  const app = await createApp(testConfig(fixture.appUrl));
  try {
    await seedBranches(fixture.adminUrl);
    await admin.connect();
    const password = await createPasswordHash(strongPassword);
    const platform = (
      await admin.query<{ id: string }>(
        "select id from core.organizations where kind='plataforma'",
      )
    ).rows[0]!.id;
    const org = branches[0].org;
    const people = [
      { login: "solicita", role: "comprador", org },
      { login: "companero", role: "comprador", org },
      { login: "particular", role: null, org: null },
      { login: "atiende", role: "soporte", org: platform },
    ];
    let agentId = "";
    for (const person of people) {
      const result = await admin.query<{ id: string }>(
        "insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id",
        [person.login, password],
      );
      const id = result.rows[0]!.id;
      if (person.role)
        await admin.query(
          "insert into core.memberships(user_id,organization_id,role_id) select $1,$2,id from core.roles where code=$3",
          [id, person.org, person.role],
        );
      if (person.role === "soporte") agentId = id;
    }

    async function authenticate(login: string, mfa = false) {
      const logged = await post(app, "login", {
        login,
        password: strongPassword,
      });
      expect(logged.statusCode).toBe(200);
      const session = sessionFrom(logged);
      if (!mfa) return session;
      const setup = await post(
        app,
        "mfa/setup",
        { password: strongPassword },
        session,
      );
      expect(setup.statusCode).toBe(200);
      const code = new TOTP({
        issuer: "AGD",
        label: login,
        secret: setup.json().secret,
      }).generate();
      return sessionFrom(await post(app, "mfa/confirm", { code }, session));
    }
    const requester = await authenticate("solicita");
    const peer = await authenticate("companero");
    const personal = await authenticate("particular");
    const staff = await authenticate("atiende", true);
    const create = (headers: ReturnType<typeof sessionFrom>, subject: string) =>
      app.inject({
        method: "POST",
        url: "/v1/support/tickets",
        headers: { ...headers, origin },
        payload: {
          subject,
          category: "marketplace",
          priority: "P1",
          body: "Necesito ayuda con esta consulta.",
        },
      });
    const open = await create(requester, "Consulta de la empresa");
    expect(open.statusCode, open.body).toBe(201);
    const original = open.json();
    expect(original).toMatchObject({
      priority: "P1",
      status: "abierto",
      firstResponseAt: null,
      messages: [{ author: "solicitante", internal: false }],
    });
    expect(original.code).toMatch(/^SOP-\d{4}-\d{6}$/);
    const personalOpen = await create(personal, "Consulta sin empresa");
    expect(personalOpen.statusCode, personalOpen.body).toBe(201);
    const personalTicket = personalOpen.json();
    expect(personalTicket.code).not.toBe(original.code);
    const url = "/v1/support/tickets/" + original.id;
    const get = (url: string, headers?: ReturnType<typeof sessionFrom>) =>
      app.inject({ url, headers });
    const reply = (
      headers: ReturnType<typeof sessionFrom>,
      body: string,
      internal = false,
      urlBase = url,
    ) =>
      app.inject({
        method: "POST",
        url: urlBase + "/messages",
        headers: { ...headers, origin },
        payload: { body, internal },
      });
    const patch = (
      headers: ReturnType<typeof sessionFrom>,
      version: number,
      payload: object,
      urlBase = url,
    ) =>
      app.inject({
        method: "PATCH",
        url: urlBase,
        headers: { ...headers, origin, "if-match": '"' + version + '"' },
        payload,
      });
    expect((await get("/v1/support/tickets", peer)).json().items).toEqual([]);
    expect((await get(url, peer)).statusCode).toBe(404);
    expect((await reply(peer, "Soy otro usuario")).statusCode).toBe(404);
    expect(
      (await get("/v1/platform/support/tickets", requester)).statusCode,
    ).toBe(403);
    expect(
      (await patch(requester, original.rowVersion, { priority: "P2" }))
        .statusCode,
    ).toBe(403);
    expect(
      (await reply(requester, "Nota de solicitante", true)).statusCode,
    ).toBe(403);
    const queue = await get("/v1/platform/support/tickets?priority=P1", staff);
    expect(queue.statusCode, queue.body).toBe(200);
    expect(queue.json().items.map((item: { id: string }) => item.id)).toEqual([
      personalTicket.id,
      original.id,
    ]);
    expect(
      (await get("/v1/platform/support/agents", staff)).json(),
    ).toContainEqual({ id: agentId, name: "atiende" });

    const assigned = await patch(staff, original.rowVersion, {
      assigneeId: agentId,
      priority: "P2",
    });
    expect(assigned.statusCode, assigned.body).toBe(200);
    expect(assigned.json()).toMatchObject({
      assigneeId: agentId,
      priority: "P2",
      status: "asignado",
    });
    expect(Date.parse(assigned.json().firstResponseDue)).toBeGreaterThan(
      Date.parse(original.firstResponseDue),
    );
    expect(
      (await patch(staff, original.rowVersion, { status: "en_atencion" }))
        .statusCode,
    ).toBe(409);
    const note = await reply(staff, "Referencia interna confidencial", true);
    expect(note.statusCode, note.body).toBe(201);
    expect(note.json()).toMatchObject({
      firstResponseAt: null,
      status: "asignado",
    });
    expect(note.json().messages.at(-1)).toMatchObject({ internal: true });
    expect((await get(url, requester)).json().messages).toHaveLength(1);
    const response = await reply(staff, "Ya estamos atendiendo tu consulta.");
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json()).toMatchObject({
      firstResponseAt: expect.any(String),
      status: "en_atencion",
    });
    const visible = await get(url + "?limit=1", requester);
    expect(visible.json().messages).toMatchObject([
      { author: "soporte", internal: false },
    ]);
    const older = await get(
      url + "?limit=1&cursor=" + visible.json().previousCursor,
      requester,
    );
    expect(older.json().messages).toMatchObject([{ author: "solicitante" }]);
    expect(
      (await patch(staff, response.json().rowVersion, { status: "cerrado" }))
        .statusCode,
    ).toBe(422);
    const closed = await patch(staff, response.json().rowVersion, {
      status: "cerrado",
      resolution: "El acceso fue restablecido.",
    });
    expect(closed.statusCode, closed.body).toBe(200);
    expect((await get(url, requester)).json()).toMatchObject({
      status: "cerrado",
      resolution: "El acceso fue restablecido.",
      firstResponseAt: response.json().firstResponseAt,
    });
    expect((await reply(requester, "Otro mensaje")).statusCode).toBe(409);
    const personalUrl = "/v1/support/tickets/" + personalTicket.id;
    expect(
      (await reply(staff, "Tu cuenta ya está activa.", false, personalUrl))
        .statusCode,
    ).toBe(201);

    const events = new EventRegistry();
    new NotificationConsumers(worker, events).onModuleInit();
    await new EventDispatcher(worker, events).drain();
    const unread = await get("/v1/notifications", requester);
    expect(
      unread
        .json()
        .items.filter(
          (item: { entityId: string }) => item.entityId === original.id,
        ),
    ).toHaveLength(3);
    expect(unread.body).not.toContain("Referencia interna confidencial");
    expect((await get("/v1/notifications", peer)).json().items).toEqual([]);
    expect(
      (await get("/v1/notifications", personal)).json().items,
    ).toContainEqual(expect.objectContaining({ entityId: personalTicket.id }));
    expect((await get("/v1/notifications", staff)).json().items).toContainEqual(
      expect.objectContaining({
        entityId: original.id,
        title: "Nuevo ticket de soporte",
      }),
    );

    const article = {
      slug: "guia-gestion",
      title: "Gestión de consultas",
      category: "Soporte",
      stage: "E2",
      body: "Desde Soporte puedes consultar tus tickets.",
    };
    const newArticle = (headers: ReturnType<typeof sessionFrom>) =>
      app.inject({
        method: "POST",
        url: "/v1/help-articles",
        headers: { ...headers, origin },
        payload: article,
      });
    expect((await newArticle(requester)).statusCode).toBe(403);
    const draft = await newArticle(staff);
    expect(draft.statusCode, draft.body).toBe(201);
    expect(draft.json()).toMatchObject({ status: "borrador" });
    const articleUrl = "/v1/help-articles/" + article.slug;
    expect((await get(articleUrl)).statusCode).toBe(404);
    expect((await get("/v1/help-articles")).json().items).toEqual([]);
    expect(
      (await get("/v1/platform/help-articles", staff)).json().items,
    ).toHaveLength(1);
    const publish = await patch(
      staff,
      draft.json().rowVersion,
      { status: "publicado" },
      articleUrl,
    );
    expect(publish.statusCode, publish.body).toBe(200);
    expect((await get(articleUrl)).json()).toMatchObject(article);
    const search = await get("/v1/help-articles?q=GESTION&stage=E2");
    expect(search.json().items).toHaveLength(1);
    expect(search.json().items[0]).not.toHaveProperty("body");
    expect((await get("/v1/help-articles?stage=E1")).json().items).toEqual([]);
    expect(
      (
        await patch(
          staff,
          publish.json().rowVersion,
          { status: "retirado" },
          articleUrl,
        )
      ).statusCode,
    ).toBe(200);
    expect((await get(articleUrl)).statusCode).toBe(404);
    expect((await get("/v1/help-articles")).json().items).toEqual([]);
    expect(
      (
        await admin.query(
          "select action from ops.audit_events where entity_type='help_article' order by occurred_at",
        )
      ).rows.map((row) => row.action),
    ).toEqual(["ops.help.create", "ops.help.publish", "ops.help.withdraw"]);

    const deadline = async (start: string) =>
      (
        await admin.query<{ due: Date }>(
          "select ops.support_response_due($1,60) as due",
          [start],
        )
      ).rows[0]!.due.toISOString();
    expect(await deadline("2026-12-18T20:59:00Z")).toBe(
      "2026-12-21T12:59:00.000Z",
    );
    expect(await deadline("2026-12-18T21:00:00Z")).toBe(
      "2026-12-21T13:00:00.000Z",
    );
    await admin.query(
      "insert into core.holidays(day,name) values ('2026-12-21','Feriado de prueba')",
    );
    expect(await deadline("2026-12-18T21:00:00Z")).toBe(
      "2026-12-22T13:00:00.000Z",
    );
  } finally {
    await app.close();
    await worker.onApplicationShutdown();
    await admin.end();
    await fixture.close();
  }
}, 45_000);
