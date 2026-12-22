import { Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { AuditWriter } from "../audit/audit-writer.js";
import { Database } from "../db/database.js";
import { Outbox } from "../events/outbox.js";
import { AppError } from "./app-error.js";
import type { SessionContext } from "./request-context.js";

const tables = {
  recinto: "core.recintos",
  org_authorization: "core.org_authorizations",
  document: "docs.documents",
  document_version: "docs.document_versions",
  incident: "ops.incident_reports",
} as const;

export class ResourceNotFound extends AppError {
  constructor(
    readonly resource: keyof typeof tables,
    readonly id: string,
  ) {
    super(404, "NOT_FOUND");
  }
}

@Injectable()
export class CrossAccessDetector {
  private readonly logger = new Logger(CrossAccessDetector.name);

  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  async record(ctx: SessionContext | undefined, missing: unknown) {
    if (
      !(missing instanceof ResourceNotFound) ||
      ctx?.mode !== "tenant" ||
      !ctx.orgId
    )
      return;
    try {
      await this.db.run(ctx, async () => {
        const result = await this.db.tx().execute<{ owner: string | null }>(sql`
          select core.owner_of(${tables[missing.resource]}::regclass,${missing.id}) as owner
        `);
        const owner = result.rows[0]?.owner;
        if (!owner || owner === ctx.orgId) return;
        await this.audit.record(
          { ...ctx, orgId: owner },
          {
            action: "acceso_ajeno",
            entityType: missing.resource,
            entityId: missing.id,
            result: "denegado",
          },
        );
        await this.outbox.emit({
          name: "identity.cross_access.detected",
          version: 1,
          organizationId: owner,
          aggregateType: "session",
          aggregateId: ctx.sessionId,
          payload: { resource: missing.resource, resourceId: missing.id },
        });
      });
    } catch (error) {
      this.logger.error({
        traceId: ctx.traceId,
        error: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }
}
