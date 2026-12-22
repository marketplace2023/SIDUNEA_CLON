import { expect, test } from "@playwright/test";
import { createOrganization, password, pdf, signIn, upload } from "./helpers";

test("activa una cuenta, observa su RIF y verifica la nueva versión", async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const project = testInfo.project.name;
  const login = `e2e.solicitante.${project}`;
  const organization = `AGD Alta ${project}`;
  const title = `RIF ${project}`;
  await page.goto("/registro");
  await page.getByLabel("Nombre completo").fill(`Solicitante ${project}`);
  await page.getByLabel("Usuario", { exact: true }).fill(login);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Crear cuenta" }).click();
  await expect(
    page.getByText("Solicitud recibida.", { exact: false }),
  ).toBeVisible();

  const approvals = await browser.newContext(testInfo.project.use);
  try {
    const operator = await approvals.newPage();
    await signIn(operator, `e2e.activador.${project}`, true);
    await operator.goto("/app/administracion");
    const account = operator.getByRole("listitem").filter({ hasText: login });
    await account.getByRole("button", { name: "Activar cuenta" }).click();
    await expect(account).toHaveCount(0);

    await signIn(page, login, false);
    await createOrganization(
      page,
      organization,
      project === "mobile" ? "J-81720002-1" : "J-81720001-1",
    );
    await upload(page, "AGD-SEN-DOC-INF-001", title);
    await page
      .getByRole("button", { name: "Enviar RIF a revisión de empresa" })
      .click();
    await expect(
      page.getByText("Empresa enviada para revisión.", { exact: true }),
    ).toBeVisible();

    await operator.reload();
    const review = operator
      .getByRole("listitem")
      .filter({ hasText: organization });
    await review
      .getByLabel("Motivo (obligatorio para observar)")
      .fill("Adjuntar la versión vigente del RIF.");
    await review.getByRole("button", { name: "Observar" }).click();
    await expect(review).toHaveCount(0);

    await page.reload();
    await expect(
      page.getByText("observado · Adjuntar la versión vigente del RIF."),
    ).toBeVisible();
    await page.getByLabel("Archivo (máximo 25 MB)").setInputFiles({
      name: "rif-corregido.pdf",
      mimeType: "application/pdf",
      buffer: pdf("RIF corregido"),
    });
    await page.getByLabel("Vigente hasta", { exact: true }).fill("2070-01-01");
    await page.getByRole("button", { name: "Cargar versión" }).click();
    await page
      .getByRole("button", { name: "Enviar RIF a revisión de empresa" })
      .click();
    await expect(
      page.getByText("Empresa enviada para revisión.", { exact: true }),
    ).toBeVisible();

    await signIn(operator, `e2e.verificador.${project}`, true);
    await operator.goto("/app/administracion");
    await review
      .getByRole("button", { name: "Verificar", exact: true })
      .click();
    await expect(review).toHaveCount(0);

    await page.goto("/app/organizacion");
    await expect(page.getByText("Estado: verificada")).toBeVisible();
  } finally {
    await approvals.close();
  }
});
