import { sql } from "drizzle-orm";
import { AppError } from "../../../platform/http/app-error.js";
import { money } from "../domain/amounts.js";

export function asMoney(cents: bigint) {
  try {
    return money(cents);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new AppError(
      422,
      "AMOUNT_OUT_OF_RANGE",
      "El importe supera el máximo permitido.",
    );
  }
}
export const isoTime = (column: ReturnType<typeof sql>) =>
  sql`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
export function purchasePage<T>(
  rows: { id: string }[],
  limit: number,
  parse: (row: unknown) => T,
) {
  const items = rows.slice(0, limit);
  return {
    items: items.map(parse),
    nextCursor: rows.length > limit ? items.at(-1)!.id : null,
  };
}
