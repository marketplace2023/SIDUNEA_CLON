import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";
test("explica una diferencia y conserva la evidencia tras recargar", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  await signIn(page, "e2e.e3.conciliador." + info.project.name, true);
  await page.getByRole("link", { name: "Conciliaciones", exact: true }).click();
  const row = page.locator("article").filter({ hasText: "LOTE-E8" });
  await expect(row).toContainText("39 PAL");
  await expect(row).toContainText("38 PAL");
  await row.getByLabel("Explicación").fill("Reconteo solicitado al almacén.");
  await row.getByRole("button", { name: "Registrar explicación" }).click();
  await expect(row.getByText("Reconteo solicitado al almacén.")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Explicadas (1)" }).click();
  await expect(row).toContainText("Reconteo solicitado al almacén.");
  await expect(row.getByRole("textbox")).toHaveCount(0);
});
