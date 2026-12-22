import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";
test("planificación configura la capacidad y el operador consulta el mapa", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90000);
  const project = info.project.name;
  await signIn(page, "e2e.e3.plan." + project, false);
  await page.getByRole("link", { name: "Plan de terminal" }).click();
  await page.getByLabel("Capacidad (TEU)").fill("120");
  await page.getByRole("button", { name: "Guardar capacidad" }).click();
  await expect(page.getByText("120 TEU", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Paneles", exact: true }).click();
  const capacity = page
    .locator("details")
    .filter({ hasText: "Capacidad instalada" });
  await expect(capacity.locator("strong")).toHaveText("120 TEU");
  await capacity.locator("summary").click();
  await expect(capacity.locator("li")).toHaveCount(1);
  await expect(capacity.locator("li")).toContainText("120 TEU");
  await page.getByRole("button", { name: "Actualizar panel" }).click();
  await page.getByRole("link", { name: "Estiba y patio" }).click();
  await page.getByRole("button", { name: "Patio", exact: true }).click();
  await page.getByText("Nuevo bloque", { exact: true }).click();
  await page.getByLabel("Código de bloque").fill("NORTE");
  await page.getByLabel("TEU por posición").selectOption("2");
  await page.getByRole("button", { name: "Crear bloque" }).click();
  await expect(page.getByText("NORTE / 2-2-2")).toBeVisible();
  await page.getByRole("link", { name: "Puerta de terminal" }).click();
  const local = (delta: number) =>
    new Date(
      Date.now() + delta * 3600000 - new Date().getTimezoneOffset() * 60000,
    )
      .toISOString()
      .slice(0, 16);
  await page
    .getByRole("main")
    .getByLabel("Inicio", { exact: true })
    .fill(local(-1));
  await page
    .getByRole("main")
    .getByLabel("Fin", { exact: true })
    .fill(local(1));
  await page.getByRole("main").getByLabel("Cupos", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Publicar franja" }).click();
  await expect(page.getByText("0 de 1 cupos reservados")).toBeVisible();
  await page.getByText("Entrega en terminal", { exact: true }).click();
  const delivery = page.getByRole("form", { name: "Anunciar entrega" });
  await delivery
    .getByLabel("Transportista")
    .selectOption({ label: "Fletes " + project });
  await delivery.getByLabel("Contenedor ISO 6346").fill("CSQU3054383");
  await delivery.getByLabel("Precinto").fill("PRE-1");
  await delivery.getByLabel("BL", { exact: true }).fill("BL-1");
  await delivery.getByRole("button", { name: "Anunciar entrega" }).click();
  await expect(page.getByText("CSQU3054383 · entrega")).toBeVisible();
  const carrier = await browser.newPage(info.project.use);
  try {
    await signIn(carrier, "e2e.e3.viajes." + project, false);
    await carrier.getByRole("link", { name: "Mis viajes" }).click();
    await carrier.getByLabel("Franja disponible").selectOption({ index: 1 });
    await carrier.getByLabel("Nombre del conductor").fill("Piloto de prueba");
    await carrier.getByLabel("Placa", { exact: true }).fill("ABC123");
    await carrier.getByLabel("Identificación del conductor").fill("V12345");
    await carrier.getByRole("button", { name: "Reservar cita" }).click();
    await expect(carrier.getByText("1 de 1 cupos reservados")).toBeVisible();
  } finally {
    await carrier.close();
  }
  const door = await browser.newPage(info.project.use);
  try {
    await signIn(door, "e2e.e3.puerta." + project, false);
    await door.getByRole("link", { name: "Puerta de terminal" }).click();
    await door.getByLabel("Placa", { exact: true }).fill("ABC123");
    await door.getByLabel("Identificación del conductor").fill("V12345");
    await door.getByRole("button", { name: "Registrar entrada" }).click();
    await expect(door.getByText("gate in", { exact: true })).toBeVisible();
    await door
      .getByRole("link", { name: "Transferencias", exact: true })
      .click();
    await expect(
      door.getByRole("heading", { name: "Seguimiento y conciliación" }),
    ).toBeVisible();
    await expect(door.getByText("Sin solicitudes pendientes.")).toBeVisible();
  } finally {
    await door.close();
  }
  const operator = await browser.newPage(info.project.use);
  try {
    await signIn(operator, "e2e.e3.patio." + project, false);
    await operator.getByRole("link", { name: "Estiba y patio" }).click();
    await expect(operator.getByText("0 / 120 TEU")).toBeVisible();
    await expect(operator.getByLabel("Posición libre")).toHaveCount(0);
    await expect(operator.getByText("NORTE / 1-1-1")).toBeVisible();
    await expect(operator.getByText("Nuevo bloque")).toHaveCount(0);
  } finally {
    await operator.close();
  }
});
