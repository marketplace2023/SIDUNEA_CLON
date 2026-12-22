import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { Client } from "pg";
import { expect, it } from "vitest";
import { ClamAv } from "../../src/platform/files/clamav.js";
import { createTestDatabase, testConfig } from "../setup/database.js";
import { seedSession, seedWarehouse } from "./fixture.js";

const profile = process.env.AGD_LOAD_PROFILE ?? "smoke";
const plans = {
  smoke: {
    organizations: 2,
    usersPerOrg: 2,
    movesPerUser: 2,
    uploadsPerUser: 1,
  },
  design: {
    organizations: 50,
    usersPerOrg: 4,
    movesPerUser: 25,
    uploadsPerUser: 10,
  },
  operation: {
    organizations: 50,
    usersPerOrg: 4,
    movesPerUser: 25,
    uploadsPerUser: 0,
  },
} as const;
const goals = {
  stock: 500,
  documents: 500,
  putaway: 1000,
  upload: 1000,
} as const;
type Operation = keyof typeof goals;
type Sample = { elapsed: number; error?: string };
const documentBytes = 2_000_000;

const processes = Number(process.env.AGD_LOAD_API_PROCESSES ?? 1);

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  if (!address || typeof address === "string")
    throw new Error("No se obtuvo un puerto local");
  return address.port;
}

function pdf(number: number) {
  const start = "%PDF-1.7\n% Documento sintético " + number + "\n";
  const end = "\n%%EOF\n";
  return new Blob(
    [
      start,
      new Uint8Array(documentBytes - Buffer.byteLength(start + end)).fill(32),
      end,
    ],
    {
      type: "application/pdf",
    },
  );
}

function summarize(samples: Sample[], thresholdMs: number) {
  const latencies = samples
    .map((sample) => sample.elapsed)
    .sort((a, b) => a - b);
  const percentile = (q: number) =>
    Math.round(latencies[Math.ceil(q * latencies.length) - 1]! * 10) / 10;
  const errors: Record<string, number> = {};
  for (const sample of samples) {
    if (sample.error) errors[sample.error] = (errors[sample.error] ?? 0) + 1;
  }
  const failures = Object.values(errors).reduce(
    (total, count) => total + count,
    0,
  );
  return {
    requests: samples.length,
    failures,
    errors,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    thresholdMs,
    meetsLatency:
      latencies[Math.ceil(0.95 * latencies.length) - 1]! < thresholdMs,
  };
}

// eslint-disable-next-line turbo/no-undeclared-env-vars -- Vitest sets MODE from its CLI flag.
it.runIf(import.meta.env.MODE === "load")(
  "E8 carga mixta de inventario y documentos sobre HTTP",
  async () => {
    if (
      profile !== "smoke" &&
      profile !== "design" &&
      profile !== "operation"
    ) {
      throw new Error("AGD_LOAD_PROFILE debe ser smoke, design u operation");
    }
    const plan = plans[profile];
    const clamavPort = Number(process.env.AGD_LOAD_CLAMAV_PORT ?? 3310);
    if (!(await new ClamAv("127.0.0.1", clamavPort).ping())) {
      throw new Error("ClamAV no responde en el puerto local configurado");
    }

    const db = await createTestDatabase();
    const files = await mkdtemp(join(tmpdir(), "agd-load-"));
    const admin = new Client({ connectionString: db.adminUrl });
    let api: ChildProcess | undefined;
    try {
      await admin.connect();
      const actors = [];
      for (let org = 0; org < plan.organizations; org++) {
        const depot = await seedWarehouse(
          admin,
          org,
          plan.usersPerOrg * plan.movesPerUser,
        );
        for (let i = 0; i < plan.usersPerOrg; i++) {
          const index = actors.length;
          actors.push({
            index,
            headers: await seedSession(admin, depot.org, depot.site, index),
            location: depot.location,
            units: depot.units.slice(
              i * plan.movesPerUser,
              (i + 1) * plan.movesPerUser,
            ),
          });
        }
      }

      const port = await freePort();
      const base = "http://127.0.0.1:" + port;
      const settings = {
        ...testConfig(db.appUrl),
        PORT: port,
        FILES_DIR: join(files, "primary"),
        FILES_BACKUP_DIR: join(files, "mirror"),
        CLAMAV_PORT: clamavPort,
        API_PROCESSES: processes,
        DATABASE_POOL_MAX: 40,
      };
      api = spawn(process.execPath, ["dist/main.js"], {
        env: {
          ...process.env,
          ...Object.fromEntries(
            Object.entries(settings).map(([key, entry]) => [
              key,
              String(entry),
            ]),
          ),
        },
        stdio: ["ignore", "ignore", "inherit"],
      });
      await expect
        .poll(
          () =>
            fetch(base + "/v1/health").then(
              (response) => response.status < 500,
              () => false,
            ),
          { timeout: 60_000, interval: 250 },
        )
        .toBe(true);
      const samples: Record<Operation, Sample[]> = {
        stock: [],
        documents: [],
        putaway: [],
        upload: [],
      };
      async function request(
        operation: Operation,
        path: string,
        headers: Record<string, string>,
        expected: number,
        body?: BodyInit,
        record = true,
      ) {
        const start = performance.now();
        let error: string | undefined;
        try {
          const response = await fetch(base + "/v1/" + path, {
            headers,
            body,
            method: body ? "POST" : "GET",
            signal: AbortSignal.timeout(20_000),
          });
          const data = await response.json();
          if (response.status !== expected)
            error = response.status + " " + (data.code ?? "");
        } catch (cause) {
          error = cause instanceof Error ? cause.name : "request failed";
        }
        if (record)
          samples[operation].push({
            elapsed: performance.now() - start,
            error,
          });
        return error;
      }

      for (const actor of actors.slice(0, plan.usersPerOrg)) {
        expect(
          await request(
            "stock",
            "wms/handling-units?limit=25",
            actor.headers,
            200,
            undefined,
            false,
          ),
        ).toBeUndefined();
        expect(
          await request(
            "documents",
            "documents?limit=25",
            actor.headers,
            200,
            undefined,
            false,
          ),
        ).toBeUndefined();
      }
      const started = performance.now();
      await Promise.all(
        actors.map(async (actor) => {
          for (let i = 0; i < actor.units.length; i++) {
            await request(
              "stock",
              "wms/handling-units?limit=25",
              actor.headers,
              200,
            );
            await request(
              "putaway",
              "wms/handling-units/" + actor.units[i] + "/putaway",
              {
                ...actor.headers,
                "content-type": "application/json",
                "if-match": '"1"',
              },
              200,
              JSON.stringify({ locationId: actor.location }),
            );
            // Distribute the document uploads among inventory movements.
            const position = i + (actor.index % plan.movesPerUser);
            const reads = plan.uploadsPerUser || 10;
            if (
              Math.floor(((position + 1) * reads) / plan.movesPerUser) ===
              Math.floor((position * reads) / plan.movesPerUser)
            )
              continue;
            const serial = actor.index * plan.movesPerUser + i;
            await request(
              "documents",
              "documents?limit=25",
              actor.headers,
              200,
            );
            if (!plan.uploadsPerUser) continue;
            const body = new FormData();
            body.set(
              "metadata",
              JSON.stringify({
                typeCode: "AGD-LEV-MKT-001",
                title: "Evidencia " + serial,
                issuerName: "Ensayo E8",
              }),
            );
            body.set("file", pdf(serial), "evidencia.pdf");
            await request(
              "upload",
              "documents",
              { ...actor.headers, "idempotency-key": randomUUID() },
              201,
              body,
            );
          }
        }),
      );
      const seconds = (performance.now() - started) / 1000;
      const {
        rows: [persisted],
      } = await admin.query(
        `
      select (select count(*)::int from wms.stock_moves where kind='ubicacion') movements,
        (select count(*)::int from docs.document_versions where status='en_revision' and size_bytes=$1) documents
    `,
        [documentBytes],
      );
      const operations = {
        stock: summarize(samples.stock, goals.stock),
        documents: summarize(samples.documents, goals.documents),
        putaway: summarize(samples.putaway, goals.putaway),
        ...(samples.upload.length && {
          upload: summarize(samples.upload, goals.upload),
        }),
      };
      const report = {
        at: new Date().toISOString(),
        profile,
        organizations: plan.organizations,
        sessions: actors.length,
        processes,
        documentBytes,
        seconds,
        persisted,
        operations,
      };
      const json = JSON.stringify(report, null, 2);
      console.log(json);
      if (process.env.AGD_LOAD_REPORT)
        await writeFile(process.env.AGD_LOAD_REPORT, json + "\n", {
          flag: "wx",
        });
      expect(
        Object.values(operations).filter((result) => result.failures),
      ).toEqual([]);
      expect(persisted).toEqual({
        movements: actors.length * plan.movesPerUser,
        documents: actors.length * plan.uploadsPerUser,
      });
      if (profile !== "smoke") {
        expect(
          Object.entries(operations).filter(
            ([, result]) => !result.meetsLatency,
          ),
        ).toEqual([]);
      }
    } finally {
      try {
        if (api && api.exitCode === null) {
          const closed = once(api, "exit");
          api.kill();
          await closed;
        }
        await admin.end();
        await db.close();
      } finally {
        await rm(files, { recursive: true, force: true });
      }
    }
  },
  600_000,
);
