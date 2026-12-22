import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { DbContext } from "../db/database.js";
import { Database } from "../db/database.js";
import { redact, type AuditChanges } from "./redact.js";

export interface CommandContext extends DbContext {
  traceId: string;
  sessionId?: string;
  recintoId?: string;
  ip?: string;
}
export interface AuditEvent {
  action: string;
  entityType: string;
  entityId?: string;
  result: "ok" | "denegado" | "error";
  reason?: string;
  changes?: AuditChanges;
}

@Injectable()
export class AuditWriter {
  constructor(private readonly database: Database) {}

  async record(context: CommandContext, event: AuditEvent) {
    const changes = event.changes
      ? JSON.stringify(redact(event.changes))
      : null;
    await this.database.tx().execute(sql`
      insert into ops.audit_events(organization_id, user_id, session_id, recinto_id,
        action, entity_type, entity_id, result, reason, changes, access_mode, ip, trace_id)
      values (${context.orgId ?? null}, ${context.userId ?? null}, ${context.sessionId ?? null},
        ${context.recintoId ?? null}, ${event.action}, ${event.entityType}, ${event.entityId ?? null},
        ${event.result}, ${event.reason ?? null}, ${changes}::jsonb, ${context.mode},
        ${context.ip ?? null}::inet, ${context.traceId})
    `);
  }
}
