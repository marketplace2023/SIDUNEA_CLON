import { AppError } from "./app-error.js";

export function ifMatch(header: string | undefined) {
  if (!header) throw new AppError(428, "IF_MATCH_REQUIRED");
  if (!/^"[1-9]\d{0,9}"$/.test(header)) throw new AppError(400, "VALIDATION");
  const version = Number(header.slice(1, -1));
  if (version > 2147483647) throw new AppError(400, "VALIDATION");
  return version;
}
