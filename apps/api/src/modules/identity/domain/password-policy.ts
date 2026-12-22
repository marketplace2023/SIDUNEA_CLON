import { readFileSync } from "node:fs";
import { hash, verify } from "@node-rs/argon2";
import { AppError } from "../../../platform/http/app-error.js";
import { sha256 } from "../../../platform/crypto.js";

const blocklist = new Set(
  readFileSync(
    new URL("../../../../assets/common-passwords.sha256", import.meta.url),
    "utf8",
  )
    .trim()
    .split(/\r?\n/),
);
const argonSettings = { memoryCost: 65536, timeCost: 3, parallelism: 1 };
export const normalizePassword = (password: string) =>
  password.normalize("NFKC");
export const createPasswordHash = (password: string) =>
  hash(normalizePassword(password), argonSettings);
const dummy = createPasswordHash("AGD internal authentication timing sample");

export function checkNewPassword(login: string, input: string) {
  const password = normalizePassword(input);
  const folded = password.toLowerCase();
  const length = [...password].length;
  if (
    length < 12 ||
    length > 128 ||
    folded.includes(login.toLowerCase()) ||
    blocklist.has(sha256(folded))
  ) {
    throw new AppError(422, "WEAK_PASSWORD");
  }
}

export async function matchesPassword(
  stored: string | undefined,
  password: string,
) {
  const validHash = stored?.startsWith("$argon2id$") ? stored : undefined;
  const matches = await verify(
    validHash ?? (await dummy),
    normalizePassword(password),
  );
  return Boolean(validHash && matches);
}
