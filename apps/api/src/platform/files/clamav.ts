import { createConnection } from "node:net";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

export type ScanResult = "clean" | "infected" | "unavailable";

const queueWaitMs = 10_000;

export class ClamAv {
  private active = 0;
  private readonly waiting: ((admitted: boolean) => void)[] = [];

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly maxScans = 4,
  ) {}

  ping(): Promise<boolean> {
    return new Promise((resolve) => {
      const client = createConnection({ host: this.host, port: this.port });
      let reply = "";
      function finish(result: boolean) {
        clearTimeout(timeout);
        client.destroy();
        resolve(result);
      }
      const timeout = setTimeout(() => finish(false), 2000);
      client.once("connect", () => client.write("zPING\0"));
      client.on("data", (chunk: Buffer) => {
        reply += chunk.toString("ascii");
        if (reply.length > 32 || reply.includes("\0")) {
          finish(reply === "PONG\0");
        }
      });
      client.once("error", () => finish(false));
      client.once("close", () => finish(false));
    });
  }

  // clamd keeps scanning after a client gives up, so excess files wait here.
  async scan(path: string): Promise<ScanResult> {
    if (!(await this.admit())) return "unavailable";
    try {
      return await this.stream(path);
    } finally {
      const next = this.waiting.shift();
      if (next) next(true);
      else this.active -= 1;
    }
  }

  private admit(): Promise<boolean> {
    if (this.active < this.maxScans) {
      this.active += 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const enter = (admitted: boolean) => {
        clearTimeout(timeout);
        resolve(admitted);
      };
      const timeout = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(enter), 1);
        enter(false);
      }, queueWaitMs);
      this.waiting.push(enter);
    });
  }

  private stream(path: string): Promise<ScanResult> {
    return new Promise((resolve) => {
      const client = createConnection({ host: this.host, port: this.port });
      let reply = "";
      let done = false;
      function finish(value: ScanResult) {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        client.destroy();
        resolve(value);
      }
      const timeout = setTimeout(() => finish("unavailable"), 8000);
      client.once("error", () => finish("unavailable"));
      client.once("close", () => finish("unavailable"));
      client.on("data", (chunk: Buffer) => {
        reply += chunk.toString("ascii");
        if (reply.length > 1024) return finish("unavailable");
        if (!reply.endsWith("\0")) return;
        if (reply === "stream: OK\0") finish("clean");
        else if (reply.startsWith("stream: ") && reply.endsWith(" FOUND\0"))
          finish("infected");
        else finish("unavailable");
      });
      async function* chunks() {
        yield Buffer.from("zINSTREAM\0");
        for await (const chunk of createReadStream(path, {
          highWaterMark: 65536,
        })) {
          const body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          const header = Buffer.alloc(4);
          header.writeUInt32BE(body.length);
          yield header;
          yield body;
        }
        yield Buffer.alloc(4);
      }
      client.once("connect", () => {
        void pipeline(chunks(), client, { end: false }).catch(() =>
          finish("unavailable"),
        );
      });
    });
  }
}
