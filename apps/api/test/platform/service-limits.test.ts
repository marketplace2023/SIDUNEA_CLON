import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { shareLimits } from "../../src/platform/config.js";
import { ClamAv } from "../../src/platform/files/clamav.js";
import { testConfig } from "../setup/database.js";

it("limita los análisis simultáneos y atiende los que esperan", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agd-scan-"));
  const file = join(dir, "sample.txt");
  await writeFile(file, "contenido");
  let open = 0;
  let peak = 0;
  const server = createServer((socket: Socket) => {
    open += 1;
    peak = Math.max(peak, open);
    socket.on("error", () => {});
    socket.once("data", () =>
      setTimeout(() => {
        open -= 1;
        socket.end("stream: OK\0");
      }, 30),
    );
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Sin puerto");
    const scanner = new ClamAv("127.0.0.1", address.port, 2);
    const results = await Promise.all(
      Array.from({ length: 7 }, () => scanner.scan(file)),
    );
    expect(results).toEqual(Array(7).fill("clean"));
    expect(peak).toBe(2);
    expect(await scanner.scan(file)).toBe("clean");
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

it("reparte los límites del servicio entre sus procesos", () => {
  const config = { ...testConfig("postgres://localhost/agd") };
  expect(shareLimits(config)).toMatchObject({
    CLAMAV_MAX_SCANS: 4,
    DATABASE_POOL_MAX: 20,
  });
  expect(
    shareLimits({ ...config, API_PROCESSES: 8, DATABASE_POOL_MAX: 40 }),
  ).toMatchObject({ CLAMAV_MAX_SCANS: 1, DATABASE_POOL_MAX: 5 });
});
