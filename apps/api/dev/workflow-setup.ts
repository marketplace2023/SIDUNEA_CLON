/* eslint-disable turbo/no-undeclared-env-vars -- This standalone Vitest command reads local environment files outside Turbo. */
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../src/platform/db/migrate.js";
import { seed } from "../src/platform/db/seed.js";

export default async function setup(project: TestProject) {
  const owner = new URL(process.env.DATABASE_OWNER_URL ?? "");
  const password = process.env.POSTGRES_PASSWORD;
  if (
    !["127.0.0.1", "localhost"].includes(owner.hostname) ||
    owner.pathname !== "/agd" ||
    owner.username !== "agd_owner" ||
    !password
  ) {
    throw new Error("La demostración requiere PostgreSQL local del proyecto.");
  }

  const name = "agd_demo_" + randomBytes(6).toString("hex");
  const admin = new URL(owner);
  admin.username = "postgres";
  admin.password = password;
  admin.pathname = "/postgres";
  const connection = new Client({ connectionString: admin.href });
  await connection.connect();
  try {
    await connection.query(`create database ${name} owner agd_owner`);
  } finally {
    await connection.end();
  }

  owner.pathname = admin.pathname = "/" + name;
  const app = new URL(process.env.DATABASE_URL ?? "");
  const worker = new URL(process.env.DATABASE_WORKER_URL ?? "");
  for (const [url, user] of [
    [app, "agd_api"],
    [worker, "agd_worker"],
  ] as const) {
    if (
      url.host !== owner.host ||
      url.username !== user ||
      url.pathname !== "/agd"
    )
      throw new Error(
        "La conexión de servicio debe apuntar a PostgreSQL local del proyecto.",
      );
    url.pathname = owner.pathname;
  }
  const files = fileURLToPath(
    new URL(`../../../var/demos/${name}/`, import.meta.url),
  );
  await mkdir(files, { recursive: true });
  console.log("Base aislada de demostración " + name);
  await migrate(owner.href);
  await seed(owner.href);
  project.provide("workflowDemo", {
    adminUrl: admin.href,
    ownerUrl: owner.href,
    appUrl: app.href,
    workerUrl: worker.href,
    files,
  });
}
