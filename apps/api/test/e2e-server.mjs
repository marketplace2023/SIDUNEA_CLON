import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { NestFactory } from "@nestjs/core";
import { WorkerModule } from "../dist/worker.module.js";
import { createApp } from "../dist/create-app.js";
import { migrate } from "../dist/platform/db/migrate.js";
import { seed } from "../dist/platform/db/seed.js";
import { createPasswordHash } from "../dist/modules/identity/domain/password-policy.js";
import { seedDeposit } from "./fixtures/deposit-e2e.mjs";
import { seedRoleBoards } from "./fixtures/role-boards.mjs";

const files = await mkdtemp(join(tmpdir(), "agd-playwright-"));
let postgres;
let api;
let worker;
async function close() {
  await worker?.close();
  await api?.close();
  await postgres?.stop();
  await rm(files, { recursive: true, force: true });
}

try {
  const password = randomBytes(24).toString("hex");
  postgres = await new PostgreSqlContainer("postgres:18")
    .withDatabase("agd")
    .withUsername("postgres")
    .withPassword(password)
    .start();
  const admin = new Client({ connectionString: postgres.getConnectionUri() });
  const owner = new URL(postgres.getConnectionUri());
  owner.username = "agd_owner";
  await admin.connect();
  try {
    await admin.query(
      await readFile(
        new URL("../../../infra/postgres/01-roles.sql", import.meta.url),
        "utf8",
      ),
    );
    await admin.query(
      `alter role agd_owner password '${password}'; alter role agd_api password '${password}';alter role agd_worker password '${password}'`,
    );
    await admin.query("alter database agd owner to agd_owner");
    await migrate(owner.href);
    await seed(owner.href);
    const digest = await createPasswordHash("Recorrido de prueba AGD 24!");
    for (const project of ["desktop", "mobile"]) {
      for (const name of [
        "activador",
        "verificador",
        "equipo",
        "informes",
        "externo",
        "solicita-soporte",
      ]) {
        const login = `e2e.${name}.${project}`;
        const account = await admin.query(
          "insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id",
          [login, digest],
        );
        if (name === "activador" || name === "verificador") {
          await admin.query(
            `
            insert into core.memberships(user_id,organization_id,role_id)
            select $1,o.id,r.id from core.organizations o cross join core.roles r
            where o.kind='plataforma' and o.tax_id='J-00000000-0' and r.code='superadmin'
          `,
            [account.rows[0].id],
          );
        }
      }
      const organization = await admin.query(
        `insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
        values($1,$1,$2,'agd','verificada') returning id`,
        [
          "Prestador " + project,
          project === "mobile" ? "J-81721001-5" : "J-81721002-5",
        ],
      );
      const customer = await admin.query(
        `insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
        values($1,$1,$2,'cliente','verificada') returning id`,
        [
          "Comprador " + project,
          project === "mobile" ? "J-81721003-5" : "J-81721004-5",
        ],
      );
      for (const [name, role, org] of [
        ["prestador", "vendedor", organization.rows[0].id],
        ["comprador", "comprador", customer.rows[0].id],
        ["moderador", "moderador", null],
        ["agente-soporte", "soporte", null],
      ]) {
        await admin.query(
          `
          with actor as (
            insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id
          )
          insert into core.memberships(user_id,organization_id,role_id)
          select actor.id,coalesce($3::uuid,(select id from core.organizations where kind='plataforma')),r.id
          from actor cross join core.roles r where r.code=$4
        `,
          [`e2e.${name}.${project}`, digest, org, role],
        );
      }
      await seedRoleBoards(admin, digest, project);
      await seedDeposit(
        admin,
        digest,
        project,
        project === "desktop" ? "J-81721005-5" : "J-81721006-5",
      );
    }
  } finally {
    await admin.end();
  }

  const appUrl = new URL(owner);
  appUrl.username = "agd_api";
  api = await createApp({
    DATABASE_URL: appUrl.href,
    WEB_ORIGIN: "http://127.0.0.1:3300",
    PORT: 4400,
    COOKIE_SECURE: false,
    TRUST_PROXY_HOPS: 0,
    MFA_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    FILES_DIR: files,
    CLAMAV_HOST: process.env.CLAMAV_HOST ?? "127.0.0.1",
    CLAMAV_PORT: Number(process.env.CLAMAV_PORT ?? 3310),
    LOG_LEVEL: "silent",
  });
  const workerUrl = new URL(owner);
  workerUrl.username = "agd_worker";
  worker = await NestFactory.createApplicationContext(
    WorkerModule.configure({
      DATABASE_WORKER_URL: workerUrl.href,
      WEB_ORIGIN: "http://127.0.0.1:3300",
      FILES_DIR: files,
      CLAMAV_HOST: process.env.CLAMAV_HOST ?? "127.0.0.1",
      CLAMAV_PORT: Number(process.env.CLAMAV_PORT ?? 3310),
      LOG_LEVEL: "silent",
    }),
    { logger: false, abortOnError: false },
  );
  await api.listen(4400, "127.0.0.1");
  let closing = false;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (closing) return;
      closing = true;
      void close();
    });
  }
} catch (error) {
  await close();
  throw error;
}
