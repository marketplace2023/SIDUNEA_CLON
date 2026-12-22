import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import type { TestProject } from "vitest/node";
import { migrate } from "../../src/platform/db/migrate.js";
import { seed } from "../../src/platform/db/seed.js";

export default async function setup(project: TestProject) {
  const external = process.env.TEST_ADMIN_URL;
  const password = randomBytes(24).toString("hex");
  const container = external
    ? undefined
    : await new PostgreSqlContainer("postgres:18")
        .withDatabase("postgres")
        .withUsername("postgres")
        .withPassword(password)
        .start();
  const adminUrl = external ?? container?.getConnectionUri();
  if (!adminUrl)
    throw new Error("No se pudo iniciar PostgreSQL para las pruebas");

  const client = new Client({ connectionString: adminUrl });
  const template = "agd_test_tpl_" + randomBytes(8).toString("hex");
  try {
    await client.connect();
    const existing = await client.query(
      "select 1 from pg_roles where rolname = any($1)",
      [["agd_owner", "agd_app", "agd_api", "agd_worker", "agd_security"]],
    );
    if (existing.rowCount)
      throw new Error(
        "TEST_ADMIN_URL debe usar una instancia PostgreSQL desechable sin roles AGD.",
      );
    const roles = await readFile(
      new URL("../../../../infra/postgres/01-roles.sql", import.meta.url),
      "utf8",
    );
    await client.query(roles);
    await client.query(
      "alter role agd_owner password '" +
        password +
        "'; alter role agd_api password '" +
        password +
        "'; alter role agd_worker password '" +
        password +
        "'",
    );
    await client.query("create database " + template + " owner agd_owner");
    const owner = new URL(adminUrl);
    owner.username = "agd_owner";
    owner.password = password;
    owner.pathname = "/" + template;
    await migrate(owner.href);
    await seed(owner.href);
    project.provide("dbFixture", { adminUrl, template, password });
  } catch (error) {
    await container?.stop();
    throw error;
  } finally {
    await client.end();
  }

  return async () => {
    if (container) {
      await container.stop();
    } else {
      const cleanup = new Client({ connectionString: adminUrl });
      await cleanup.connect();
      try {
        await cleanup.query("drop database " + template);
        await cleanup.query(
          "drop role agd_owner, agd_app, agd_api, agd_worker, agd_security",
        );
      } finally {
        await cleanup.end();
      }
    }
  };
}
