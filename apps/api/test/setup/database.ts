import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { inject } from "vitest";
import type { ApiConfig } from "../../src/platform/config.js";

declare module "vitest" {
  export interface ProvidedContext {
    dbFixture: { adminUrl: string; template: string; password: string };
    workflowDemo:
      | {
          adminUrl: string;
          ownerUrl: string;
          appUrl: string;
          workerUrl: string;
          files: string;
        }
      | undefined;
  }
}

export async function createTestDatabase() {
  const { adminUrl, template, password } = inject("dbFixture");
  const name = "agd_test_" + randomBytes(8).toString("hex");
  const maintenance = new Client({ connectionString: adminUrl });
  await maintenance.connect();
  try {
    await maintenance.query(
      "create database " + name + " template " + template + " owner agd_owner",
    );
  } finally {
    await maintenance.end();
  }
  const admin = new URL(adminUrl);
  admin.pathname = "/" + name;
  const asUser = (user: string) => {
    const url = new URL(admin);
    url.username = user;
    url.password = password;
    return url.href;
  };
  return {
    adminUrl: admin.href,
    ownerUrl: asUser("agd_owner"),
    appUrl: asUser("agd_api"),
    workerUrl: asUser("agd_worker"),
    async close() {
      const client = new Client({ connectionString: adminUrl });
      await client.connect();
      try {
        await client.query("drop database " + name);
      } finally {
        await client.end();
      }
    },
  };
}

export function testConfig(databaseUrl: string): ApiConfig {
  return {
    DATABASE_URL: databaseUrl,
    WEB_ORIGIN: "http://localhost:3000",
    PORT: 4000,
    COOKIE_SECURE: false,
    TRUST_PROXY_HOPS: 0,
    MFA_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    FILES_DIR: ".",
    CLAMAV_HOST: "127.0.0.1",
    CLAMAV_PORT: 1,
    LOG_LEVEL: "silent",
  };
}

export const branches = [
  {
    org: "00000000-0000-4000-8000-000000000101",
    recintos: [
      "00000000-0000-4000-8000-000000000111",
      "00000000-0000-4000-8000-000000000112",
    ],
  },
  {
    org: "00000000-0000-4000-8000-000000000102",
    recintos: [
      "00000000-0000-4000-8000-000000000121",
      "00000000-0000-4000-8000-000000000122",
    ],
  },
] as const;

export async function seedBranches(connectionString: string) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    for (const [i, branch] of branches.entries()) {
      await client.query(
        `insert into core.organizations(id, legal_name, trade_name, tax_id,kind)
        values($1, $2, $2, $3, 'agd')`,
        [branch.org, "AGD " + i, "J-0000000" + (i + 1) + "-0"],
      );
      for (const recinto of branch.recintos) {
        await client.query(
          `insert into core.recintos(id,organization_id,code,name,address,kind)
          values($1,$2,$3,$3,'Prueba','almacen')`,
          [recinto, branch.org, recinto],
        );
      }
    }
  } finally {
    await client.end();
  }
}
