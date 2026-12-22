import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer } from "@nestjs/core";
import { TOTP } from "otpauth";
import { Client } from "pg";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { ACCESS, type AccessPolicy } from "../../src/platform/http/access.js";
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

import { panels } from "@repo/contracts/ops/dashboards";
import { DashboardsController } from "../../src/modules/audit-support/index.js";
import type { SessionContext } from "../../src/platform/http/request-context.js";
const classified = {
  "GET /v1/pilots/:id": "e8-tenant",
  "POST /v1/pilots/:id": "e8-tenant",
  "GET /v1/pilots/:id/report": "e8-tenant",
  "POST /v1/reconciliation-items/:id/explain": "e8-tenant",
  "GET /v1/dashboards/:code": "e8-tenant",
  "GET /v1/reports/exports/:id/content": "e8-tenant",
  "GET /v1/lms/verify/:code": "public",
  "GET /v1/lms/certificates/:id/pdf": "e7-student",
  "POST /v1/lms/certificates/:id/revoke": "e7-tenant",
  "GET /v1/lms/course-versions/:id/questions": "e7-tenant",
  "POST /v1/lms/course-versions/:id/questions": "e7-tenant",
  "GET /v1/lms/enrollments/:id/assessments": "e7-student",
  "POST /v1/lms/assessments/:id/attempts": "e7-student",
  "POST /v1/lms/attempts/:id/submit": "e7-student",
  "POST /v1/lms/attempts/:id/grade": "e7-tenant",
  "PUT /v1/lms/enrollments/:id/progress": "e7-student",
  "POST /v1/lms/enrollments/:id/activate": "e7-tenant",
  "POST /v1/lms/courses/:id/versions": "e7-tenant",
  "POST /v1/lms/course-versions/:id/content": "e7-tenant",
  "POST /v1/lms/course-versions/:id/submit": "e7-tenant",
  "POST /v1/lms/course-versions/:id/publish": "e7-tenant",
  "POST /v1/lms/course-versions/:id/return": "e7-tenant",
  "POST /v1/lms/course-versions/:id/retire": "e7-tenant",
  "DELETE /v1/auth/sessions/:id": "user",
  "DELETE /v1/organizations/current/invitations/:id": "tenant",
  "GET /v1/document-versions/:id/content": "tenant",
  "GET /v1/documents/:id": "tenant",
  "GET /v1/recintos/:id": "tenant",
  "PATCH /v1/document-types/:code": "platform",
  "PATCH /v1/incidents/:id": "tenant",
  "PATCH /v1/recintos/:id": "tenant",
  "POST /v1/access-grants/:id/revoke": "tenant",
  "POST /v1/catalogs/exchange-rates/:id/approve": "platform",
  "POST /v1/document-versions/:id/review": "tenant",
  "POST /v1/document-versions/:id/revoke": "tenant",
  "POST /v1/documents/:id/links": "tenant",
  "POST /v1/documents/:id/versions": "tenant",
  "POST /v1/memberships/:id/revoke": "tenant",
  "POST /v1/notifications/:id/read": "user",
  "POST /v1/org-authorizations/:id/submit": "tenant",
  "POST /v1/platform/events/:id/retry": "platform",
  "POST /v1/platform/jobs/:id/retry": "platform",
  "POST /v1/platform/org-authorizations/:id/review": "platform",
  "POST /v1/platform/organizations/:id/reactivate": "platform",
  "POST /v1/platform/organizations/:id/review": "platform",
  "POST /v1/platform/organizations/:id/suspend": "platform",
  "POST /v1/platform/recovery-requests/:id/approve": "platform",
  "POST /v1/platform/recovery-requests/:id/reject": "platform",
  "POST /v1/platform/users/:id/activate": "platform",
  "POST /v1/platform/users/:id/block": "platform",
  "PATCH /v1/market/categories/:id": "platform",
  "POST /v1/market/listings/:id/moderate": "platform",
  "GET /v1/market/listings/:id/availability": "market-tenant",
  "PATCH /v1/market/listings/:id": "market-tenant",
  "POST /v1/market/listings/:id/price-lists": "market-tenant",
  "POST /v1/market/listings/:id/resume": "market-tenant",
  "POST /v1/market/listings/:id/submit": "market-tenant",
  "POST /v1/market/listings/:id/suspend": "market-tenant",
  "POST /v1/market/price-lists/:id/activate": "market-tenant",
  "PUT /v1/market/listings/:id/availability": "market-tenant",
  "GET /v1/market/rfqs/:id": "market-tenant",
  "POST /v1/market/rfqs/:id/cancel": "market-tenant",
  "GET /v1/market/rfq-invitations/:id": "market-tenant",
  "POST /v1/market/rfq-invitations/:id/quotations": "market-tenant",
  "POST /v1/market/quotations/:id/accept": "market-tenant",
  "PUT /v1/market/cart/items/:id": "market-tenant",
  "DELETE /v1/market/cart/items/:id": "market-tenant",
  "GET /v1/market/orders/:id": "market-tenant",
  "GET /v1/market/seller-orders/:id": "market-tenant",
  "POST /v1/market/seller-orders/:id/cancel": "market-tenant",
  "GET /v1/support/tickets/:id": "support-user",
  "POST /v1/support/tickets/:id/messages": "support-user",
  "PATCH /v1/support/tickets/:id": "platform",
  "GET /v1/customs/cases/:id/operations": "e4-tenant",
  "POST /v1/customs/regimes/:id/approve": "e4-tenant",
  "POST /v1/customs/permit-requirements/:id/approve": "e4-tenant",
  "POST /v1/customs/cases/:id/regime": "e4-tenant",
  "POST /v1/customs/cases/:id/declarations": "e4-tenant",
  "POST /v1/customs/declarations/:id/register": "e4-tenant",
  "POST /v1/customs/declarations/:id/validate": "e4-tenant",
  "POST /v1/customs/declarations/:id/official": "e4-tenant",
  "POST /v1/customs/manifests/:id/bills": "e4-tenant",
  "POST /v1/customs/manifests/:id/transmit": "e4-tenant",
  "POST /v1/customs/manifests/:id/arrival": "e4-tenant",
  "POST /v1/customs/manifests/:id/void": "e4-tenant",
  "POST /v1/customs/manifest-bills/:id/houses": "e4-tenant",
  "POST /v1/customs/manifest-bills/:id/remove": "e4-tenant",
  "POST /v1/customs/risk-matrices/:id/publish": "e4-tenant",
  "POST /v1/customs/selectivity/:id/act": "e4-tenant",
  "POST /v1/customs/selectivity/:id/confrontation": "e4-tenant",
  "POST /v1/customs/fines/:id/decision": "e4-tenant",
  "POST /v1/customs/selectivity/:id/inspector": "e4-tenant",
  "POST /v1/customs/selectivity/:id/audit": "e4-tenant",
  "POST /v1/customs/selectivity/:id/official": "e4-tenant",
  "POST /v1/customs/cases/:id/requirements": "e4-tenant",
  "POST /v1/customs/requirements/:id/document": "e4-tenant",
  "POST /v1/customs/requirements/:id/waiver": "e4-tenant",
  "POST /v1/customs/requirements/:id/waiver/approve": "e4-tenant",
  "POST /v1/customs/cases/:id/official-events": "e4-tenant",
  "POST /v1/customs/official-events/:id/review": "e4-tenant",
  "POST /v1/customs/holds/:id/lift": "e4-tenant",
  "POST /v1/customs/discrepancies/:id/resolve": "e4-tenant",
  "POST /v1/customs/cases/:id/approve": "e4-tenant",
  "POST /v1/agd/release-orders/:id/evaluate": "e4-tenant",
  "POST /v1/agd/release-orders/:id/waivers": "e4-tenant",
  "POST /v1/agd/release-waivers/:id/approve": "e4-tenant",
  "POST /v1/agd/release-orders/:id/authorize": "e4-tenant",
  "POST /v1/agd/release-orders/:id/prepare": "e4-tenant",
  "GET /v1/agd/release-orders/:id/picking": "e4-tenant",
  "POST /v1/agd/release-orders/:id/picking": "e4-tenant",
  "POST /v1/agd/release-orders/:id/deliver": "e4-tenant",
  "POST /v1/agd/gate-passes/:id/inspection": "e4-tenant",
  "POST /v1/agd/gate-passes/:id/control": "e4-tenant",
  "POST /v1/agd/gate-passes/:id/resolution": "e4-tenant",
  "POST /v1/agd/gate-passes/:id/exit": "e4-tenant",
  "POST /v1/customs/bulletins/:id/payment": "e4-tenant",
  "POST /v1/customs/duty-payments/:id/decision": "e4-tenant",
  "POST /v1/customs/exit-passes/:id/official": "e4-tenant",
  "POST /v1/customs/transit-guarantees/:id/decision": "e4-tenant",
  "POST /v1/customs/declarations/:id/transit": "e4-tenant",
  "POST /v1/customs/transits/:id/departure": "e4-tenant",
  "POST /v1/customs/transits/:id/arrival": "e4-tenant",
  "POST /v1/customs/transits/:id/resolution": "e4-tenant",
  "POST /v1/customs/bonded-accounts/:id/withdrawals": "e4-tenant",
  "POST /v1/customs/exporters/:id/decision": "e4-tenant",
  "POST /v1/customs/exporters/:id/products": "e4-tenant",
  "POST /v1/customs/export-products/:id/decision": "e4-tenant",
  "POST /v1/customs/cases/:id/inspection-requests": "e4-tenant",
  "POST /v1/customs/export-permits/:id/decision": "e4-tenant",
  "POST /v1/customs/inspection-requests/:id/schedule": "e4-tenant",
  "POST /v1/customs/inspection-requests/:id/void": "e4-tenant",
  "POST /v1/customs/inspection-requests/:id/act": "e4-tenant",
  "POST /v1/customs/manifests/:id/reshipments": "e4-tenant",
  "POST /v1/customs/reshipments/:id/decision": "e4-tenant",
  "POST /v1/customs/reshipments/:id/shipment": "e4-tenant",
  "POST /v1/agd/release-orders/:id/revert": "e4-tenant",
  "POST /v1/agd/release-orders/:id/cancel": "e4-tenant",
  "POST /v1/market/seller-orders/:id/executions": "e5-tenant",
  "POST /v1/market/executions/:id/accept": "e5-tenant",
  "POST /v1/fiscal/books/:id/close": "e5-tenant",
  "POST /v1/agd/certificates/:id/issue": "e5-tenant",
  "POST /v1/agd/pledges/:id/activate": "e5-tenant",
  "POST /v1/agd/pledges/:id/release": "e5-tenant",
  "POST /v1/market/seller-orders/:id/reviews": "e5-tenant",
  "POST /v1/market/seller-orders/:id/disputes": "e5-tenant",
  "POST /v1/market/disputes/:id/resolve": "e5-tenant",
  "POST /v1/market/reviews/:id/moderate": "e5-tenant",
  "POST /v1/erp/invoices/:id/issue": "e5-tenant",
  "POST /v1/erp/invoices/:id/credit-notes": "e5-tenant",
  "POST /v1/erp/invoices/:id/debit-notes": "e5-tenant",
  "POST /v1/erp/payments/:id/review": "e5-tenant",
  "POST /v1/erp/journal-entries/:id/post": "e5-tenant",
  "POST /v1/erp/journal-entries/:id/reverse": "e5-tenant",
  "POST /v1/erp/purchase-orders/:id/approve": "e5-tenant",
  "POST /v1/erp/purchase-orders/:id/acceptances": "e5-tenant",
  "POST /v1/erp/vendor-bills/:id/approve": "e5-tenant",
  "POST /v1/erp/payment-orders/:id/authorize": "e5-tenant",
  "POST /v1/erp/payment-orders/:id/execute": "e5-tenant",
  "POST /v1/erp/budgets/:id/approve": "e5-tenant",
  "POST /v1/tos/vessel-calls/:id/berth-plans": "e6-tenant",
  "POST /v1/tos/berth-plans/:id/approve": "e6-tenant",
  "POST /v1/tos/stowage-plans/:id/approve": "e6-tenant",
  "POST /v1/tos/vessel-calls/:id/dock": "e6-tenant",
  "POST /v1/tos/container-visits/:id/discharge": "e6-tenant",
  "POST /v1/tos/container-visits/:id/place": "e6-tenant",
  "POST /v1/tos/container-visits/:id/load": "e6-tenant",
  "POST /v1/tos/equipment-jobs/:id/finish": "e6-tenant",
  "POST /v1/tos/gate-appointments/:id/cancel": "e6-tenant",
  "POST /v1/tos/container-visits/:id/holds": "e6-tenant",
  "POST /v1/tos/container-holds/:id/lift": "e6-tenant",
  "POST /v1/tos/transfer-orders/:id/depart": "e6-tenant",
  "POST /v1/tos/equipment/:id/inspections": "e6-tenant",
  "POST /v1/erp/periods/:id/close": "e5-tenant",
  "POST /v1/market/settlements/:id/review": "e5-tenant",
  "POST /v1/fiscal/rules/:id/approve": "e4-tenant",
  "POST /v1/fiscal/evidence/:id/review": "e4-tenant",
  "POST /v1/fiscal/evidence/:id/revoke": "e4-tenant",
  "POST /v1/fiscal/obligations/:id/close": "e4-tenant",
  "POST /v1/fiscal/authority-requests/:id/respond": "e4-tenant",
  "POST /v1/fiscal/authority-requests/:id/close": "e4-tenant",
  "POST /v1/customs/mandates/:id/review": "e4-tenant",
  "POST /v1/customs/cases/:id/bills-of-lading": "e4-tenant",
  "POST /v1/customs/custody-dossiers/:id/review": "e4-tenant",
  "PATCH /v1/agd/sites/:id": "e3-tenant",
  "GET /v1/agd/contracts/:id": "e3-tenant",
  "PATCH /v1/agd/contracts/:id": "e3-tenant",
  "POST /v1/agd/contracts/:id/submit": "e3-tenant",
  "POST /v1/agd/contracts/:id/approve": "e3-tenant",
  "GET /v1/agd/inbound-orders/:id": "e3-tenant",
  "PATCH /v1/agd/inbound-orders/:id": "e3-tenant",
  "POST /v1/agd/inbound-orders/:id/authorize": "e3-tenant",
  "PATCH /v1/wms/locations/:id": "e3-tenant",
  "GET /v1/agd/inbound-orders/:id/reception": "e3-tenant",
  "GET /v1/agd/inbound-orders/:id/reception/pdf": "e3-tenant",
  "POST /v1/agd/inbound-orders/:id/arrive": "e3-tenant",
  "POST /v1/agd/inbound-orders/:id/confirm": "e3-tenant",
  "POST /v1/agd/inbound-orders/:id/close": "e3-tenant",
  "GET /v1/agd/inbound-orders/:id/follow-up": "e3-tenant",
  "PATCH /v1/agd/discrepancies/:id": "e3-tenant",
  "POST /v1/agd/discrepancies/:id/resolve": "e3-tenant",
  "POST /v1/agd/custody-reservations/:id/release": "e3-tenant",
  "GET /v1/agd/contracts/:id/charge-rates": "e3-tenant",
  "GET /v1/agd/contracts/:id/charges": "e3-tenant",
  "POST /v1/agd/charges/:id/approve": "e3-tenant",
  "PATCH /v1/agd/inbound-orders/:id/signed-act": "e3-tenant",
  "GET /v1/wms/receipts/:id": "e3-tenant",
  "POST /v1/wms/receipts/:id/count": "e3-tenant",
  "POST /v1/wms/receipts/:id/photos": "e3-tenant",
  "GET /v1/wms/warehouses/:id/placements": "e3-tenant",
  "POST /v1/wms/handling-units/:id/putaway": "e3-tenant",
  "POST /v1/wms/handling-units/:id/split": "e3-tenant",
  "POST /v1/wms/handling-units/:id/sscc": "e3-tenant",
  "POST /v1/wms/handling-units/:id/quarantine": "e3-tenant",
  "POST /v1/wms/quarantine-cases/:id/resolve": "e3-tenant",
  "GET /v1/wms/count-sessions/:id": "e3-tenant",
  "POST /v1/wms/count-sessions/:id/close": "e3-tenant",
  "POST /v1/wms/count-lines/:id/register": "e3-tenant",
  "POST /v1/wms/adjustments/:id/approve": "e3-tenant",
  "POST /v1/tos/announcements/:id/accept": "e6-tenant",
  "POST /v1/tos/cargo-lists/:id/accept": "e6-tenant",
  "GET /v1/messages/:id": "e6-tenant",
  "POST /v1/messages/:id/answer": "e6-tenant",
  "POST /v1/customs/manifests/:id/announce": "e6-tenant",
  "POST /v1/customs/vessel-calls/:id/load-list": "e6-tenant",
  "POST /v1/customs/manifest-bills/:id/houses/import": "e4-tenant",
  "GET /v1/customs/manifests/:id/xml": "e4-tenant",
  "GET /v1/customs/manifest-bills/:id/xml": "e4-tenant",
  "GET /v1/customs/declarations/:id/xml": "e4-tenant",
  "POST /v1/fiscal/tariff-editions/:id/lines": "e4-tenant",
  "DELETE /v1/fiscal/tariff-editions/:id": "e4-tenant",
  "POST /v1/fiscal/tariff-editions/:id/publish": "e4-tenant",
  "POST /v1/agd/contracts/:id/inventory-messages": "e3-tenant",
} as const;
type ScopedRoute = {
  [Route in keyof typeof classified]: (typeof classified)[Route] extends
    "tenant" | "user"
    ? Route
    : never;
}[keyof typeof classified];

it("clasifica las rutas con identificador y aplica límites de sesión, empresa y plataforma", async () => {
  const fixture = await createTestDatabase();
  const files = await mkdtemp(join(tmpdir(), "agd-access-"));
  const app = await createApp({
    ...testConfig(fixture.appUrl),
    FILES_DIR: files,
  });
  const admin = new Client({ connectionString: fixture.adminUrl });
  try {
    const routes = new Map<string, AccessPolicy>();
    const modules = app.get(ModulesContainer);
    for (const module of modules.values()) {
      for (const controller of module.controllers.values()) {
        const type = controller.metatype;
        const prefix = Reflect.getMetadata(PATH_METADATA, type) as string;
        for (const name of Object.getOwnPropertyNames(type.prototype)) {
          const handler = type.prototype[name];
          if (typeof handler !== "function") continue;
          const path = Reflect.getMetadata(PATH_METADATA, handler) as
            string | undefined;
          if (!path || !path.match(/:(id|code)(?:\/|$)/)) continue;
          const method = Reflect.getMetadata(
            METHOD_METADATA,
            handler,
          ) as RequestMethod;
          const policy = Reflect.getMetadata(ACCESS, handler) as AccessPolicy;
          const url = [
            "/v1",
            prefix.replace(/^\/|\/$/g, ""),
            path.replace(/^\/|\/$/g, ""),
          ]
            .filter(Boolean)
            .join("/");
          routes.set(RequestMethod[method] + " " + url, policy);
        }
      }
    }
    expect([...routes.keys()].sort()).toEqual(Object.keys(classified).sort());

    await seedBranches(fixture.adminUrl);
    await admin.connect();
    const password = await createPasswordHash(strongPassword);
    for (const [index, branch] of branches.entries()) {
      await admin.query(
        `
        with actor as (insert into core.users(login,full_name,password_hash,status)
          values($1,$1,$2,'activo') returning id)
        insert into core.memberships(user_id,organization_id,role_id)
        select actor.id,$3,r.id from actor cross join core.roles r where r.code in ('org_admin','revisor_documental')
      `,
        ["aislamiento." + index, password, branch.org],
      );
    }
    const org = branches[0].org;
    const recinto = branches[0].recintos[0];
    await admin.query(
      "insert into agd.agd_sites(organization_id,recinto_id,capacity_units,capacity_uom) select organization_id,id,case when id=$1 then 125.5 else 600 end,'PAL' from core.recintos",
      [recinto],
    );
    const controller = app.get(DashboardsController);
    for (const [code, , permission, kind] of panels) {
      const result = await controller.read(
        {
          orgId: org,
          userId: randomUUID(),
          recintoId: recinto,
          orgKind: kind ?? "agd",
          permissions: new Set([
            permission,
            "agd.contract.approve",
            "agd.custody.read",
            "customs.case.read",
            "lms.course.publish",
          ]),
        } as SessionContext,
        { code },
      );
      expect(result.metrics.length, code).toBeGreaterThan(0);
      if (code === "operaciones") {
        const days = result.metrics.filter((m) =>
          m.label.startsWith("Capacidad libre"),
        );
        expect(days).toHaveLength(7);
        for (const day of days) {
          expect(day.rows).toHaveLength(1);
          expect(day.value).toBe("125.5");
          expect(day.rows[0]!.amount).toBe(day.value);
        }
      }
    }
    const ids = {
      document: randomUUID(),
      version: randomUUID(),
      incident: randomUUID(),
      authorization: randomUUID(),
      grant: randomUUID(),
      invitation: randomUUID(),
      notice: randomUUID(),
    };
    await admin.query(
      `
      insert into docs.documents(id,organization_id,code,type_code,title,issuer_name)
      values($1,$2,'DOC-AISLAMIENTO','AGD-LEV-MKT-001','Expediente confidencial','Pruebas')
    `,
      [ids.document, org],
    );
    await admin.query(
      `
      insert into docs.document_versions(id,organization_id,document_id,version_no,sha256,mime_type,size_bytes,
        storage_ref,original_name,status,uploaded_by)
      select $1,$2,$3,1,repeat('a',64),'application/pdf',32,'fixture','fixture.pdf','en_revision',id
      from core.users where login='aislamiento.0'
    `,
      [ids.version, org, ids.document],
    );
    await admin.query(
      `
      insert into core.org_authorizations(id,organization_id,recinto_id,kind,number,issued_by,valid_from,document_id,document_version_id)
      values($1,$2,$3,'Operación','AUT-AISLAMIENTO','Pruebas','2026-01-01',$4,$5)
    `,
      [ids.authorization, org, recinto, ids.document, ids.version],
    );
    await admin.query(
      `
      insert into ops.incident_reports(id,organization_id,code,kind,severity,summary)
      values($1,$2,'INC-AISLAMIENTO','seguridad','alta','Pruebas')
    `,
      [ids.incident, org],
    );
    await admin.query(
      `
      insert into core.access_grants(id,organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,valid_until,revoked_at)
      values($1,$2,$3,'document',$4,'read','Pruebas','soporte',now()+interval '1 day',now())
    `,
      [ids.grant, org, branches[1].org, ids.document],
    );
    await admin.query(
      `
      insert into core.invitations(id,organization_id,login,role_id,code_hash,expires_at)
      select $1,$2,'invitacion.privada',id,decode(repeat('ab',32),'hex'),now()+interval '1 day' from core.roles where code='comprador'
    `,
      [ids.invitation, org],
    );
    await admin.query(
      `
      insert into ops.notifications(id,organization_id,user_id,severity,title,body)
      select $1,$2,id,'info','Aviso privado','Pruebas' from core.users where login='aislamiento.0'
    `,
      [ids.notice, org],
    );
    async function authenticate(index: number) {
      const login = "aislamiento." + index;
      const actor = sessionFrom(
        await post(app, "login", { login, password: strongPassword }),
      );
      const setup = await post(
        app,
        "mfa/setup",
        { password: strongPassword },
        actor,
      );
      const code = new TOTP({
        issuer: "AGD",
        label: login,
        secret: setup.json().secret,
      }).generate();
      return sessionFrom(await post(app, "mfa/confirm", { code }, actor));
    }
    const owner = await authenticate(0);
    const outsider = await authenticate(1);
    for (const [key, scope] of Object.entries(classified)) {
      if (scope !== "platform") continue;
      expect(routes.get(key)?.type).toBe("platform");
      const [method, path] = key.split(" ") as ["POST" | "PATCH", string];
      const result = await app.inject({
        method,
        url: path
          .replace(":id", randomUUID())
          .replace(":code", "AGD-SEN-DOC-INF-001"),
        headers: { ...outsider, origin },
      });
      expect(result.statusCode, key).toBe(403);
    }
    expect(
      (await app.inject({ url: "/v1/recintos/" + recinto, headers: owner }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: "/v1/dashboards/ti", headers: owner }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ url: "/v1/dashboards/formacion", headers: owner }))
        .statusCode,
    ).toBe(200);
    const ownSessions = (
      await app.inject({ url: "/v1/auth/sessions", headers: owner })
    ).json();
    expect(ownSessions).toHaveLength(1);
    const ownerMembership = (
      await app.inject({
        url: "/v1/organizations/current/members",
        headers: owner,
      })
    )
      .json()
      .find((member: { roleCode: string }) => member.roleCode === "org_admin");
    const reason = { reason: "Validación de aislamiento" };
    const multipart = [
      "--fixture-a",
      'Content-Disposition: form-data; name="metadata"',
      "",
      '{"typeCode":"AGD-LEV-MKT-001","title":"Prueba","issuerName":"Pruebas"}',
      "--fixture-a",
      'Content-Disposition: form-data; name="file"; filename="evidencia.pdf"',
      "Content-Type: application/pdf",
      "",
      "%PDF-1.7",
      "Fixture",
      "%%EOF",
      "--fixture-a--",
      "",
    ].join("\r\n");
    const cases = {
      "DELETE /v1/auth/sessions/:id": { id: ownSessions[0].id },
      "DELETE /v1/organizations/current/invitations/:id": {
        id: ids.invitation,
      },
      "GET /v1/document-versions/:id/content": { id: ids.version },
      "GET /v1/documents/:id": { id: ids.document },
      "GET /v1/recintos/:id": { id: recinto },
      "PATCH /v1/incidents/:id": {
        id: ids.incident,
        payload: { status: "contenido" },
      },
      "PATCH /v1/recintos/:id": {
        id: recinto,
        payload: { name: "Cambio de prueba" },
      },
      "POST /v1/access-grants/:id/revoke": { id: ids.grant },
      "POST /v1/document-versions/:id/review": {
        id: ids.version,
        payload: { result: "aprobado" },
      },
      "POST /v1/document-versions/:id/revoke": {
        id: ids.version,
        payload: reason,
      },
      "POST /v1/documents/:id/links": {
        id: ids.document,
        payload: {
          entityType: "organization",
          entityId: branches[1].org,
          purpose: "Prueba",
        },
      },
      "POST /v1/documents/:id/versions": {
        id: ids.document,
        payload: multipart,
      },
      "POST /v1/memberships/:id/revoke": {
        id: ownerMembership.id,
        payload: reason,
      },
      "POST /v1/notifications/:id/read": { id: ids.notice },
      "POST /v1/org-authorizations/:id/submit": { id: ids.authorization },
    } satisfies Record<ScopedRoute, { id: string; payload?: object | string }>;
    for (const [route, testCase] of Object.entries(cases)) {
      const [method, path] = route.split(" ") as [
        "GET" | "POST" | "PATCH" | "DELETE",
        string,
      ];
      const payload = "payload" in testCase ? testCase.payload : undefined;
      const response = await app.inject({
        method,
        url: path.replace(":id", testCase.id),
        headers: {
          ...outsider,
          origin,
          "if-match": '"1"',
          ...(typeof payload === "string"
            ? {
                "content-type": "multipart/form-data; boundary=fixture-a",
                "idempotency-key": "fixture-a",
              }
            : {}),
        },
        payload,
      });
      expect(response.statusCode, `${route} ${response.body}`).toBe(404);
      expect(response.json().code).toBe("NOT_FOUND");
    }
    const ownRecintos = (
      await app.inject({ url: "/v1/recintos", headers: outsider })
    ).json();
    expect(ownRecintos.map((row: { id: string }) => row.id)).toEqual([
      ...branches[1].recintos,
    ]);
    for (const path of [
      "/v1/documents",
      "/v1/incidents",
      "/v1/notifications",
      "/v1/org-authorizations",
    ]) {
      const response = await app.inject({ url: path, headers: outsider });
      expect(response.statusCode, path).toBe(200);
      expect(response.json().items, path).toEqual([]);
    }
  } finally {
    await admin.end();
    await app.close();
    await fixture.close();
    await rm(files, { recursive: true, force: true });
  }
});
