import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("una persona consulta soporte y el agente publica y retira un artículo", async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const project = testInfo.project.name;
  const subject = "Consulta sobre mi cuenta " + project;
  const note = "Detalle privado del agente";
  const answer = "Revisamos la configuración de tu cuenta.";
  const title = "Guía para consultar tickets " + project;
  const slug = "guia-consultar-tickets-" + project;
  await signIn(page, `e2e.solicita-soporte.${project}`, false);
  await page.getByRole("link", { name: "Soporte", exact: true }).click();
  await page.getByRole("button", { name: "Nuevo ticket" }).click();
  await page.getByLabel("Asunto").fill(subject);
  await page
    .getByLabel("Describe tu consulta")
    .fill("Necesito revisar una configuración de mi cuenta.");
  await page.getByRole("button", { name: "Crear ticket" }).click();
  await expect(page.getByRole("heading", { name: subject })).toBeVisible();

  const agentContext = await browser.newContext(testInfo.project.use);
  const visitorContext = await browser.newContext(testInfo.project.use);
  try {
    const agent = await agentContext.newPage();
    await signIn(agent, `e2e.agente-soporte.${project}`, true);
    await expect(
      agent.getByRole("button", { name: "Bandeja de soporte" }),
    ).toBeVisible();
    await agent.getByRole("button", { name: new RegExp(subject) }).click();
    await agent.getByLabel("Mensaje", { exact: true }).fill(note);
    await agent.getByLabel("Nota interna de soporte").check();
    await agent.getByRole("button", { name: "Enviar mensaje" }).click();
    await expect(agent.getByText(note)).toBeVisible();
    await expect(agent.getByLabel("Mensaje", { exact: true })).toHaveValue("");
    await agent.getByLabel("Mensaje", { exact: true }).fill(answer);
    await agent.getByRole("button", { name: "Enviar mensaje" }).click();
    await expect(agent.getByText(answer)).toBeVisible();
    await agent.getByLabel("Estado del ticket").selectOption("cerrado");
    await agent
      .getByLabel("Resolución visible al solicitante")
      .fill("Consulta resuelta.");
    await agent.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(agent.getByText("Consulta resuelta.")).toBeVisible();

    await page.reload();
    await page.getByRole("button", { name: new RegExp(subject) }).click();
    await expect(page.getByText(answer)).toBeVisible();
    await expect(page.getByText(note)).toHaveCount(0);
    await expect(page.getByText("Consulta resuelta.")).toBeVisible();

    await agent
      .getByRole("link", { name: "Artículos de ayuda", exact: true })
      .click();
    await agent.getByLabel("Título", { exact: true }).fill(title);
    await agent.getByLabel("Identificador del enlace").fill(slug);
    await agent.getByLabel("Categoría", { exact: true }).fill("Soporte");
    await agent
      .getByLabel("Contenido", { exact: true })
      .fill(
        "En Mis tickets puedes ver formas de contactar al equipo de soporte.",
      );
    await agent.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(
      agent.getByRole("heading", { name: "Editar artículo" }),
    ).toBeVisible();
    const visitor = await visitorContext.newPage();
    await visitor.goto(`/ayuda/${slug}`);
    await expect(
      visitor.getByRole("heading", { name: "Artículo no disponible" }),
    ).toBeVisible();
    await agent.getByRole("button", { name: "Publicar artículo" }).click();
    await expect(
      agent.getByRole("link", { name: "Ver artículo público" }),
    ).toBeVisible();
    await visitor.goto("/ayuda");
    await visitor
      .getByRole("searchbox", { name: "Buscar en la ayuda" })
      .fill("guia para consultar tickets " + project);
    await visitor.getByRole("button", { name: "Buscar", exact: true }).click();
    await visitor.getByRole("link", { name: title, exact: true }).click();
    await expect(visitor.getByRole("heading", { name: title })).toBeVisible();
    await agent.getByRole("button", { name: "Retirar publicación" }).click();
    await expect(
      agent.getByRole("button", { name: "Publicar artículo" }),
    ).toBeVisible();
    await visitor.reload();
    await expect(
      visitor.getByRole("heading", { name: "Artículo no disponible" }),
    ).toBeVisible();
  } finally {
    await agentContext.close();
    await visitorContext.close();
  }
});
