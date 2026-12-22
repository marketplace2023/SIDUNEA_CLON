import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import {
  copyFile,
  link,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute, sep } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { AppError } from "../http/app-error.js";

export const FILE_LIMIT = 25 * 1024 * 1024;
export type StagedFile = {
  path: string;
  reference: string;
  hash: string;
  bytes: number;
};

export class FileStore {
  private readonly root: string;

  private readonly backup?: string;

  constructor(root: string, backup?: string) {
    this.root = resolve(root);
    if (backup) {
      this.backup = resolve(backup);
      for (const path of [
        relative(this.root, this.backup),
        relative(this.backup, this.root),
      ]) {
        if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep))
          throw new Error("OVERLAPPING_FILE_STORES");
      }
    }
  }

  async stage(stream: Readable): Promise<StagedFile> {
    const reference = "tmp/" + randomUUID();
    const path = this.location(reference);
    const hash = createHash("sha256");
    let bytes = 0;
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;
        if (bytes > FILE_LIMIT)
          return callback(new AppError(413, "FILE_TOO_LARGE"));
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    try {
      await pipeline(
        stream,
        meter,
        createWriteStream(path, { flags: "wx", mode: 0o600 }),
      );
      if (!bytes) throw new AppError(422, "UNSUPPORTED_FILE");
      return { reference, path, hash: hash.digest("hex"), bytes };
    } catch (error) {
      await this.remove(reference);
      throw error;
    }
  }

  target(file: StagedFile, quarantined: boolean) {
    const uid = file.reference.slice(4);
    return quarantined
      ? "cuarentena/" + uid
      : "originales/" +
          new Date().toISOString().slice(0, 7).replace("-", "/") +
          "/" +
          file.hash +
          "-" +
          uid;
  }

  async promote(file: StagedFile, target: string) {
    const filename = this.location(target);
    await mkdir(dirname(filename), { recursive: true, mode: 0o700 });
    await this.mirror(file.path, target, file.hash);
    await rename(file.path, filename);
  }

  storedPath(reference: string) {
    const path = this.location(reference);
    return this.backup && !reference.startsWith("tmp/") && !existsSync(path)
      ? join(this.backup, reference)
      : path;
  }

  private async mirror(source: string, reference: string, hash: string) {
    if (!this.backup) return;
    const destination = join(this.backup, reference);
    const temp = destination + "." + randomUUID() + ".part";
    await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
    try {
      await copyFile(source, temp, constants.COPYFILE_EXCL);
      if (!(await this.matches(temp, hash)))
        throw new Error("BACKUP_HASH_MISMATCH");
      // Publish atomically without replacing an immutable object.
      await link(temp, destination);
    } finally {
      await rm(temp, { force: true });
    }
  }

  async remove(reference: string) {
    await rm(this.location(reference), { force: true });
  }

  async verify(reference: string, expectedHash: string) {
    try {
      return await this.matches(this.storedPath(reference), expectedHash);
    } catch {
      return false;
    }
  }

  private async matches(path: string, expectedHash: string) {
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(path)) digest.update(chunk);
    return digest.digest("hex") === expectedHash;
  }

  stream(reference: string) {
    return createReadStream(this.storedPath(reference));
  }

  async copyToOriginal(reference: string, hash: string) {
    const target =
      "originales/" +
      new Date().toISOString().slice(0, 7).replace("-", "/") +
      "/" +
      hash +
      "-" +
      randomUUID();
    const filename = this.location(target);
    await mkdir(dirname(filename), { recursive: true, mode: 0o700 });
    const source = this.storedPath(reference);
    await this.mirror(source, target, hash);
    await copyFile(source, filename, constants.COPYFILE_EXCL);
    return target;
  }

  async staleFiles(cutoff: Date) {
    const result: string[] = [];
    const directories = ["tmp", "cuarentena", "originales"];
    while (directories.length) {
      const directory = directories.pop()!;
      const entries = await readdir(join(this.root, ...directory.split("/")), {
        withFileTypes: true,
      }).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      for (const entry of entries) {
        const path = directory + "/" + entry.name;
        if (entry.isDirectory() && /^originales\/\d{4}(?:\/\d{2})?$/.test(path))
          directories.push(path);
        if (!entry.isFile()) continue;
        let location: string;
        try {
          location = this.location(path);
        } catch {
          continue;
        }
        const metadata = await stat(location).catch((error) => {
          if (error.code === "ENOENT") return undefined;
          throw error;
        });
        if (metadata && metadata.mtime < cutoff) result.push(path);
      }
    }
    return result;
  }

  private location(reference: string) {
    const key = "[a-f0-9-]{36}";
    const allowed = new RegExp(
      "^((tmp|cuarentena)/" +
        key +
        "|originales/\\d{4}/\\d{2}/[a-f0-9]{64}-" +
        key +
        ")$",
    );
    if (!allowed.test(reference)) throw new Error("INVALID_FILE_REFERENCE");
    return join(this.root, ...reference.split("/"));
  }
}
