import { expect, test, type Page } from "@playwright/test";
import { password, signIn } from "./helpers";

async function fitsViewport(page: Page) {
  await expect
    .poll(() =>
      page
        .locator("body")
        .evaluate((body) => body.scrollWidth <= window.innerWidth),
    )
    .toBe(true);
}

test("la portada guía a servicios y permite buscar con el teclado", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Del pedido a la entrega, todos tus equipos conectados",
    }),
  ).toBeVisible();
  const photo = page.getByRole("img", { name: /grúas y contenedores/ });
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole("link", { name: "Consultar el centro de ayuda" }),
  ).toHaveAttribute("href", "/ayuda");
  await expect(
    page.getByRole("heading", {
      name: "Ocho motores para una misma operación",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Terminal TOS.*Escalas/ }),
  ).toHaveAttribute("href", "/app/paneles?panel=tos");
  await fitsViewport(page);

  const search = page.getByRole("searchbox", {
    name: "Servicio o palabra clave",
  });
  await search.fill("almacenaje");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/buscar\?q=almacenaje/);
});

test("un panel público guía al acceso y el registro conserva su formulario", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Despacho.*Autorizaciones/ }).click();
  await expect(
    page.getByRole("heading", { name: "Iniciar sesión", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Destino: Despacho")).toBeVisible();
  const password = page.getByLabel("Contraseña", { exact: true });
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Mostrar contraseña" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(
    page.getByRole("button", { name: "Ocultar contraseña" }),
  ).toBeVisible();
  await fitsViewport(page);

  await page
    .getByRole("navigation", { name: "Acceso" })
    .getByRole("link", { name: "Crear cuenta" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Crear cuenta", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Código de invitación (opcional)"),
  ).toBeVisible();
  await fitsViewport(page);
});

test("Operaciones y WMS muestran sus prioridades y acciones", async ({
  page,
}, info) => {
  await signIn(page, "e2e.e3.prioridades." + info.project.name, true);
  await page.goto("/app/paneles");
  await page
    .getByRole("button", { name: "Operaciones AGD", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Operaciones AGD", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Agenda y vencimientos" }),
  ).toBeVisible();
  await expect(
    page.getByText("Ingresos de hoy", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Gestionar ingresos" }),
  ).toHaveAttribute("href", "/app/agd/operaciones");

  await page
    .getByRole("button", { name: "Supervisor WMS", exact: true })
    .click();
  await expect(page).toHaveURL(/\/app\/paneles\?panel=wms$/);
  await expect(
    page.getByRole("heading", { name: "Supervisor WMS", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Bloqueos y alertas" }),
  ).toBeVisible();
  const adjustment = page
    .locator("summary")
    .filter({ hasText: "Ajustes por aprobar" });
  await expect(adjustment).toContainText("0");
  await adjustment.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText(
      "Solicitudes de ajuste pendientes de revisión independiente.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Gestionar ingresos" }),
  ).toHaveCount(0);
  if (info.project.name === "mobile") {
    const menu = page.getByText("Menú de trabajo", { exact: true });
    const organization = page.getByRole("link", {
      name: "Organización",
      exact: true,
    });
    await expect(organization).toBeHidden();
    await menu.focus();
    await page.keyboard.press("Enter");
    await expect(organization).toBeVisible();
    await page.keyboard.press("Enter");
  }
  await fitsViewport(page);
});

test("Cliente consulta indicadores y acciones de su propio perfil", async ({
  page,
}, info) => {
  await signIn(page, "e2e.comprador." + info.project.name, false);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app\/paneles$/);
  await expect(
    page.getByRole("heading", { name: "Cliente", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Pedidos en curso", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Abrir Compras" }),
  ).toHaveAttribute("href", "/app/compras");
  await expect(
    page.getByRole("button", { name: "Operaciones AGD", exact: true }),
  ).toHaveCount(0);
  await page.goto("/app/paneles?panel=tos");
  await expect(
    page.getByText(/El panel solicitado requiere otro permiso/),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Cliente", exact: true }),
  ).toBeVisible();
  await fitsViewport(page);
});

test("Puerta de terminal ve la agenda de citas del día", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Terminal TOS.*Escalas/ }).click();
  await page
    .getByLabel("Usuario", { exact: true })
    .fill("e2e.e3.puerta." + info.project.name);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/paneles\?panel=tos$/);
  await expect(
    page.getByRole("heading", { name: "Terminal TOS", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Agenda y vencimientos" }),
  ).toBeVisible();
  await expect(page.getByText("Citas de hoy", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Abrir puerta de terminal" }),
  ).toHaveAttribute("href", "/app/tos/gate");
});
