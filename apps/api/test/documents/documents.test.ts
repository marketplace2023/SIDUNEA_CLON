import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { TOTP } from "otpauth";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { CrossAccessConsumer } from "../../src/modules/audit-support/index.js";
import { DocumentJobs } from "../../src/modules/documents/index.js";
import { SequenceService } from "../../src/modules/identity/index.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { Database } from "../../src/platform/db/database.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { Outbox } from "../../src/platform/events/outbox.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
import { ClamAv } from "../../src/platform/files/clamav.js";
import { FileStore } from "../../src/platform/files/file-store.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
  testConfig,
} from "../setup/database.js";
import {
  origin,
  post,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";

it("recorre carga idempotente, revisión por otra persona y aislamiento de descargas", async () => {
  const db = await createTestDatabase();
  const files = await mkdtemp(join(tmpdir(), "agd-doc-"));
  const admin = new Client({ connectionString: db.adminUrl });
  let scan: "OK" | "unavailable" | "Test.Signature FOUND" = "OK";
  const scanner = createServer((socket) => {
    let request = Buffer.alloc(0);
    socket.on("data", (data) => {
      request = Buffer.concat([request, data]);
      if (request.equals(Buffer.from("zPING\0")))
        return void socket.end("PONG\0");
      if (
        request.length >= 14 &&
        request.subarray(-4).equals(Buffer.alloc(4))
      ) {
        if (scan === "unavailable") socket.end();
        else socket.end("stream: " + scan + "\0");
      }
    });
  });
  await new Promise<void>((resolve) => scanner.listen(0, "127.0.0.1", resolve));
  const address = scanner.address();
  if (!address || typeof address === "string")
    throw new Error("Missing socket");
  const app = await createApp({
    ...testConfig(db.appUrl),
    FILES_DIR: files,
    CLAMAV_PORT: address.port,
  });
  const worker = new Database(db.workerUrl);
  try {
    await seedBranches(db.adminUrl);
    await admin.connect();
    const digest = await createPasswordHash(strongPassword);
    for (const actor of [
      { login: "autor.doc", role: "revisor_documental", org: branches[0].org },
      {
        login: "revisor.doc",
        role: "revisor_documental",
        org: branches[0].org,
      },
      { login: "ajeno.doc", role: "revisor_documental", org: branches[1].org },
    ]) {
      await admin.query(
        `with actor as (insert into core.users(login,full_name,password_hash,status)
        values($1,$1,$2,'activo') returning id)
        insert into core.memberships(user_id,organization_id,role_id)
        select actor.id,$3,r.id from actor cross join core.roles r where r.code=$4`,
        [actor.login, digest, actor.org, actor.role],
      );
    }
    await admin.query(
      `insert into core.memberships(user_id,organization_id,role_id)
      select u.id,$1,r.id from core.users u cross join core.roles r
      where u.login='autor.doc' and r.code='org_admin'`,
      [branches[0].org],
    );
    async function authenticate(login: string) {
      const before = sessionFrom(
        await post(app, "login", { login, password: strongPassword }),
      );
      const setup = await post(
        app,
        "mfa/setup",
        { password: strongPassword },
        before,
      );
      expect(setup.statusCode, setup.body).toBe(200);
      const code = new TOTP({
        issuer: "AGD",
        label: login,
        secret: setup.json().secret,
      }).generate();
      return sessionFrom(await post(app, "mfa/confirm", { code }, before));
    }
    const author = await authenticate("autor.doc");
    const reviewer = await authenticate("revisor.doc");
    const other = await authenticate("ajeno.doc");
    const boundary = "agd-fixture-boundary";
    const metadata = {
      typeCode: "AGD-LEV-MKT-001",
      title: "Evidencia",
      issuerName: "Pruebas",
    };
    const pdf = "%PDF-1.7\nAGD fixture\n%%EOF\n";
    function upload(
      key: string,
      content: string | Buffer = pdf,
      info: object = metadata,
    ) {
      const header = Buffer.from(
        [
          "--" + boundary,
          'Content-Disposition: form-data; name="metadata"',
          "",
          JSON.stringify(info),
          "--" + boundary,
          'Content-Disposition: form-data; name="file"; filename="documento.pdf"',
          "Content-Type: application/pdf",
          "",
          "",
        ].join("\r\n"),
      );
      const payload = Buffer.concat([
        header,
        Buffer.from(content),
        Buffer.from("\r\n--" + boundary + "--\r\n"),
      ]);
      return app.inject({
        method: "POST",
        url: "/v1/documents",
        headers: {
          ...author,
          origin,
          "content-type": "multipart/form-data; boundary=" + boundary,
          "idempotency-key": key,
        },
        payload,
      });
    }

    const upload1 = await upload("first");
    expect(upload1.statusCode, upload1.body).toBe(201);
    const { documentId, versionId } = upload1.json();
    expect((await upload("first")).json()).toEqual(upload1.json());
    expect((await upload("first", pdf + "changed")).statusCode).toBe(409);
    const detail = "/v1/documents/" + documentId;
    const review = "/v1/document-versions/" + versionId + "/review";
    const download = "/v1/document-versions/" + versionId + "/content";
    expect((await app.inject({ url: detail, headers: other })).statusCode).toBe(
      404,
    );
    expect(
      (await app.inject({ url: download, headers: other })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ url: detail, headers: other })).json().code,
    ).toBe("NOT_FOUND");
    const events = new EventRegistry();
    new CrossAccessConsumer(
      worker,
      events,
      new SequenceService(worker),
    ).onModuleInit();
    await new EventDispatcher(worker, events).drain();
    expect(
      (
        await admin.query(`
      select count(*)::int as count from ops.incident_reports i join core.organizations o
      on i.organization_id=o.id where i.dedupe_key like 'acceso-ajeno:%' and o.kind='plataforma'
    `)
      ).rows[0].count,
    ).toBe(1);
    expect(
      (
        await admin.query(
          `
      select count(*)::int as count from ops.audit_events where organization_id=$1 and action='acceso_ajeno'
    `,
          [branches[0].org],
        )
      ).rows[0].count,
    ).toBe(3);
    const select = (actor: typeof author) =>
      app.inject({
        method: "POST",
        url: review,
        headers: { ...actor, origin, "if-match": '"1"' },
        payload: { result: "aprobado" },
      });
    expect((await select(author)).json().code).toBe("SAME_PERSON");
    const decision = await select(reviewer);
    expect(decision.statusCode, decision.body).toBe(200);
    const result = await app.inject({ url: download, headers: reviewer });
    expect(result.statusCode).toBe(200);
    expect(result.headers["x-content-type-options"]).toBe("nosniff");
    expect(result.body).toBe(pdf);
    expect(
      (await upload("fake", "Este archivo no es un PDF")).json().code,
    ).toBe("UNSUPPORTED_FILE");
    const executableHeader = Buffer.alloc(64);
    executableHeader.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
    expect(
      (await upload("executable-as-pdf", executableHeader)).json().code,
    ).toBe("UNSUPPORTED_FILE");
    scan = "Test.Signature FOUND";
    expect((await upload("rejected")).json().code).toBe("FILE_INFECTED");
    scan = "unavailable";
    const quarantine = await upload("quarantine");
    expect(quarantine.statusCode, quarantine.body).toBe(503);
    expect(quarantine.json().code).toBe("ANTIVIRUS_UNAVAILABLE");
    scan = "OK";
    expect((await upload("quarantine")).json().documentId).toBe(
      quarantine.json().documentId,
    );
    const pending = await app.inject({
      url: "/v1/documents/" + quarantine.json().documentId,
      headers: author,
    });
    expect(pending.json().versions[0].status).toBe("cuarentena");
    const jobs = new DocumentJobs(
      worker,
      new FileStore(files),
      new ClamAv("127.0.0.1", address.port),
      new Outbox(worker),
    );
    await worker.run({ mode: "worker" }, () => jobs.rescan());
    const reexamined = await app.inject({
      url: "/v1/documents/" + quarantine.json().documentId,
      headers: author,
    });
    expect(reexamined.json().versions[0].status).toBe("en_revision");

    const createGrant = await app.inject({
      method: "POST",
      url: "/v1/access-grants",
      headers: { ...author, origin },
      payload: {
        resourceType: "document",
        resourceId: quarantine.json().documentId,
        granteeOrgId: branches[1].org,
        scope: "read",
        sourceType: "soporte",
        reason: "Consulta temporal de evidencia",
        validUntil: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
    expect(createGrant.statusCode, createGrant.body).toBe(201);
    const grantedVersion = reexamined.json().versions[0].id;
    expect(
      (
        await app.inject({
          url: "/v1/document-versions/" + grantedVersion + "/content",
          headers: other,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/document-versions/" + grantedVersion + "/review",
          headers: { ...other, origin, "if-match": '"2"' },
          payload: { result: "aprobado" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/v1/access-grants/" + createGrant.json().id + "/revoke",
          headers: { ...author, origin, "if-match": '"1"' },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          url: "/v1/document-versions/" + grantedVersion + "/content",
          headers: other,
        })
      ).statusCode,
    ).toBe(404);
  } finally {
    await worker.onApplicationShutdown();
    await admin.end();
    await app.close();
    await new Promise<void>((resolve) => scanner.close(() => resolve()));
    await db.close();
    await rm(files, { recursive: true, force: true });
  }
});
