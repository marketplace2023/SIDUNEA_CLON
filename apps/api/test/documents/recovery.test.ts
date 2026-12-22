import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { expect, it } from "vitest";
import { FileStore } from "../../src/platform/files/file-store.js";
import { diskDashboard } from "../../src/modules/audit-support/dashboard.js";

it("conserva originales y cuarentena en la segunda ubicación y detecta alteraciones", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agd-backup-"));
  try {
    const root = join(dir, "primary"),
      backup = join(dir, "mirror");
    expect(() => new FileStore(root, join(root, "mirror"))).toThrow(
      "OVERLAPPING",
    );
    const store = new FileStore(root, backup);
    const file = await store.stage(Readable.from(["archivo"]));
    const quarantined = store.target(file, true);
    await store.promote(file, quarantined);
    await store.remove(quarantined);
    expect(await store.verify(quarantined, file.hash)).toBe(true);
    const original = await store.copyToOriginal(quarantined, file.hash);
    await writeFile(join(root, original), "cambio");
    expect(await store.verify(original, file.hash)).toBe(false);
    await store.remove(original);
    expect(await text(store.stream(original))).toBe("archivo");
    await writeFile(join(backup, original), "otro");
    expect(await store.verify(original, file.hash)).toBe(false);
    expect(() => store.storedPath("../private")).toThrow();
    expect(await store.verify("../private", file.hash)).toBe(false);
    const staged = await store.stage(Readable.from(["nuevo"]));
    await expect(store.promote(staged, original)).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(await text(store.stream(original))).toBe("otro");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("TI requiere evidencia legible antes de mostrar un simulacro", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agd-report-"));
  try {
    const dashboard = diskDashboard(dir, dir);
    const metric = async () =>
      (await dashboard("ti", {} as never)).find(
        (m) => m.label === "Última copia verificada",
      );
    const path = join(dir, "last-verified.json");
    await writeFile(path, "{}");
    expect((await metric())?.query).toBeUndefined();
    await writeFile(
      path,
      JSON.stringify({
        verifiedAt: new Date().toISOString(),
        seconds: 14401,
        references: 2,
        point: "20261217T153400123456789Z",
      }),
    );
    expect((await metric())?.note).toContain("RTO excedido");
    expect((await metric())?.query).toBeDefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
