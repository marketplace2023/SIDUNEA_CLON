import { test, expect } from "@playwright/test";
import { roleHomes, type RoleCode } from "@repo/contracts/identity/role-homes";
import { desks } from "../components/shell/role-data";
import { focus } from "../components/shell/role-focus";
import { signIn } from "./helpers";
const mfa = new Set([
  "agente_aduanal",
  "acreedor",
  "agd_gerente",
  "agd_operaciones",
  "agd_certificados",
  "agd_juridico",
  "finanzas",
  "agd_despacho",
  "agd_auditor",
  "wms_supervisor",
  "aduana_coordinador",
  "riesgo_aduanero",
  "reconocedor",
  "resguardo",
  "erp_contador",
  "org_admin",
  "moderador",
  "soporte",
  "ti",
  "superadmin",
  "revisor_documental",
]);
for (const [code, home] of Object.entries(roleHomes)) {
  test("Panel individual " + code, async ({ page }, info) => {
    test.setTimeout(90000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().includes("/v1/") && r.status() >= 400)
        errors.push(r.status() + " " + r.url());
    });
    await signIn(
      page,
      "panel." + code.replaceAll("_", ".") + "." + info.project.name,
      mfa.has(code),
    );
    await expect(page).toHaveURL(new RegExp(home.path + "$"));
    const board = page.getByRole("region", { name: "Panel de rol" });
    await expect(
      board.getByRole("heading", { name: home.name, exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Paneles por rol" })
        .getByRole("link"),
    ).toHaveCount(1);
    await expect(
      board.getByRole("table").or(board.getByRole("alert")),
    ).toBeVisible();
    expect(errors).toEqual([]);
    await expect(board.getByRole("table")).toBeVisible();
    await expect(board.getByRole("searchbox")).toBeVisible();
    const priority = board.getByRole("button", {
      name: focus[code as RoleCode].title,
    });
    await priority.click();
    await expect(priority).toHaveAttribute("aria-pressed", "true");
    await board.getByRole("button", { name: "Limpiar filtros" }).click();
    expect(await board.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(
      true,
    );
    await board
      .getByRole("button", {
        name: desks[code as RoleCode].action,
        exact: true,
      })
      .click();
    await expect(page.locator("#operacion")).toBeInViewport();
    if (code === "comprador") {
      await page.goto("/app/perfiles/agd_hse");
      await expect(
        page.getByText(/Este perfil no está disponible/),
      ).toBeVisible();
      await expect(board).toHaveCount(0);
      await page.goto("/app/perfiles/comprador");
      await expect(page).toHaveURL(/\/app\/compras$/);
      await expect(board).toBeVisible();
    }
    if (code === "agd_hse") {
      await expect(
        page.getByRole("heading", { name: "Inspección de mercancía" }),
      ).toBeVisible();
      await page
        .getByLabel("Resumen", { exact: true })
        .fill("Derrame en muelle norte");
      await page
        .getByRole("button", { name: "Registrar incidente", exact: true })
        .click();
      await expect(
        board.getByRole("row").filter({ hasText: "Derrame en muelle norte" }),
      ).toBeVisible();
      await board.getByRole("button", { name: /abierto/i }).click();
      await board.getByRole("searchbox").fill("sin coincidencias");
      await expect(
        board.getByText("Ningún registro coincide con los filtros."),
      ).toBeVisible();
      await board.getByRole("button", { name: "Limpiar filtros" }).click();
      await expect(
        board.getByRole("row").filter({ hasText: "Derrame en muelle norte" }),
      ).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}
