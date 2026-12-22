import { createHash } from "node:crypto";
import { Client } from "pg";

// Planning a query under row-level security often costs more than running it.
// Naming the statement lets PostgreSQL keep the plan for each connection.
const maxStatements = 300;

type QueryConfig = { text: string; name?: string };
type Query = (config: unknown, values?: unknown, callback?: unknown) => unknown;

const isUnnamed = (config: unknown): config is QueryConfig =>
  typeof config === "object" &&
  config !== null &&
  "text" in config &&
  typeof config.text === "string" &&
  !("name" in config && config.name) &&
  !("submit" in config);

export class PreparedClient extends Client {
  private readonly names = new Map<string, string>();

  override query: Client["query"] = ((
    config: unknown,
    values?: unknown,
    callback?: unknown,
  ) => {
    const run = Client.prototype.query as unknown as Query;
    const name =
      isUnnamed(config) && Array.isArray(values) && values.length
        ? this.statementName(config.text)
        : undefined;
    return run.call(
      this,
      name ? { ...(config as QueryConfig), name } : config,
      values,
      callback,
    );
  }) as unknown as Client["query"];

  // Queries with a variable number of parameters must not grow this list forever.
  private statementName(text: string) {
    const known = this.names.get(text);
    if (known || this.names.size >= maxStatements) return known;
    const name =
      "agd_" + createHash("sha256").update(text).digest("hex").slice(0, 32);
    this.names.set(text, name);
    return name;
  }
}
