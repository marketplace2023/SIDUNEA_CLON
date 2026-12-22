import { type SQL } from "drizzle-orm";
import { AppError } from "../http/app-error.js";
import type { Database } from "./database.js";
type Saved = { id: string; status: string };
export class CommandQueries {
  constructor(protected readonly db: Database) {}
  async rows<T extends Record<string, unknown> = Saved>(q: SQL) {
    return (await this.db.tx().execute<T>(q)).rows;
  }
  async one<T extends Record<string, unknown> = Saved>(
    q: SQL,
    detail?: string,
  ) {
    const [item] = await this.rows<T>(q);
    if (!item) {
      if (detail) throw new AppError(422, "INVALID_STATE", detail);
      throw new AppError(404, "NOT_FOUND");
    }
    return item;
  }
}
