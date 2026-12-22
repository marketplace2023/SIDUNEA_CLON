import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (value: Buffer | string) =>
  createHash("sha256").update(value).digest("hex");

export function encrypt(key: Buffer, input: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(input), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

export function decrypt(key: Buffer, input: Buffer): Buffer {
  if (input.length < 28) throw new Error("INVALID_ENCRYPTED_VALUE");
  const decipher = createDecipheriv("aes-256-gcm", key, input.subarray(0, 12));
  decipher.setAuthTag(input.subarray(12, 28));
  return Buffer.concat([decipher.update(input.subarray(28)), decipher.final()]);
}
