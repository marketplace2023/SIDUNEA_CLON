import { TOTP } from "otpauth";
import { Client } from "pg";
import { expect, it } from "vitest";
import { pageOf } from "@repo/contracts/common/page";
import {
  auditEvent,
  incidentRecord,
  notificationRecord,
} from "@repo/contracts/ops/operations";
import { createApp } from "../../src/create-app.js";
import ExcelJS from "exceljs";
import { history } from "@repo/contracts/ops/reports";
import {
  ReportWorker,
  NotificationConsumers,
} from "../../src/modules/audit-support/index.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { createPlatformAdmin } from "../../src/platform/bootstrap-admin.js";
import { Database } from "../../src/platform/db/database.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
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

it("verifica solamente el RIF o la evidencia de habilitación fijada y renueva el acceso de revisión", async () => {
  const db = await createTestDatabase();
  const app = await createApp(testConfig(db.appUrl));
  const admin = new Client({ connectionString: db.adminUrl });
  const worker = new Database(db.workerUrl);
  try {
    await seedBranches(db.adminUrl);
    await admin.connect();
    const org = branches[0].org;
    const user = (
      await admin.query(
        `insert into core.users(login,full_name,password_hash,status)
      values('solicitante','Solicitante',$1,'activo') returning id`,
        [await createPasswordHash(strongPassword)],
      )
    ).rows[0];
    await admin.query(
      `insert into core.memberships(user_id,organization_id,role_id)
      select $1,$2,id from core.roles where code='org_admin'`,
      [user.id, org],
    );
    const superadmin = await createPlatformAdmin(db.ownerUrl, {
      login: "plataforma.prueba",
      name: "Plataforma",
    });
    async function enroll(login: string, password: string, temporary = false) {
      let session = sessionFrom(await post(app, "login", { login, password }));
      if (temporary)
        session = sessionFrom(
          await post(
            app,
            "password",
            { currentPassword: password, newPassword: strongPassword },
            session,
          ),
        );
      const setup = await post(
        app,
        "mfa/setup",
        { password: strongPassword },
        session,
      );
      expect(setup.statusCode, setup.body).toBe(200);
      const code = new TOTP({
        issuer: "AGD",
        label: login,
        secret: setup.json().secret,
      }).generate();
      return sessionFrom(await post(app, "mfa/confirm", { code }, session));
    }
    const owner = await enroll("solicitante", strongPassword);
    const reviewer = await enroll(
      "plataforma.prueba",
      superadmin.password,
      true,
    );
    const doc = (
      await admin.query(
        `insert into docs.documents(organization_id,code,type_code,title,issuer_name)
      values($1,'RIF-PRUEBA','AGD-SEN-DOC-INF-001','RIF','Emisor') returning id`,
        [org],
      )
    ).rows[0];
    const version = (
      await admin.query(
        `insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,
      size_bytes,storage_ref,original_name,status,uploaded_by)
      values($1,$2,1,repeat('a',64),'application/pdf',20,'fixture','rif.pdf','en_revision',$3) returning id`,
        [org, doc.id, user.id],
      )
    ).rows[0];
    await admin.query(
      `insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose)
      values($1,$2,'organization',$1,'rif')`,
      [org, doc.id],
    );
    const submit = (etag: string) =>
      app.inject({
        method: "POST",
        url: "/v1/organizations/current/submit",
        headers: { ...owner, origin, "if-match": etag },
        payload: { rifVersionId: version.id },
      });
    const first = await submit('"1"');
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().status).toBe("en_revision");
    expect((await submit('"2"')).statusCode).toBe(409);
    await admin.query(
      `update core.access_grants set valid_from=clock_timestamp()-interval '3 days',
      valid_until=clock_timestamp()-interval '1 day' where source_id=$1`,
      [org],
    );
    const second = await submit('"2"');
    expect(second.statusCode, second.body).toBe(200);
    const decision = (evidenceRowVersion: number) =>
      app.inject({
        method: "POST",
        url: "/v1/platform/organizations/" + org + "/review",
        headers: { ...reviewer, origin, "if-match": '"3"' },
        payload: {
          rifVersionId: version.id,
          result: "verificada",
          evidenceRowVersion,
        },
      });
    expect((await decision(2)).statusCode).toBe(409);
    const saved = await decision(1);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().status).toBe("verificada");
    const grants = await admin.query(
      "select count(*)::int n from core.access_grants where source_id=$1 and revoked_at is null",
      [org],
    );
    expect(grants.rows[0].n).toBe(0);
    expect(
      (
        await admin.query(
          "select status from docs.document_versions where id=$1",
          [version.id],
        )
      ).rows[0].status,
    ).toBe("aprobado");

    const authorizationDocument = (
      await admin.query(
        `
        insert into docs.documents(organization_id,code,type_code,title,issuer_name)
        values($1,'HAB-PRUEBA','AGD-SID-DOC-INF-001','Habilitación','Emisor') returning id
      `,
        [org],
      )
    ).rows[0].id;
    async function addVersion(number: number) {
      return (
        await admin.query(
          `
        insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,size_bytes,
          storage_ref,original_name,status,uploaded_by)
        values($1,$2,$3,repeat('b',64),'application/pdf',20,'fixture','habilitacion.pdf','en_revision',$4) returning id
      `,
          [org, authorizationDocument, number, user.id],
        )
      ).rows[0].id;
    }
    const evidence = await addVersion(1);
    const create = (documentVersionId: string, replacesId?: string) =>
      app.inject({
        method: "POST",
        url: "/v1/org-authorizations",
        headers: { ...owner, origin },
        payload: {
          recintoId: null,
          kind: "Operación",
          number: "A-1",
          issuedBy: "Emisor",
          validFrom: replacesId ? "2027-01-01" : "2026-01-01",
          validUntil: replacesId ? "2080-12-31" : "2079-12-31",
          documentVersionId,
          ...(replacesId ? { replacesId } : {}),
        },
      });
    const requested = await create(evidence);
    expect(requested.statusCode, requested.body).toBe(201);
    const authorization = requested.json().id;
    const same = await create(evidence);
    expect(same.statusCode, same.body).toBe(409);
    const queue = () =>
      app.inject({ url: "/v1/platform/org-authorizations", headers: reviewer });
    expect((await queue()).json().items[0].evidenceRowVersion).toBe(1);
    await admin.query(
      `
      update core.access_grants set valid_from=clock_timestamp()-interval '3 days',
      valid_until=clock_timestamp()-interval '1 day' where source_id=$1
    `,
      [authorization],
    );
    expect((await queue()).json().items[0].evidenceRowVersion).toBeUndefined();
    const restored = await app.inject({
      method: "POST",
      url: "/v1/org-authorizations/" + authorization + "/submit",
      headers: { ...owner, origin, "if-match": '"1"' },
    });
    expect(restored.statusCode, restored.body).toBe(200);
    const resolve = (evidenceRowVersion: number) =>
      app.inject({
        method: "POST",
        url: "/v1/platform/org-authorizations/" + authorization + "/review",
        headers: { ...reviewer, origin, "if-match": '"2"' },
        payload: {
          result: "vigente",
          documentVersionId: evidence,
          evidenceRowVersion,
        },
      });
    expect((await resolve(99)).statusCode).toBe(409);
    const approved = await resolve(1);
    expect(approved.statusCode, approved.body).toBe(200);
    expect(approved.json().status).toBe("vigente");
    expect((await queue()).json().items).toHaveLength(0);
    await admin.query(
      "update core.org_authorizations set status='vencida',valid_until='2026-01-01' where id=$1",
      [authorization],
    );
    const renewed = await create(await addVersion(2), authorization);
    expect(renewed.statusCode, renewed.body).toBe(201);
    expect(renewed.json().replacesId).toBe(authorization);

    const incident = await app.inject({
      method: "POST",
      url: "/v1/incidents",
      headers: { ...owner, origin },
      payload: {
        kind: "operativo",
        severity: "critica",
        summary: "=Resumen de prueba",
      },
    });
    expect(incident.statusCode, incident.body).toBe(201);
    const createdIncident = incidentRecord.parse(incident.json());
    const closed = await app.inject({
      method: "PATCH",
      url: "/v1/incidents/" + createdIncident.id,
      headers: { ...owner, origin, "if-match": '"1"' },
      payload: { status: "cerrado", correctiveAction: "Acción comprobada" },
    });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(incidentRecord.parse(closed.json()).status).toBe("cerrado");

    const audit = await app.inject({
      url: "/v1/audit-events?action=incident.create",
      headers: owner,
    });
    expect(audit.statusCode, audit.body).toBe(200);
    expect(pageOf(auditEvent).parse(audit.json()).items[0]?.entityId).toBe(
      createdIncident.id,
    );
    const events = new EventRegistry();
    new ReportWorker(worker, events).onModuleInit();
    const cutoff = new Date().toISOString();
    const runReport = async (code = "bitacora") => {
      const request = await app.inject({
        method: "POST",
        url: "/v1/reports/runs",
        headers: { ...owner, origin },
        payload: { code, action: "incident.create", to: cutoff },
      });
      expect(request.statusCode, request.body).toBe(202);
      return request.json().id;
    };
    const firstRun = await runReport();
    new NotificationConsumers(worker, events).onModuleInit();
    await new EventDispatcher(worker, events).drain();
    const find = async (id: string) => {
      const res = await app.inject({ url: "/v1/reports/runs", headers: owner });
      expect(res.statusCode, res.body).toBe(200);
      return history.parse(res.json()).find((r) => r.id === id)!;
    };
    const report = await find(firstRun);
    expect(report, JSON.stringify(report)).toMatchObject({
      status: "listo",
      count: 1,
    });
    expect(report.files).toHaveLength(3);
    for (const file of report.files) {
      const url = "/v1/reports/exports/" + file.id + "/content";
      const response = await app.inject({ url, headers: owner });
      expect(response.statusCode).toBe(200);
      if (file.format === "csv") {
        expect(response.body).toContain(createdIncident.id);
        expect(response.body).toContain(report.hash);
      }
      if (file.format === "pdf")
        expect(response.body.startsWith("%PDF")).toBe(true);
      if (file.format === "xlsx") {
        const book = new ExcelJS.Workbook();
        await book.xlsx.load(response.rawPayload);
        expect(book.worksheets[0]!.getCell("F6").value).toBe(
          createdIncident.id,
        );
      }
    }
    const secondRun = await runReport();
    const summaryRun = await runReport("acciones");
    await new EventDispatcher(worker, events).drain();
    expect((await find(secondRun)).hash).toBe(report.hash);
    expect(await find(summaryRun)).toMatchObject({ count: 1, status: "listo" });
    await admin.query(
      "update ops.report_exports set expires_at=now()-interval '1 hour' where run_id=$1",
      [firstRun],
    );
    expect((await find(firstRun)).status).toBe("caducado");
    expect(
      (
        await app.inject({
          url: "/v1/reports/exports/" + report.files[0]!.id + "/content",
          headers: owner,
        })
      ).statusCode,
    ).toBe(404);
    const notices = await app.inject({
      url: "/v1/notifications",
      headers: owner,
    });
    expect(notices.statusCode, notices.body).toBe(200);
    const critical = pageOf(notificationRecord)
      .parse(notices.json())
      .items.find((item) => item.entityId === createdIncident.id);
    expect(critical?.severity).toBe("critico");
    const read = await app.inject({
      method: "POST",
      url: "/v1/notifications/" + critical?.id + "/read",
      headers: { ...owner, origin },
    });
    expect(read.statusCode, read.body).toBe(204);
  } finally {
    await worker.onApplicationShutdown();
    await admin.end();
    await app.close();
    await db.close();
  }
});
