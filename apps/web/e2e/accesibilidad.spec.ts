import { expect, test } from "@playwright/test";

test("se puede abrir el registro y recorrer sus campos con teclado", async ({
  page,
}) => {
  await page.goto("/app/revision-documental");
  await expect(page).toHaveURL(/\/conectarse\?volver=/);
  const create = page
    .getByRole("navigation", { name: "Acceso" })
    .getByRole("link", { name: "Crear cuenta" });
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Crear cuenta" }),
  ).toBeVisible();
  const name = page.getByLabel("Nombre completo");
  await name.focus();
  await page.keyboard.type("Nombre de prueba");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Usuario", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Contraseña", { exact: true })).toBeFocused();
  expect(
    await page
      .locator("body")
      .evaluate((body) => body.scrollWidth <= window.innerWidth),
  ).toBe(true);
});
