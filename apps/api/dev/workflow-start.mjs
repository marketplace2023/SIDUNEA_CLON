/* eslint-disable turbo/no-undeclared-env-vars -- This local launcher runs directly through Node outside Turbo. */
import { spawn } from "node:child_process";
import console from "node:console";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const apiDir = fileURLToPath(new URL("..", import.meta.url));
const webDir = fileURLToPath(new URL("../../web/", import.meta.url));
const record = JSON.parse(
  await readFile(
    new URL("../../../var/demos/latest.json", import.meta.url),
    "utf8",
  ),
);
const database = new URL(process.env.DATABASE_OWNER_URL ?? "");
const expectedFiles = resolve(
  fileURLToPath(new URL("../../../var/demos/", import.meta.url)),
  record.database,
);
if (
  !["localhost", "127.0.0.1"].includes(database.hostname) ||
  database.pathname !== "/agd" ||
  !/^agd_demo_[a-f0-9]{12}$/.test(record.database) ||
  resolve(record.files) !== expectedFiles
) {
  throw new Error("No se encontró una base aislada de demostración válida.");
}
database.pathname = "/" + record.database;
function connection(value, user) {
  const url = new URL(value ?? "");
  if (
    url.host !== database.host ||
    url.username !== user ||
    url.pathname !== "/agd"
  )
    throw new Error(
      "La conexión de servicio debe apuntar a PostgreSQL local del proyecto.",
    );
  url.pathname = database.pathname;
  return url.href;
}

const keyPath = join(expectedFiles, "mfa-key");
if (!existsSync(keyPath)) {
  await writeFile(keyPath, randomBytes(32).toString("base64"), {
    mode: 0o600,
    flag: "wx",
  });
}
const config = {
  ...process.env,
  DATABASE_URL: connection(process.env.DATABASE_URL, "agd_api"),
  DATABASE_WORKER_URL: connection(
    process.env.DATABASE_WORKER_URL,
    "agd_worker",
  ),
  WEB_ORIGIN: "http://127.0.0.1:3100",
  PORT: "4100",
  COOKIE_SECURE: "false",
  TRUST_PROXY_HOPS: "0",
  MFA_ENCRYPTION_KEY: await readFile(keyPath, "utf8"),
  FILES_DIR: expectedFiles,
  FILES_BACKUP_DIR: "",
  CLAMAV_HOST: "127.0.0.1",
  CLAMAV_PORT: process.env.AGD_CLAMAV_PORT ?? "3310",
  LOG_LEVEL: "warn",
};

const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
function run(cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env, stdio: "inherit" });
  children.push(child);
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
delete config.FILES_BACKUP_DIR;
console.log("Demo de operación en http://127.0.0.1:3100");
run(apiDir, ["dist/main.js"], config);
run(apiDir, ["dist/worker.js"], config);
run(
  webDir,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3100",
  ],
  {
    ...process.env,
    AGD_WORKFLOW_DEMO: "1",
    API_URL: "http://127.0.0.1:4100",
  },
);
