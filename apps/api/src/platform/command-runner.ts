import { Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { AuditWriter, type CommandContext } from "./audit/audit-writer.js";
import type { AuditChanges } from "./audit/redact.js";
import { Database } from "./db/database.js";
import { AppError } from "./http/app-error.js";
import { toProblem } from "./http/problem.filter.js";

interface Command {
  action: string;
  entityType: string;
  entityId?: string;
  idempotencyKey?: string;
  requestHash?: string;
}

export interface CommandResult<T> {
  status: number;
  body: T;
  entityId?: string;
  changes?: AuditChanges;
}

@Injectable()
export class CommandRunner {
  private readonly logger = new Logger(CommandRunner.name);

  constructor(
    private readonly database: Database,
    private readonly audit: AuditWriter,
  ) {}

  async replay<T>(
    context: CommandContext,
    command: Command,
  ): Promise<CommandResult<T> | undefined> {
    return this.database.run(context, async () => {
      const matches = await this.database.tx().execute<{
        request_hash: string;
        response_status: number | null;
        response_body: T;
      }>(sql`
        select request_hash, response_status, response_body from ops.idempotency_keys
        where organization_id=${context.orgId} and operation=${command.action} and key=${command.idempotencyKey}
          and expires_at>clock_timestamp()
      `);
      const prior = matches.rows[0];
      if (!prior) return undefined;
      if (prior.request_hash !== command.requestHash)
        throw new AppError(409, "IDEMPOTENCY_MISMATCH");
      if (prior.response_status === null)
        throw new AppError(409, "IN_PROGRESS");
      return { status: prior.response_status, body: prior.response_body };
    });
  }

  async run<T>(
    context: CommandContext,
    command: Command,
    work: () => Promise<CommandResult<T>>,
  ) {
    try {
      return await this.database.run(context, async () => {
        const prior = command.idempotencyKey
          ? await this.reserve<T>(context, command)
          : undefined;
        if (prior) return prior;
        const response = await work();
        await this.audit.record(context, {
          ...command,
          entityId: response.entityId ?? command.entityId,
          result: response.status < 400 ? "ok" : "denegado",
          changes: response.changes,
        });
        if (command.idempotencyKey) {
          await this.database.tx().execute(sql`
            update ops.idempotency_keys set response_status=${response.status}, response_body=${JSON.stringify(response.body ?? null)}::jsonb
            where organization_id=${context.orgId} and operation=${command.action} and key=${command.idempotencyKey}
          `);
        }
        return response;
      });
    } catch (error) {
      const problem = toProblem(error, context.traceId);
      try {
        await this.database.run(context, () =>
          this.audit.record(context, {
            ...command,
            result: problem.status < 500 ? "denegado" : "error",
            reason: problem.code,
          }),
        );
      } catch {
        this.logger.error({
          traceId: context.traceId,
          message: "No se pudo registrar el fallo del comando.",
        });
      }
      throw error;
    }
  }

  private async reserve<T>(
    context: CommandContext,
    command: Command,
  ): Promise<CommandResult<T> | undefined> {
    if (
      !context.orgId ||
      !command.requestHash ||
      !/^[0-9a-f]{64}$/.test(command.requestHash)
    ) {
      throw new AppError(
        400,
        "VALIDATION",
        "Falta el contexto o el hash de idempotencia.",
      );
    }
    const tx = this.database.tx();
    const scope = sql`organization_id=${context.orgId} and operation=${command.action} and key=${command.idempotencyKey}`;
    await tx.execute(
      sql`delete from ops.idempotency_keys where ${scope} and expires_at <= clock_timestamp()`,
    );
    const inserted = await tx.execute(sql`
      insert into ops.idempotency_keys(organization_id, operation, key, request_hash, expires_at)
      values (${context.orgId}, ${command.action}, ${command.idempotencyKey}, ${command.requestHash},
        clock_timestamp() + interval '7 days') on conflict do nothing returning key
    `);
    if (inserted.rowCount) return undefined;
    const matches = await tx.execute<{
      request_hash: string;
      response_status: number | null;
      response_body: T;
    }>(sql`
      select request_hash, response_status, response_body from ops.idempotency_keys where ${scope} for update
    `);
    const existing = matches.rows[0];
    if (!existing) throw new AppError(409, "IN_PROGRESS");
    if (existing.request_hash !== command.requestHash)
      throw new AppError(409, "IDEMPOTENCY_MISMATCH");
    if (existing.response_status === null)
      throw new AppError(409, "IN_PROGRESS");
    return { status: existing.response_status, body: existing.response_body };
  }
}
