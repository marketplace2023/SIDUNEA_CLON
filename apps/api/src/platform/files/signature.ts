import { open } from "node:fs/promises";
import { fileTypeFromFile } from "file-type";
import { AppError } from "../http/app-error.js";

const allowed = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "application/xml",
  "text/xml",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export async function mimeOf(path: string) {
  const type = await fileTypeFromFile(path, {
    maxBufferSize: 2 * 1024 * 1024,
  }).catch(() => undefined);
  if (type && allowed.has(type.mime))
    return type.mime === "text/xml" ? "application/xml" : type.mime;
  if (!type) {
    const head = Buffer.alloc(1024);
    const file = await open(path, "r");
    try {
      const { bytesRead } = await file.read(head, 0, head.length, 0);
      if (/^\s*<\?xml[\s?]/.test(head.subarray(0, bytesRead).toString("utf8")))
        return "application/xml";
    } finally {
      await file.close();
    }
  }
  throw new AppError(422, "UNSUPPORTED_FILE");
}
