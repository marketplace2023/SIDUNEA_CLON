import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("un comprador encuentra un servicio, acepta una cotización y confirma el pedido", async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  const project = testInfo.project.name;
  const title = `Almacenaje de pallets ${project}`;
  const identifier = `almacenaje-pallets-${project}`;
  const vendor = `Prestador verificado ${project}`;
  await signIn(page, `e2e.prestador.${project}`, false);
  await page.goto("/app/ventas");
  await page.getByLabel("Nombre público del prestador").fill(vendor);
  await page
    .getByLabel("Identificador público del prestador")
    .fill(`prestador-${project}`);
  await page
    .getByLabel("Descripción del prestador")
    .fill("Servicio de custodia y almacenaje de mercancía.");
  await page
    .getByLabel("Cobertura (lugares separados por comas)")
    .fill("Caracas, La Guaira");
  await page.getByRole("button", { name: "Crear perfil de prestador" }).click();
  await page.getByLabel("Título de la publicación").fill(title);
  await page.getByLabel("Identificador público del servicio").fill(identifier);
  await page
    .getByLabel("Descripción del servicio", { exact: true })
    .fill("Almacenaje y custodia de pallets con recepción de carga agendada.");
  await page
    .getByRole("combobox", { name: "Categoría", exact: true })
    .selectOption({ label: "Almacenaje y custodia" });
  await page
    .getByRole("combobox", { name: "Unidad", exact: true })
    .selectOption("PAL");
  await page
    .getByRole("combobox", { name: "Moneda de la tarifa" })
    .selectOption("USD");
  await page
    .getByRole("combobox", { name: "Base de cobro" })
    .selectOption("unidad_dia");
  await page.getByLabel("Importe de la tarifa").fill("0.80");
  await page.getByLabel("Vigente desde", { exact: true }).fill("2020-01-01");
  await page.getByRole("button", { name: "Crear borrador" }).click();
  const row = page.getByRole("article").filter({ hasText: title });
  await expect(row.getByText(/Borrador/)).toBeVisible();

  const visitorContext = await browser.newContext(testInfo.project.use);
  const moderatorContext = await browser.newContext(testInfo.project.use);
  try {
    const visitor = await visitorContext.newPage();
    await visitor.goto(`/servicios/${identifier}`);
    await expect(
      visitor
        .getByRole("alert")
        .filter({ hasText: "No se encontró el registro solicitado" }),
    ).toBeVisible();
    await row.getByRole("button", { name: "Enviar a moderación" }).click();
    await expect(row.getByText(/En moderación/)).toBeVisible();
    const moderator = await moderatorContext.newPage();
    await signIn(moderator, `e2e.moderador.${project}`, true);
    await moderator.goto("/app/moderacion");
    const review = moderator.getByRole("article").filter({ hasText: title });
    await review.getByRole("button", { name: "Aprobar y publicar" }).click();
    await expect(review).toHaveCount(0);

    await visitor.goto("/");
    const search = visitor.getByRole("searchbox", {
      name: "Servicio o palabra clave",
    });
    await search.fill(`almacenaje ${project}`);
    await search.press("Enter");
    await expect(visitor).toHaveURL(/\/buscar\?q=/);
    await visitor.getByRole("link", { name: title, exact: true }).click();
    await expect(
      visitor.getByRole("heading", { name: title, exact: true }),
    ).toBeVisible();
    await expect(visitor.getByText("0,80 USD", { exact: true })).toBeVisible();
    await visitor.getByLabel("Cantidad", { exact: true }).fill("98");
    await visitor.getByLabel("Días", { exact: true }).fill("3");
    await visitor.getByRole("button", { name: "Calcular estimado" }).click();
    await expect(
      visitor.getByText("Estimado 235,20 USD", { exact: true }),
    ).toBeVisible();
    await visitor.getByRole("link", { name: vendor }).click();
    await expect(
      visitor.getByRole("heading", { name: vendor, exact: true }),
    ).toBeVisible({ timeout: 20_000 });

    await signIn(visitor, `e2e.comprador.${project}`, false);
    await visitor.goto(`/servicios/${identifier}`);
    await visitor.getByLabel("Cantidad a contratar").fill("98");
    await visitor.getByLabel("Días de servicio").fill("3");
    await visitor
      .getByRole("button", { name: "Agregar al carrito", exact: true })
      .click();
    await expect(
      visitor.getByText("Servicio agregado.", { exact: false }),
    ).toBeVisible();

    await visitor
      .getByRole("link", { name: "Solicitar cotización", exact: true })
      .click();
    const subject = `Servicio adicional ${project}`;
    await visitor.getByLabel("Asunto", { exact: true }).fill(subject);
    await visitor
      .getByLabel("Requisitos del servicio")
      .fill("Agregar preparación y revisión de carga.");
    const deadline = new Date(Date.now() + 48 * 3_600_000)
      .toISOString()
      .slice(0, 16);
    await visitor.getByLabel("Responder antes de (Caracas)").fill(deadline);
    await visitor.getByRole("button", { name: "Enviar solicitud" }).click();
    await expect(visitor.getByRole("heading", { name: subject })).toBeVisible();

    await page.goto("/app/ventas/cotizaciones");
    await page.getByRole("button", { name: new RegExp(subject) }).click();
    await page.getByLabel("Vigente hasta (Caracas)").fill(deadline);
    await page
      .getByLabel("Condiciones de la cotización")
      .fill("Atención con horario coordinado.");
    await page
      .getByLabel("Descripción de la línea")
      .fill("Preparación de carga");
    await page
      .getByRole("combobox", { name: "Base de cobro", exact: true })
      .selectOption("servicio");
    await page.getByLabel("Precio unitario").fill("14.80");
    await page.getByRole("button", { name: "Enviar cotización" }).click();
    await expect(
      page.getByText("Preparación de carga", { exact: true }),
    ).toBeVisible();

    await visitor.reload();
    await visitor.getByRole("button", { name: new RegExp(subject) }).click();
    await visitor.getByRole("button", { name: "Aceptar esta versión" }).click();
    await visitor
      .getByRole("button", { name: "Agregar cotización al carrito" })
      .click();
    await visitor
      .getByRole("link", { name: "Ver carrito", exact: true })
      .click();
    await expect(
      visitor.getByText("Estimado 250,00 USD", { exact: true }),
    ).toBeVisible();
    await visitor.getByRole("button", { name: "Confirmar pedido USD" }).click();
    await expect(
      visitor
        .getByRole("status")
        .filter({ hasText: "confirmado por 250,00 USD" }),
    ).toBeVisible();
    await visitor
      .getByRole("link", { name: "Ver pedido", exact: true })
      .click();
    await expect(
      visitor.getByText("Preparación de carga", { exact: true }),
    ).toBeVisible();

    await page.goto("/app/ventas/pedidos");
    await expect(
      page.getByText("Preparación de carga", { exact: true }),
    ).toBeVisible();
  } finally {
    await moderatorContext.close();
    await visitorContext.close();
  }
});
