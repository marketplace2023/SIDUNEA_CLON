import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  createDocumentGrant,
  grantResult,
} from "@repo/contracts/identity/grants";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { activeOrganization, assertVersion } from "../../identity/index.js";
const fields = sql`id,organization_id as "organizationId",grantee_org_id as "granteeOrgId",
  resource_type as "resourceType",resource_id as "resourceId",scope,source_type as "sourceType",
  reason,valid_until as "validUntil",revoked_at as "revokedAt",row_version as "rowVersion"`;
function iso(value: unknown) {
  return value instanceof Date
    ? value.toISOString()
    : new Date(String(value)).toISOString();
}
function serialize(row: Record<string, unknown>) {
  return grantResult.parse({
    ...row,
    validUntil: iso(row.validUntil),
    revokedAt: row.revokedAt ? iso(row.revokedAt) : null,
  });
}

@Injectable()
export class DocumentGrants {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  list(ctx: SessionContext) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () =>
      (
        await this.db.tx().execute(sql`
      select ${fields} from core.access_grants where organization_id=${org} and resource_type='document'
      order by valid_from desc,id desc limit 200
    `)
      ).rows.map(serialize),
    );
  }

  create(ctx: SessionContext, body: z.output<typeof createDocumentGrant>) {
    const org = activeOrganization(ctx);
    const limit = (body.sourceType === "soporte" ? 30 : 365) * 86_400_000;
    const expiry = Date.parse(body.validUntil),
      now = Date.now();
    if (expiry <= now || expiry > now + limit)
      throw new AppError(422, "VALIDITY_REQUIRED");
    if (body.granteeOrgId === org) throw new AppError(422, "RULE_VIOLATION");
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const mine = await tx.execute(sql`
        select id from docs.documents where id=${body.resourceId} and organization_id=${org} for update
      `);
      if (!mine.rowCount) throw new AppError(404, "NOT_FOUND");
      const dest = await tx.execute(
        sql`select id from core.organization_directory where id=${body.granteeOrgId}`,
      );
      if (!dest.rowCount) throw new AppError(404, "NOT_FOUND");
      const inserted = await tx.execute(sql`
        insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,valid_until)
        values(${org},${body.granteeOrgId},'document',${body.resourceId},${body.scope},${body.reason},${body.sourceType},${body.validUntil})
        returning ${fields}
      `);
      const grant = serialize(inserted.rows[0] ?? {});
      await this.audit.record(ctx, {
        action: "document.grant.create",
        entityType: "access_grant",
        entityId: grant.id,
        result: "ok",
      });
      return grant;
    });
  }

  revoke(ctx: SessionContext, id: string, version: number) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const row = (
        await tx.execute<{
          rowVersion: number;
          revoked_at: unknown;
          source_type: string;
        }>(sql`
        select row_version as "rowVersion",revoked_at,source_type from core.access_grants
        where id=${id} and organization_id=${org} and resource_type='document' for update
      `)
      ).rows[0];
      if (!row) throw new AppError(404, "NOT_FOUND");
      assertVersion(row, version);
      if (row.source_type === "revision" || row.revoked_at)
        throw new AppError(409, "INVALID_STATE");
      await tx.execute(sql`update core.access_grants set revoked_at=clock_timestamp(),revoked_by=${ctx.userId},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`);
      await this.audit.record(ctx, {
        action: "document.grant.revoke",
        entityType: "access_grant",
        entityId: id,
        result: "ok",
      });
    });
  }
}
