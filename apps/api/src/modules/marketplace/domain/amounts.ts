import type { z } from "zod";
import type { chargeBasis } from "@repo/contracts/market/catalog";

export function decimalInteger(value: string, scale: number): bigint {
  const [whole = "0", decimals = ""] = value.split(".");
  return BigInt(whole + decimals.padEnd(scale, "0"));
}

export function inCents(
  basis: z.output<typeof chargeBasis>,
  quantity: string,
  days: number | null,
  price: string,
) {
  const units = basis === "servicio" ? 10_000n : decimalInteger(quantity, 4);
  const duration = basis === "unidad_dia" ? BigInt(days ?? 0) : 1n;
  return (
    (units * duration * decimalInteger(price, 6) + 50_000_000n) / 100_000_000n
  );
}

export function money(cents: bigint): string {
  if (cents >= 10n ** 18n)
    throw new RangeError("Monto fuera del rango del pedido.");
  return (
    (cents / 100n).toString() + "." + (cents % 100n).toString().padStart(2, "0")
  );
}
