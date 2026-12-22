import { CommandQueries } from "../../src/platform/db/command-queries.js";
import { Database } from "../../src/platform/db/database.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
import { AuditWriter } from "../../src/platform/audit/audit-writer.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TOTP } from "otpauth";
import { SequenceService } from "../../src/modules/identity/index.js";
import { FileStore } from "../../src/platform/files/file-store.js";
import { Outbox } from "../../src/platform/events/outbox.js";
import {
  assertCompetency,
  CertificateConsumer,
  Certificates,
  EnrollmentConsumer,
} from "../../src/modules/lms/index.js";
import { Client } from "pg";
import { it, expect } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import {
  createTestDatabase,
  testConfig,
  branches,
  seedBranches,
} from "../setup/database.js";
import {
  post,
  origin,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";
it("aísla borradores, exige revisión independiente y mantiene la versión del único alumno admitido", async () => {
  const db = await createTestDatabase();
  const admin = new Client({ connectionString: db.adminUrl });
  const worker = new Database(db.workerUrl);
  const root = await mkdtemp(join(tmpdir(), "agd-cert-"));
  const app = await createApp({ ...testConfig(db.appUrl), FILES_DIR: root });
  try {
    await seedBranches(db.adminUrl);
    await admin.connect();
    await admin.query(
      "update core.organizations set kind='academia',status='verificada'",
    );
    const hash = await createPasswordHash(strongPassword);
    async function actor(
      login: string,
      role: string,
      org: string = branches[0].org,
    ) {
      const id: string = (
        await admin.query(
          "insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id",
          [login, hash],
        )
      ).rows[0].id;
      await admin.query(
        "insert into core.memberships(user_id,organization_id,role_id) select $1,$2,id from core.roles where code=$3",
        [id, org, role],
      );
      return {
        id,
        headers: sessionFrom(
          await post(app, "login", { login, password: strongPassword }),
        ),
      };
    }
    const author = await actor("autor.cursos", "academia"),
      review = await actor("editor.cursos", "academia"),
      foreign = await actor("otra.academia", "instructor", branches[1].org);
    const examiner = await actor("docente.lms", "instructor");
    const students = [
      await actor("alumno.uno", "alumno"),
      await actor("alumno.dos", "alumno"),
    ];
    type User = typeof author;
    const run = (u: User, path: string, payload: object = {}) =>
      app.inject({
        url: "/v1/lms/" + path,
        method: "POST",
        headers: { ...u.headers, origin },
        payload,
      });
    async function send(
      u: User,
      path: string,
      payload: object = {},
      status = 201,
    ) {
      const reply = await run(u, path, payload);
      expect(reply.statusCode, path + reply.body).toBe(status);
      return reply.json();
    }
    async function get(path: string, u?: User) {
      const r = await app.inject({
        url: "/v1/lms/" + path,
        headers: u?.headers ?? {},
      });
      expect(r.statusCode, r.body).toBe(200);
      return r.json();
    }
    await send(author, "catalog/import");
    const data = await get("studio", author);
    expect(data.versions).toHaveLength(24);
    expect(data.routes).toHaveLength(9);
    expect((await get("studio", foreign)).versions).toEqual([]);
    const c = {
      title: "Patio",
      code: "PT",
      slug: "patio",
      category: "Terminal",
      modality: "mixta",
    };
    await send(students[0]!, "courses", c, 403);
    const v = await send(author, "courses", c);
    const path = "course-versions/" + v.id + "/";
    await send(author, path + "submit", {}, 422);
    const content = {
      objectives: "Operación",
      requirements: "",
      instructor: "Equipo de formación",
      hours: 2,
      passScore: 75,
      validityMonths: 12,
      competencies: ["PATIO-01"],
      lessons: [
        {
          title: "Patio",
          kind: "texto",
          minutes: 30,
          body: "Contenido privado",
          rights: "",
        },
      ],
      theory: "Describa el flujo",
      practice: "Simulación",
      rubric: "Secuencia correcta",
    };
    await send(foreign, path + "content", content, 404);
    await send(author, path + "content", content);
    const question = {
      kind: "unica",
      prompt: "¿Dónde se recibe?",
      topic: "Patio",
      level: 1,
      options: ["A", "B"],
      key: [1],
    };
    const initial = await send(author, path + "questions", question);
    await send(author, path + "questions", {
      ...question,
      previousId: initial.id,
      key: [0],
    });
    const bank = await get(path + "questions", review);
    expect(bank).toHaveLength(1);
    expect(bank[0].version).toBe(2);
    expect(bank[0]).not.toHaveProperty("key");
    await send(author, path + "submit");
    await send(author, path + "publish", {}, 403);
    expect(await get("courses")).toEqual([]);
    await send(review, path + "publish");
    await send(author, path + "content", content, 422);
    const [pub] = await get("courses");
    expect(pub.program[0].body).toBeUndefined();
    expect(pub.theory).toBeUndefined();
    const g = await send(review, "cohorts", {
      versionId: v.id,
      code: "PT01",
      start: "2026-01-01",
      end: "2099-12-31",
      capacity: 1,
    });
    const replies = await Promise.all(
      students.map((u) =>
        run(review, "enrollments", {
          cohortId: g.id,
          userId: u.id,
          agreement: "Convenio 01",
        }),
      ),
    );
    expect(
      replies.map((r) => r.statusCode).sort(),
      replies.map((r) => r.body).join(),
    ).toEqual([201, 409]);
    const index = replies.findIndex((r) => r.statusCode === 201);
    const learner = students[index]!;
    const [manual] = await get("learning", learner);
    const save = (
      u: User,
      course: typeof manual,
      lessonId: string,
      seconds: number,
      completed = false,
    ) =>
      app.inject({
        method: "PUT",
        url: "/v1/lms/enrollments/" + course.enrollmentId + "/progress",
        headers: { ...u.headers, origin },
        payload: { lessonId, seconds, completed },
      });
    const lesson = manual.lessons[0].id;
    expect(
      (await save(students[1 - index]!, manual, lesson, 8)).statusCode,
    ).toBe(404);
    const enrollmentId = manual.enrollmentId;
    const examsPath = "enrollments/" + enrollmentId + "/assessments";
    expect(await get(examsPath, learner)).toEqual([]);
    const started = await save(learner, manual, lesson, 26);
    expect(started.statusCode, started.body).toBe(200);
    expect(started.json()).toMatchObject({
      seconds: 26,
      completed: false,
      ready: false,
    });
    const again = {
      ...learner,
      headers: sessionFrom(
        await post(app, "login", {
          login: index === 0 ? "alumno.uno" : "alumno.dos",
          password: strongPassword,
        }),
      ),
    };
    expect((await get("learning", again))[0]).toMatchObject({
      resume: lesson,
      lessons: [{ seconds: 26 }],
    });
    expect((await save(again, manual, lesson, 30, true)).json()).toMatchObject({
      completed: true,
      ready: true,
    });
    expect((await save(learner, manual, lesson, 5)).json()).toMatchObject({
      seconds: 30,
      completed: true,
      ready: true,
    });
    expect((await get("academy", review)).tracking[0]).toMatchObject({
      completed: 1,
      seconds: 30,
      ready: true,
    });
    expect((await get("studio", foreign)).tracking).toEqual([]);
    const [theory, practice] = await get(examsPath, learner);
    const begin = (assessment: string) =>
      "assessments/" + assessment + "/attempts";
    const submitAttempt = (attempt: string) =>
      "attempts/" + attempt + "/submit";
    const gradeAttempt = (attempt: string) => "attempts/" + attempt + "/grade";
    await send(students[1 - index]!, begin(theory.id), { enrollmentId }, 404);
    await send(learner, begin(practice.id), { enrollmentId }, 422);
    const firstTry = await send(learner, begin(theory.id), { enrollmentId });
    await send(learner, begin(theory.id), { enrollmentId }, 409);
    const active = (await get(examsPath, learner))[0].attempts[0];
    expect(active.questions[0]).not.toHaveProperty("key");
    await send(
      learner,
      submitAttempt(firstTry.id),
      { enrollmentId, answers: [] },
      422,
    );
    await admin.query(
      "update lms.attempts set deadline=now()-interval '1 minute' where id=$1",
      [firstTry.id],
    );
    await send(
      learner,
      submitAttempt(firstTry.id),
      { enrollmentId, answers: [] },
      409,
    );
    const retry = await send(learner, begin(theory.id), { enrollmentId });
    await send(learner, submitAttempt(retry.id), {
      enrollmentId,
      answers: [[0]],
    });
    expect((await get(examsPath, learner))[0].attempts[1]).toMatchObject({
      score: 100,
      passed: true,
    });
    await send(learner, begin(theory.id), { enrollmentId }, 409);
    const doc = (
      await admin.query(
        "insert into docs.documents(organization_id,code,type_code,title,issuer_name) values($1,'PRAC01','AGD-LMS-DOC-INF-013','Evidencia','Docente') returning id",
        [branches[0].org],
      )
    ).rows[0].id;
    const proof = (
      await admin.query(
        "insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,size_bytes,storage_ref,original_name,status,uploaded_by) values($1,$2,1,repeat('a',64),'application/pdf',42,'fixture','prueba.pdf','aprobado',$3) returning id",
        [branches[0].org, doc, examiner.id],
      )
    ).rows[0].id;
    await admin.query(
      "update docs.documents set current_version_id=$1 where id=$2",
      [proof, doc],
    );
    for (let i = 0; i < 2; i++) {
      const attempt = await send(learner, begin(practice.id), { enrollmentId });
      await send(learner, submitAttempt(attempt.id), {
        enrollmentId,
        answers: ["Realicé la práctica"],
      });
      expect((await get("grading", examiner)).pending[0].id).toBe(attempt.id);
      const marks = { marks: [55], feedback: "Revisar el procedimiento" };
      await send(examiner, gradeAttempt(attempt.id), marks, 422);
      await send(
        foreign,
        gradeAttempt(attempt.id),
        { ...marks, evidenceVersionId: proof },
        404,
      );
      await send(examiner, gradeAttempt(attempt.id), {
        ...marks,
        evidenceVersionId: proof,
      });
    }
    expect((await get("learning", learner))[0].status).toBe("no_aprobada");
    await send(learner, begin(practice.id), { enrollmentId }, 409);
    const seller = await actor("ventas.academia", "vendedor");
    const buyerOrg = (
      await admin.query(
        "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Cliente LMS','Cliente LMS','J-19432212-9','cliente','verificada') returning id",
      )
    ).rows[0].id;
    const buyer = await actor("compras.cursos", "comprador", buyerOrg);
    async function market(
      u: User,
      path: string,
      payload: object,
      headers: Record<string, string> = {},
      status = 201,
    ) {
      const r = await app.inject({
        method: "POST",
        url: "/v1/market/" + path,
        payload,
        headers: { ...u.headers, origin, ...headers },
      });
      expect(r.statusCode, path + r.body).toBe(status);
      return r.json();
    }
    await market(seller, "seller-profile", {
      slug: "academia-demo",
      headline: "Academia demo",
      description: "Cursos comerciales de prueba",
      coverage: ["Caracas"],
    });
    const categoryId = (
      await admin.query(
        "select id from market.categories where slug='formacion'",
      )
    ).rows[0].id;
    const listing = await market(seller, "listings", {
      title: "Patio comercial",
      slug: "patio-comercial",
      description: "Curso de patio con tarifa única.",
      kind: "curso",
      categoryId,
      mode: "tarifa",
      uomCode: "UND",
      tariff: {
        currency: "USD",
        amount: "12.00",
        chargeBasis: "unidad",
        validFrom: "2020-01-01",
      },
    });
    await admin.query(
      "update market.listings set status='publicada',is_public=true where id=$1",
      [listing.id],
    );
    for (const table of ["listing_categories", "price_lists", "offers"])
      await admin.query(
        "update market." + table + " set is_public=true where listing_id=$1",
        [listing.id],
      );
    await admin.query(
      "update market.catalog_items set is_public=true where id=(select catalog_item_id from market.listings where id=$1)",
      [listing.id],
    );
    await admin.query(
      "update market.catalog_variants set is_public=true where catalog_item_id=(select catalog_item_id from market.listings where id=$1)",
      [listing.id],
    );
    const offerId = (
      await admin.query("select id from market.offers where listing_id=$1", [
        listing.id,
      ])
    ).rows[0].id;
    const group = await send(review, "cohorts", {
      versionId: v.id,
      code: "WEB1",
      listingId: listing.id,
      start: "2026-01-01",
      end: "2099-12-31",
      capacity: 1,
    });
    const cart = await market(buyer, "cart/items", {
      source: "offer",
      listingSlug: "patio-comercial",
      offerId,
      quantity: "1",
    });
    await market(
      buyer,
      "orders/confirm",
      { cartId: cart.id, rowVersion: cart.rowVersion },
      { "idempotency-key": "formacion-uno" },
    );
    await send(
      review,
      "enrollments",
      { cohortId: group.id, userId: learner.id, agreement: "Convenio 02" },
      409,
    );
    const registry = new EventRegistry();
    new EnrollmentConsumer(
      worker,
      registry,
      new AuditWriter(worker),
    ).onModuleInit();
    const audit = new AuditWriter(worker),
      events = new Outbox(worker),
      files = new FileStore(root);
    const issuer = new CertificateConsumer(
      worker,
      registry,
      files,
      new SequenceService(worker),
      audit,
      new Certificates(worker, audit, events, files),
      events,
      origin,
    );
    issuer.onModuleInit();
    const jobs = new EventDispatcher(worker, registry);
    await jobs.drain();
    const [pending] = await get("learning", buyer);
    expect(pending).toMatchObject({
      status: "solicitada",
      lessons: [],
      ready: false,
    });
    expect((await save(buyer, pending, lesson, 3)).statusCode).toBe(404);
    await send(review, "enrollments/" + pending.enrollmentId + "/activate");
    const [purchased] = await get("learning", buyer);
    expect(purchased.lessons[0].body).toBe(content.lessons[0]!.body);
    const mark = await save(buyer, purchased, lesson, 17, true);
    expect(mark.statusCode, mark.body).toBe(200);
    expect(mark.json().ready).toBe(true);
    const commercial = { enrollmentId: purchased.enrollmentId };
    const auto = await send(buyer, begin(theory.id), commercial);
    await send(buyer, submitAttempt(auto.id), {
      ...commercial,
      answers: [[0]],
    });
    const practical = await send(buyer, begin(practice.id), commercial);
    await send(buyer, submitAttempt(practical.id), {
      ...commercial,
      answers: ["Ejecución supervisada"],
    });
    const score = {
      marks: [88],
      feedback: "Aprobada",
      evidenceVersionId: proof,
    };
    await send(examiner, gradeAttempt(practical.id), score);
    await send(examiner, gradeAttempt(practical.id), score, 409);
    expect((await get("learning", buyer))[0].status).toBe("completada");
    expect(
      (
        await admin.query(
          "select id from ops.outbox_events where name='lms.enrollment.completed' and aggregate_id=$1",
          [commercial.enrollmentId],
        )
      ).rowCount,
    ).toBe(1);
    await jobs.drain();
    const [cert] = await get("certificates", buyer);
    expect(cert).toMatchObject({
      enrollmentId: commercial.enrollmentId,
      status: "vigente",
      competencies: ["PATIO-01"],
    });
    expect(await get("certificates", learner)).toEqual([]);
    const verification = "verify/" + cert.verificationCode;
    expect(await get(verification)).toEqual({
      holder: "c.",
      course: "Patio",
      issuedOn: cert.issuedOn,
      validUntil: cert.validUntil,
      status: "vigente",
    });
    const pdf = (user: User) =>
      app.inject({
        url: "/v1/lms/certificates/" + cert.id + "/pdf",
        headers: user.headers,
      });
    const download = await pdf(buyer);
    expect(download.statusCode).toBe(200);
    expect(download.rawPayload.subarray(0, 4).toString()).toBe("%PDF");
    expect(download.rawPayload.toString("latin1")).toContain("/Image");
    expect((await pdf(learner)).statusCode).toBe(404);
    expect(await get("academy/certificates", review)).toHaveLength(1);
    const supervisor = await actor("supervisor.lms", "org_admin", buyerOrg);
    const setup = await post(
      app,
      "mfa/setup",
      { password: strongPassword },
      supervisor.headers,
    );
    const otp = new TOTP({
      issuer: "AGD",
      label: "supervisor.lms",
      secret: setup.json().secret,
    }).generate();
    supervisor.headers = sessionFrom(
      await post(app, "mfa/confirm", { code: otp }, supervisor.headers),
    );
    const validation = {
      code: cert.verificationCode,
      competencyCode: "PATIO-01",
      userId: buyer.id,
    };
    await send(
      supervisor,
      "competencies/records",
      { ...validation, userId: supervisor.id },
      403,
    );
    await send(
      supervisor,
      "competencies/records",
      { ...validation, competencyCode: "OTRA" },
      422,
    );
    const matrix = "competencies/matrix";
    const position = await send(supervisor, matrix, {
      kind: "position",
      name: "Personal de patio",
      code: "PATIO",
      codes: ["PATIO-01", "PATIO-02"],
    });
    await send(supervisor, matrix, {
      kind: "assign",
      positionId: position.id,
      userId: buyer.id,
    });
    await send(supervisor, matrix, {
      kind: "rule",
      permission: "tos.yard.operate",
      code: "PATIO-01",
      from: "2099-01-01",
    });
    const view = () => get("competencies/records", supervisor);
    expect((await view()).rules[0].active).toBe(false);
    expect((await view()).gaps[0].status).toBe("pendiente");
    const operate = () =>
      worker.run({ mode: "tenant", orgId: buyerOrg, userId: buyer.id }, () =>
        assertCompetency(
          new CommandQueries(worker),
          buyer.id,
          "tos.yard.operate",
        ),
      );
    await operate();
    await admin.query(
      "update lms.task_requirements set enforced_from=current_date-1 where organization_id=$1",
      [buyerOrg],
    );
    await expect(operate()).rejects.toMatchObject({
      status: 422,
      code: "COMPETENCY_REQUIRED",
    });
    await send(supervisor, "competencies/records", validation);
    await operate();
    expect((await view()).gaps[0].status).toMatch(/vigente|vence pronto/);
    expect(
      (await get("competencies/records", supervisor)).items[0].status,
    ).toBe("vigente");
    await admin.query(
      "update lms.training_certificates set valid_until=current_date-1 where id=$1",
      [cert.id],
    );
    expect((await get(verification)).status).toBe("vencida");
    await worker.run({ mode: "worker" }, () => issuer.refresh());
    expect(
      (await get("competencies/records", supervisor)).items[0].status,
    ).toBe("vencida");
    const revokePath = "certificates/" + cert.id + "/revoke";
    await send(review, revokePath, { reason: "" }, 400);
    await send(review, revokePath, { reason: "Evidencia corregida" });
    expect((await get(verification)).status).toBe("revocada");
    expect(
      (await get("competencies/records", supervisor)).items[0].status,
    ).toBe("revocada");
    await expect(operate()).rejects.toMatchObject({
      status: 422,
      code: "COMPETENCY_REQUIRED",
    });
    expect((await pdf(buyer)).statusCode).toBe(422);
    await send(review, revokePath, { reason: "Evidencia corregida" }, 409);
    const sub = (
      await admin.query(
        "select seller_order_id id from lms.enrollments where id=$1",
        [pending.enrollmentId],
      )
    ).rows[0].id;
    await market(
      seller,
      "seller-orders/" + sub + "/cancel",
      { reason: "Cancelación acordada por ambas partes." },
      { "if-match": '"1"' },
      200,
    );
    expect(await get("learning", buyer)).toEqual([]);
    expect(
      (
        await admin.query("select enrolled from lms.cohorts where id=$1", [
          group.id,
        ])
      ).rows[0].enrolled,
    ).toBe(0);
    const first = (await get("studio", author)).versions[0];
    const copy = await send(author, "courses/" + first.courseId + "/versions");
    const second = (await get("studio", author)).versions[0];
    const otherLesson = (
      await admin.query(
        "select id from lms.lessons where course_version_id=$1",
        [copy.id],
      )
    ).rows[0].id;
    expect((await save(learner, manual, otherLesson, 10)).statusCode).toBe(404);
    expect(
      await get("course-versions/" + copy.id + "/questions", author),
    ).toHaveLength(1);
    expect(second.rubric).toBe(content.rubric);
    expect(second.lessons).toEqual(content.lessons);
    const p2 = "course-versions/" + copy.id + "/";
    await send(author, p2 + "content", {
      ...content,
      objectives: "Nueva versión",
    });
    await send(author, p2 + "submit");
    await send(review, p2 + "publish");
    expect((await get("courses"))[0].version).toBe(2);
    await send(review, p2 + "retire");
    expect(await get("courses")).toEqual([]);
    expect(await get("learning", students[1 - index])).toEqual([]);
    expect((await get("learning", students[index]))[0]).toMatchObject({
      version: 1,
      objectives: content.objectives,
      lessons: content.lessons,
    });
  } finally {
    await worker.onApplicationShutdown();
    await app.close();
    await admin.end();
    await db.close();
    await rm(root, { recursive: true, force: true });
  }
});
