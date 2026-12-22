import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Injectable, Logger } from "@nestjs/common";
import { Pool } from "pg";
import { PreparedClient } from "./prepared-client.js";
import type { ContextSwitch } from "./context-switches.js";
import { databaseErrorCode } from "../http/problem.filter.js";

export type AccessMode = "public" | "auth" | "tenant" | "platform" | "worker";
export type DbContext = { mode: AccessMode; orgId?: string; userId?: string };
type Tx = Parameters<
  Parameters<ReturnType<typeof drizzle>["transaction"]>[0]
>[0];
type Scope = { context: DbContext; tx: Tx };

async function applyContext(tx: Tx, context: DbContext) {
  await tx.execute(sql`select set_config('app.mode', ${context.mode}, true),
    set_config('app.org_id', ${context.orgId ?? ""}, true),
    set_config('app.user_id', ${context.userId ?? ""}, true)`);
}

@Injectable()
export class Database {
  private readonly logger = new Logger(Database.name);
  private readonly scope = new AsyncLocalStorage<Scope>();
  private readonly pool: Pool;
  private readonly db;

  constructor(connectionString: string, max = 20) {
    this.pool = new Pool({
      Client: PreparedClient,
      connectionString,
      max,
      connectionTimeoutMillis: 5000,
    });
    this.pool.on("error", (error) => this.logger.error(error.name));
    this.db = drizzle(this.pool);
  }

  async ping(): Promise<boolean> {
    try {
      const query = { text: "select 1", query_timeout: 2000 };
      await this.pool.query(query);
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }

  async run<T>(
    context: DbContext,
    work: () => Promise<T>,
    repeatable = false,
  ): Promise<T> {
    if (this.scope.getStore()) throw new Error("NESTED_TRANSACTION");
    for (const interval of [50, 200, null]) {
      try {
        return await this.db.transaction(
          async (tx) => {
            await applyContext(tx, context);
            return this.scope.run({ context, tx }, work);
          },
          repeatable ? { isolationLevel: "repeatable read" } : undefined,
        );
      } catch (error) {
        const code = databaseErrorCode(error);
        if (interval === null || (code !== "40001" && code !== "40P01"))
          throw error;
        await delay(interval);
      }
    }
    throw new Error("UNREACHABLE_TRANSACTION_STATE");
  }

  tx(): Tx {
    return this.current().tx;
  }

  // Used by the outbox dispatcher to commit a consumer independently of the delivery lock.
  runIndependent<T>(
    context: DbContext,
    work: () => Promise<T>,
    repeatable = false,
  ) {
    return this.scope.exit(() => this.run(context, work, repeatable));
  }

  withOrganization<T>(
    orgId: string,
    reason: ContextSwitch,
    work: () => Promise<T>,
  ) {
    return this.withContext(
      { ...this.current().context, mode: "tenant", orgId },
      reason,
      work,
    );
  }

  withMode<T>(mode: AccessMode, reason: ContextSwitch, work: () => Promise<T>) {
    return this.withContext({ ...this.current().context, mode }, reason, work);
  }

  private current(): Scope {
    const current = this.scope.getStore();
    if (!current) throw new Error("NO_TRANSACTION");
    return current;
  }

  private async withContext<T>(
    context: DbContext,
    reason: ContextSwitch,
    work: () => Promise<T>,
  ) {
    const active = this.current();
    this.logger.debug({
      message: "Cambio de contexto de base",
      reason,
      mode: context.mode,
    });
    return active.tx.transaction(async (tx) => {
      await applyContext(tx, context);
      const result = await this.scope.run({ context, tx }, work);
      await applyContext(tx, active.context);
      return result;
    });
  }
}
