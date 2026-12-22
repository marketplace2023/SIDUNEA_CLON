import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import type { reviewOrganization } from "@repo/contracts/documents/organization-review";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  OrganizationReviewService,
  activeOrganization,
  assertVersion,
} from "../../identity/index.js";

@Injectable()
export class OrganizationVerification {
  constructor(
    private readonly db: Database,
    private readonly identity: OrganizationReviewService,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  queue(ctx: SessionContext, status: string) {
    return this.db.run(ctx, async () => {
      const organizations = await this.identity.queue(status);
      return Promise.all(
        organizations.map(async (row) => {
          if (typeof row.rifVersionId !== "string") return row;
          const evidence = await this.db.tx().execute<{
            documentId: string;
            evidenceRowVersion: number;
          }>(sql`
          select document_id as "documentId", row_version as "evidenceRowVersion"
          from docs.document_versions where id=${row.rifVersionId}
        `);
          return { ...row, ...evidence.rows[0] };
        }),
      );
    });
  }

  submit(ctx: SessionContext, version: number, rifVersionId: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const state = await this.identity.lock(org, version);
      const platform = await this.identity.platformId();
      if (state.status === "en_revision") {
        if (await this.identity.hasActiveReview(org, platform, org))
          throw new AppError(409, "INVALID_STATE");
      } else if (state.status !== "borrador" && state.status !== "observada")
        throw new AppError(409, "INVALID_STATE");
      const evidence = await this.lockEvidence(org, rifVersionId);
      if (!evidence) throw new AppError(422, "RIF_REQUIRED");
      await this.identity.closeReview(org, org, ctx.userId);
      await this.identity.openReview(org, platform, org, evidence.document_id);
      const updated = await this.identity.submit(org, ctx.userId, rifVersionId);
      await this.emitAudit(
        ctx,
        org,
        "identity.organization.submitted",
        rifVersionId,
      );
      return updated;
    });
  }

  review(
    ctx: SessionContext,
    org: string,
    version: number,
    body: z.output<typeof reviewOrganization>,
  ) {
    const platform = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const state = await this.identity.lock(org, version);
      if (
        state.status !== "en_revision" ||
        state.submitted_rif_version_id !== body.rifVersionId
      )
        throw new AppError(409, "INVALID_STATE");
      if (state.submitted_by === ctx.userId)
        throw new AppError(422, "SAME_PERSON");
      const evidence = await this.lockEvidence(org, body.rifVersionId);
      if (
        !evidence ||
        !(await this.identity.hasActiveReview(
          org,
          platform,
          org,
          evidence.document_id,
        ))
      ) {
        throw new AppError(409, "INVALID_STATE");
      }
      assertVersion(evidence, body.evidenceRowVersion);
      if (evidence.uploaded_by === ctx.userId)
        throw new AppError(422, "SAME_PERSON");
      const tx = this.db.tx();
      const status = body.result === "verificada" ? "aprobado" : "observado";
      await tx.execute(sql`
        insert into docs.evidence_reviews(organization_id,document_version_id,document_id,uploaded_by,reviewer_id,result,reason)
        values(${org},${body.rifVersionId},${evidence.document_id},${evidence.uploaded_by},${ctx.userId},${status},${body.reason ?? null})
      `);
      await tx.execute(sql`update docs.document_versions set status=${status},status_reason=${body.reason ?? null},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${body.rifVersionId}`);
      if (status === "aprobado")
        await tx.execute(sql`update docs.documents set current_version_id=${body.rifVersionId},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${evidence.document_id}`);
      const updated = await this.identity.setStatus(
        org,
        ctx.userId,
        body.result,
        body.reason,
      );
      await this.identity.closeReview(org, org, ctx.userId);
      await this.emitAudit(
        ctx,
        org,
        "identity.organization.reviewed",
        body.rifVersionId,
        body.reason,
      );
      return updated;
    });
  }

  change(
    ctx: SessionContext,
    org: string,
    version: number,
    action: "suspend" | "reactivate",
    reason: string,
  ) {
    return this.db.run(ctx, async () => {
      const state = await this.identity.lock(org, version);
      if (state.status !== (action === "suspend" ? "verificada" : "suspendida"))
        throw new AppError(409, "INVALID_STATE");
      const updated = await this.identity.setStatus(
        org,
        ctx.userId,
        action === "suspend" ? "suspendida" : "verificada",
        reason,
      );
      await this.emitAudit(
        ctx,
        org,
        "identity.organization." +
          (action === "suspend" ? "suspended" : "reactivated"),
        undefined,
        reason,
      );
      return updated;
    });
  }

  private async lockEvidence(org: string, versionId: string) {
    const result = await this.db.tx().execute<{
      document_id: string;
      uploaded_by: string;
      rowVersion: number;
    }>(sql`
      select v.document_id,v.uploaded_by,v.row_version as "rowVersion"
      from docs.document_versions v join docs.documents d on d.id=v.document_id
      where v.id=${versionId} and v.organization_id=${org} and d.organization_id=${org}
        and v.status='en_revision' and d.type_code='AGD-SEN-DOC-INF-001'
        and exists(select 1 from docs.document_links l where l.document_id=d.id and l.organization_id=${org}
        and l.entity_type='organization' and l.entity_id=${org} and l.purpose='rif')
      for update of v,d
    `);
    return result.rows[0];
  }

  private async emitAudit(
    ctx: SessionContext,
    org: string,
    name: string,
    rifVersionId?: string,
    reason?: string,
  ) {
    await this.audit.record(
      { ...ctx, orgId: org },
      {
        action: name,
        entityType: "organization",
        entityId: org,
        result: "ok",
        reason,
      },
    );
    await this.outbox.emit({
      name,
      version: 1,
      organizationId: org,
      aggregateType: "organization",
      aggregateId: org,
      payload: {
        organizationId: org,
        ...(rifVersionId ? { rifVersionId } : {}),
      },
    });
  }
}
