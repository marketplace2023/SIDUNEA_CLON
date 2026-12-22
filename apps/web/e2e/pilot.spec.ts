import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { signIn } from "./helpers";
test("Operaciones y Jurídico acuerdan el alcance y firman el mismo corte sin muestra", async ({
  browser,
  page,
}, info) => {
  test.setTimeout(150000);
  const legal = await browser.newPage(info.project.use);
  try {
    await Promise.all([
      signIn(page, "e2e.e3.jefe-piloto." + info.project.name, true),
      signIn(legal, "e2e.e3.legal-piloto." + info.project.name, true),
    ]);
    for (const p of [page, legal])
      await p.getByRole("link", { name: "Informe del piloto" }).first().click();
    await page.getByText("Proponer alcance").click();
    await page.getByLabel("Nombre del piloto").fill("Piloto sintético");
    await page.getByLabel("Depósito piloto").check();
    await page.getByLabel("Versión de requisitos").fill("DOC-01");
    await page.getByLabel("Versión de hechos").fill("EVT-01");
    const now = Date.now();
    const time = (s: number) =>
      new Date(now - 4 * 3600000 + s * 1000).toISOString().slice(0, 19);
    await page
      .getByRole("textbox", { name: "Inicio", exact: true })
      .fill(time(18));
    await page.getByLabel("Corte", { exact: true }).fill(time(20));
    await page.getByRole("button", { name: "Enviar a Jurídico" }).click();
    await expect(page.getByText("Pendiente de acuerdo jurídico")).toBeVisible();
    await legal.reload();
    await legal
      .getByRole("button", { name: "Confirmar alcance jurídico" })
      .click();
    await expect(legal.getByText(/Alcance acordado/)).toBeVisible();
    await page.reload();
    await expect
      .poll(() => Date.now(), { timeout: 26000, intervals: [1000] })
      .toBeGreaterThan(now + 20000);
    await page
      .getByRole("button", { name: "Capturar datos al cierre" })
      .click();
    await page
      .getByLabel("Fundamento de la revisión")
      .fill("Período sin operaciones");
    await page
      .getByRole("button", { name: "Emitir informe definitivo" })
      .click();
    await expect(page.getByText("Sin muestra", { exact: true })).toHaveCount(8);
    await legal.reload();
    for (const p of [page, legal]) {
      await p.getByLabel(/Decisión de/).selectOption("no");
      await p
        .getByLabel("Justificación y tratamiento de excepciones")
        .fill("Sin muestra para evaluar");
      await p
        .getByRole("button", { name: "Registrar decisión sobre este hash" })
        .click();
      await expect(
        p.getByRole("button", { name: "Registrar decisión sobre este hash" }),
      ).toHaveCount(0);
    }
    await page.reload();
    await expect(page.getByText(/excepciones \(2\/2\)/)).toBeVisible();
    for (const format of ["PDF", "CSV", "XLSX"]) {
      const download = page.waitForEvent("download");
      await page.getByRole("link", { name: format, exact: true }).click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(
        new RegExp("\\." + format.toLowerCase() + "$"),
      );
      expect(await file.failure()).toBeNull();
      const data = await readFile(await file.path());
      if (format === "CSV")
        expect(data.toString()).toContain("Sin muestra para evaluar");
      else
        expect(data.subarray(0, format === "PDF" ? 4 : 2).toString()).toBe(
          format === "PDF" ? "%PDF" : "PK",
        );
    }
  } finally {
    await legal.close();
  }
});
