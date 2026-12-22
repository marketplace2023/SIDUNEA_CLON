import { expect, test } from "@playwright/test";
import { createOrganization, enroll, pdf, signIn, upload } from "./helpers";

test("invita a un revisor, actualiza el documento, revoca el acceso y cambia de empresa", async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const project = testInfo.project.name;
  const ownerLogin = `e2e.equipo.${project}`;
  const reviewerLogin = `e2e.externo.${project}`;
  const organization = `AGD Equipo ${project}`;
  const otherName = `AGD Alterna ${project}`;
  await signIn(page, ownerLogin, false);
  await createOrganization(
    page,
    organization,
    project === "mobile" ? "J-81720003-2" : "J-81720004-2",
  );

  const invitation = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Generar invitación" }) });
  await invitation.getByLabel("Usuario").fill(reviewerLogin);
  await invitation
    .getByRole("combobox", { name: "Rol", exact: true })
    .selectOption("revisor_documental");
  await invitation.getByRole("button", { name: "Generar invitación" }).click();
  const generated = page
    .getByRole("status")
    .filter({ hasText: "Código de un solo uso" });
  await expect(generated).toBeVisible();
  const code = await generated.locator("span").innerText();

  const reviewContext = await browser.newContext(testInfo.project.use);
  try {
    const reviewer = await reviewContext.newPage();
    await signIn(reviewer, reviewerLogin, false);
    await reviewer.getByLabel("Código de invitación").fill(code);
    await reviewer.getByRole("button", { name: "Aceptar invitación" }).click();
    await reviewer
      .getByRole("combobox", { name: "Organización", exact: true })
      .selectOption({ label: organization });
    await enroll(reviewer);

    const title = `Evidencia de equipo ${project}`;
    await upload(page, "AGD-LEV-MKT-001", title);
    const detail = page.url();
    await reviewer.goto("/app/revision-documental");
    await reviewer
      .locator("#operacion")
      .getByRole("link", { name: title })
      .click();
    await reviewer.getByLabel("Motivo (obligatorio para observar)").focus();
    await reviewer.keyboard.insertText("Adjuntar corrección.");
    await reviewer.keyboard.press("Tab");
    await expect(
      reviewer.getByRole("button", { name: "Aprobar" }),
    ).toBeFocused();
    await reviewer.keyboard.press("Tab");
    await expect(
      reviewer.getByRole("button", { name: "Observar" }),
    ).toBeFocused();
    await reviewer.keyboard.press("Enter");
    await expect(reviewer.getByText("Versión 1 · observado")).toBeVisible();

    await page.reload();
    await page.getByLabel("Archivo (máximo 25 MB)").setInputFiles({
      name: "correccion.pdf",
      mimeType: "application/pdf",
      buffer: pdf("Documento corregido"),
    });
    await page.getByRole("button", { name: "Cargar versión" }).click();
    await expect(page.getByText("Versión 2 · en revision")).toBeVisible();

    await reviewer.reload();
    await reviewer.getByRole("button", { name: "Aprobar" }).click();
    const approved = reviewer
      .getByRole("listitem")
      .filter({ hasText: "Versión 2 · aprobado" });
    await expect(approved).toBeVisible();
    const original = await approved
      .getByRole("link", { name: "Descargar original" })
      .getAttribute("href");
    const downloaded = await reviewer.request.get(original!);
    expect(downloaded.status()).toBe(200);
    expect((await downloaded.body()).equals(pdf("Documento corregido"))).toBe(
      true,
    );

    await page.goto("/app/organizacion");
    const membership = page
      .getByRole("listitem")
      .filter({ hasText: reviewerLogin });
    await membership
      .getByLabel("Motivo de revocación")
      .fill("Fin de revisión.");
    await membership.getByRole("button", { name: "Revocar" }).click();
    await expect(
      membership.getByText("revocada", { exact: false }),
    ).toBeVisible();
    await reviewer.reload();
    await expect(reviewer).toHaveURL(/\/conectarse\?volver=/);

    await createOrganization(
      page,
      otherName,
      project === "mobile" ? "J-81720005-2" : "J-81720006-2",
    );
    await page.goto(detail);
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "No se encontró el registro solicitado." }),
    ).toBeVisible();
    const afterSwitch = await page.request.get(original!);
    expect(afterSwitch.status()).toBe(404);

    await page
      .getByRole("combobox", { name: "Organización", exact: true })
      .selectOption({ label: organization });
    await expect(
      page.getByRole("heading", { name: "Organización", exact: true }),
    ).toBeVisible();
    await page.goto(detail);
    await expect(
      page.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: "Organización", exact: true })
      .selectOption({ label: otherName });
    await expect(
      page.getByRole("heading", { name: "Organización", exact: true }),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "No se encontró el registro solicitado." }),
    ).toBeVisible();
  } finally {
    await reviewContext.close();
  }
});
