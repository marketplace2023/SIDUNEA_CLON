import { expect, test } from "@playwright/test";

test("la portada consulta la API a través de la misma dirección", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("status").filter({ hasText: /^Conectado$/ }),
  ).toBeVisible();
});
