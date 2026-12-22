import { createHmac } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export const password = "Recorrido de prueba AGD 24!";

function authenticatorCode(secret: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = Array.from(secret, (symbol) =>
    alphabet.indexOf(symbol).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    (bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)),
  );
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(count).digest();
  const offset = hash[hash.length - 1]! & 0xf;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(
    6,
    "0",
  );
}

export async function signIn(page: Page, login: string, requiresMfa: boolean) {
  await page.goto("/conectarse");
  await page.getByLabel("Usuario", { exact: true }).fill(login);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  if (requiresMfa) await enroll(page);
  await expect(
    page.getByRole("navigation", { name: "Espacio de trabajo" }),
  ).toBeVisible({ timeout: 20_000 });
}

export async function enroll(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Configurar segundo factor" }),
  ).toBeVisible();
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  const setup = page.waitForResponse(
    (response) =>
      response.url().endsWith("/v1/auth/mfa/setup") && response.ok(),
  );
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  const { secret } = await (await setup).json();
  await page
    .getByLabel("Código de seis dígitos")
    .fill(authenticatorCode(secret));
  await page.getByRole("button", { name: "Continuar", exact: true }).click();
  await page.getByRole("button", { name: "Ya guardé mis códigos" }).click();
}

export async function createOrganization(
  page: Page,
  label: string,
  taxId: string,
) {
  await page.goto("/app/overview");
  await page.getByLabel("Razón social").fill(label);
  await page.getByLabel("Nombre comercial").fill(label);
  await page.getByLabel("RIF", { exact: true }).fill(taxId);
  await page.getByRole("button", { name: "Crear organización" }).click();
  const organization = page.getByRole("heading", {
    name: "Organización",
    exact: true,
  });
  const mfa = page.getByRole("heading", { name: "Configurar segundo factor" });
  await expect(organization.or(mfa)).toBeVisible();
  if (await mfa.isVisible()) await enroll(page);
  await expect(organization).toBeVisible();
}

export async function upload(page: Page, type: string, title: string) {
  await page.goto("/app/documentos");
  await page.getByLabel("Tipo documental").selectOption(type);
  await page.getByLabel("Título", { exact: true }).fill(title);
  await page.getByLabel("Emisor", { exact: true }).fill("Emisor de prueba");
  await page.getByLabel("Fecha de vencimiento").fill("2070-01-01");
  await page.getByLabel("Archivo (máximo 25 MB)").setInputFiles({
    name: "evidencia.pdf",
    mimeType: "application/pdf",
    buffer: pdf(title),
  });
  await page.getByRole("button", { name: "Cargar documento" }).click();
  await page.getByRole("link", { name: "Abrir documento" }).click();
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
}

export function pdf(text: string) {
  return Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);
}
