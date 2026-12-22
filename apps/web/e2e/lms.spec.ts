import { test, expect } from "@playwright/test";
import { signIn } from "./helpers";
test("publicar, abrir cohorte y estudiar una lección privada", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(150000);
  const project = info.project.name;
  const login = (role: string) => "e2e.e3." + role + "." + project;
  const title = "Patio " + project;
  await signIn(page, login("instructor"), false);
  await page
    .getByRole("link", { name: "Instructor", exact: true })
    .first()
    .click();
  await page.getByLabel("Título", { exact: true }).fill(title);
  await page.getByLabel("Código", { exact: true }).fill("PAT");
  await page.getByLabel("Categoría").first().fill("Terminal");
  await page.getByLabel("Enlace público").fill("patio-" + project);
  await page.getByRole("button", { name: "Crear borrador" }).click();
  await page.getByText(/PAT · Patio .*borrador/).click();
  await page.getByLabel("Instructor público").fill("Equipo de patio");
  await page.getByLabel("Objetivos").fill("Planificar el patio");
  await page.getByLabel("Título de la lección").fill("Circuito de ingreso");
  await page.getByLabel("Minutos").fill("20");
  await page
    .getByLabel("Contenido o enlace")
    .fill("Lección reservada al alumno");
  await page.getByLabel("Consigna").fill("Explica el circuito");
  await page.getByRole("button", { name: "Guardar contenido" }).click();
  await page.getByRole("button", { name: "Enviar versión guardada" }).click();
  await expect(page.getByText(/PAT · Patio .*en revision/)).toBeVisible();
  const review = await browser.newPage({ viewport: page.viewportSize() });
  const student = await browser.newPage({ viewport: page.viewportSize() });
  try {
    await signIn(review, login("academia"), false);
    await review
      .getByRole("link", { name: "Academia", exact: true })
      .first()
      .click();
    await review.getByText(/PAT · Patio .*en revision/).click();
    await review.getByRole("button", { name: "Publicar versión" }).click();
    await review.getByLabel("Código de cohorte").fill("GR01");
    await review.getByLabel("Cupos").fill("1");
    await review
      .getByRole("textbox", { name: "Inicio", exact: true })
      .fill("2026-01-01");
    await review.getByLabel("Fin", { exact: true }).fill("2099-12-31");
    await review.getByRole("button", { name: "Abrir cohorte" }).click();
    await review
      .getByRole("combobox", { name: "Alumno" })
      .selectOption({ label: login("alumno") });
    await review.getByLabel("Referencia del convenio").fill("C-01");
    await review.getByRole("button", { name: "Matricular" }).click();
    await expect(review.getByText(/1 de 1 cupos|1\/1 cupos/)).toBeVisible();
    await student.goto("/cursos/patio-" + project);
    await expect(student.getByText(/Circuito de ingreso/)).toBeVisible();
    await expect(student.getByText("Lección reservada al alumno")).toHaveCount(
      0,
    );
    await signIn(student, login("alumno"), false);
    await student
      .getByRole("link", { name: "Mi aprendizaje", exact: true })
      .click();
    await student.getByText(/Circuito de ingreso/).click();
    await expect(
      student.getByText("Lección reservada al alumno"),
    ).toBeVisible();
    const saved = student.waitForResponse(
      (r) => r.url().endsWith("/progress") && r.ok(),
    );
    await student.getByRole("button", { name: "Guardar avance" }).click();
    await saved;
    await student.reload();
    await expect(
      student.getByText("Lección reservada al alumno"),
    ).toBeVisible();
    await student.getByRole("button", { name: "Completar lección" }).click();
    await expect(student.getByText(/Evaluación habilitada/)).toBeVisible();
    await review.getByRole("button", { name: "Actualizar avance" }).click();
    await expect(review.getByText(/Listo para evaluación/)).toBeVisible();
    await student.getByRole("button", { name: "Iniciar teoría" }).click();
    await student
      .getByLabel("Respuesta 1")
      .fill("Primero registro la llegada.");
    await student.getByRole("button", { name: "Enviar respuestas" }).click();
    await expect(student.getByText(/Pendiente de calificación/)).toBeVisible();
    await page.getByRole("button", { name: "Actualizar entregas" }).click();
    await page.getByLabel(/Nota de respuesta 1/).fill("90");
    await page
      .getByLabel("Comentarios para el alumno")
      .fill("Procedimiento correcto");
    await page.getByRole("button", { name: "Registrar calificación" }).click();
    await expect(page.getByText("No hay entregas pendientes.")).toBeVisible();
    await student.reload();
    await expect(
      student.getByText("Curso aprobado", { exact: true }),
    ).toBeVisible();
    await expect(student.getByText(/90\/100/)).toBeVisible();
    const pdf = student.getByRole("link", { name: "Descargar constancia PDF" });
    await expect(pdf).toBeVisible({ timeout: 30000 });
    const downloaded = student.waitForEvent("download");
    await pdf.click();
    expect((await downloaded).suggestedFilename()).toMatch(/^LMS-.*\.pdf$/);
    await student.getByRole("link", { name: "Verificación pública" }).click();
    await expect(
      student.getByText("Constancia vigente", { exact: true }),
    ).toBeVisible();
    await review
      .getByRole("button", { name: "Actualizar constancias" })
      .click();
    await review.getByRole("button", { name: "Revocar constancia" }).click();
    await review
      .getByLabel("Motivo de revocación")
      .fill("Corrección de la evaluación.");
    await review.getByRole("button", { name: "Confirmar revocación" }).click();
    await expect(review.getByText(/Motivo de revocación ·/)).toBeVisible();
    await student.reload();
    await expect(
      student.getByText("Constancia revocada", { exact: true }),
    ).toBeVisible();
  } finally {
    await review.close();
    await student.close();
  }
});
