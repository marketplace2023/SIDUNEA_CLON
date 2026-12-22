import { expect, test } from "@playwright/test";
import { createOrganization, signIn } from "./helpers";
test("genera informes de bitácora y descarga el corte", async ({
  page,
}, info) => {
  test.setTimeout(150000);
  const project = info.project.name;
  await signIn(page, `e2e.informes.${project}`, false);
  await createOrganization(
    page,
    "Informes " + project,
    project === "mobile" ? "J-91720113-2" : "J-91720114-2",
  );
  await page.goto("/app/agd/auditoria");
  await page.getByRole("button", { name: "Generar informe" }).click();
  const report = page.locator("article").filter({ hasText: "Detalle ·" });
  await expect(report.getByText(/listo/)).toBeVisible({ timeout: 60000 });
  for (const format of ["CSV", "PDF", "XLSX"]) {
    const download = page.waitForEvent("download");
    await report.getByRole("link", { name: format, exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      new RegExp("\\." + format.toLowerCase() + "$"),
    );
    expect(await file.failure()).toBeNull();
  }
  await page.getByLabel("Tipo de reporte").selectOption("acciones");
  await page.getByRole("button", { name: "Generar informe" }).click();
  await expect(
    page.locator("article").filter({ hasText: "Resumen ·" }).getByText(/listo/),
  ).toBeVisible({ timeout: 60000 });
});
