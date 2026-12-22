import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type {
  authorizationBody,
  authorizationDecision,
  authorizationQuery,
} from "@repo/contracts/documents/authorizations";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import { ResourceNotFound } from "../../../platform/http/not-found.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  AuthorizationRecords,
  OrganizationReviewService,
  activeOrganization,
  assertVersion,
} from "../../identity/index.js";

@Injectable()
export class AuthorizationVerification {
  constructor(
    private readonly db: Database,
    private readonly records: AuthorizationRecords,
    private readonly grants: OrganizationReviewService,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  list(
    ctx: SessionContext,
    query: z.output<typeof authorizationQuery>,
    platform = false,
  ) {
    const cursor = query.cursor ? z.uuid().safeParse(query.cursor) : undefined;
    if (cursor && !cursor.success) throw new AppError(400, "VALIDATION");
    return this.db.run(ctx, async () => {
      const rows = await this.records.list(
        platform ? null : activeOrganization(ctx),
        platform ? null : (ctx.recintoId ?? null),
        query.status ?? (platform ? "pendiente" : null),
        cursor?.data ?? null,
        query.limit + 1,
      );
      const items = rows.slice(0, query.limit);
      const evidenceIds = items.flatMap((row) =>
        row.documentVersionId ? [row.documentVersionId] : [],
      );
      const versions = evidenceIds.length
        ? (
            await this.db.tx().execute<{ id: string; row_version: number }>(sql`
        select id,row_version from docs.document_versions where id in (${sql.join(
          evidenceIds.map((id) => sql`${id}`),
          sql`, `,
        )})
      `)
          ).rows
        : [];
      const byId = new Map(versions.map((row) => [row.id, row.row_version]));
      return {
        items: items.map((row) => ({
          ...row,
          evidenceRowVersion: row.documentVersionId
            ? byId.get(row.documentVersionId)
            : undefined,
        })),
        nextCursor:
          rows.length > query.limit ? (items.at(-1)?.id ?? null) : null,
      };
    });
  }

  submit(ctx: SessionContext, body: z.output<typeof authorizationBody>) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      if (ctx.recintoId && body.recintoId !== ctx.recintoId)
        throw new AppError(403, "FORBIDDEN");
      if (
        body.recintoId &&
        !(await this.records.eligibleRecinto(org, body.recintoId))
      )
        throw new ResourceNotFound("recinto", body.recintoId);
      if (body.replacesId) {
        const previous = await this.records.lock(body.replacesId);
        if (
          previous.status !== "vencida" ||
          previous.recintoId !== body.recintoId ||
          previous.kind !== body.kind ||
          (previous.validUntil && previous.validUntil >= body.validFrom)
        )
          throw new AppError(409, "INVALID_STATE");
      }
      const evidence = await this.lockEvidence(org, body.documentVersionId);
      if (
        evidence.valid_until &&
        (!body.validUntil || body.validUntil > evidence.valid_until)
      )
        throw new AppError(
          422,
          "RULE_VIOLATION",
          "La vigencia de la habilitación supera la de la evidencia.",
        );
      const platform = await this.grants.platformId();
      const record = await this.records.create(
        org,
        ctx.userId,
        evidence.document_id,
        body,
      );
      await this.db.tx().execute(sql`
        insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose)
        values(${org},${evidence.document_id},'org_authorization',${record.id},'habilitacion')
      `);
      await this.grants.openReview(
        org,
        platform,
        record.id,
        evidence.document_id,
      );
      await this.record(ctx, record, "identity.authorization.submitted");
      return record;
    });
  }

  review(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof authorizationDecision>,
  ) {
    const platform = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const record = await this.records.lock(id);
      assertVersion(record, expected);
      if (
        record.status !== "pendiente" ||
        record.documentVersionId !== body.documentVersionId ||
        !record.documentId ||
        !(await this.grants.hasActiveReview(
          record.organizationId,
          platform,
          id,
          record.documentId,
        ))
      )
        throw new AppError(409, "INVALID_STATE");
      const evidence = await this.lockEvidence(
        record.organizationId,
        body.documentVersionId,
      );
      assertVersion(evidence, body.evidenceRowVersion);
      if (evidence.document_id !== record.documentId)
        throw new AppError(409, "INVALID_STATE");
      if ([record.submitter, evidence.uploaded_by].includes(ctx.userId))
        throw new AppError(422, "SAME_PERSON");
      if (
        body.result === "vigente" &&
        record.validUntil &&
        (
          await this.db
            .tx()
            .execute(
              sql`select 1 where ${record.validUntil}::date < (now() at time zone 'America/Caracas')::date`,
            )
        ).rowCount
      )
        throw new AppError(409, "INVALID_STATE");
      const tx = this.db.tx();
      const status = body.result === "vigente" ? "aprobado" : "observado";
      await tx.execute(sql`
        insert into docs.evidence_reviews(organization_id,document_version_id,document_id,uploaded_by,reviewer_id,result,reason)
        values(${record.organizationId},${body.documentVersionId},${record.documentId},${evidence.uploaded_by},${ctx.userId},${status},${body.reason ?? null})
      `);
      await tx.execute(sql`
        update docs.document_versions set status=${status},status_reason=${body.reason ?? null},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${body.documentVersionId}
      `);
      if (status === "aprobado")
        await tx.execute(sql`update docs.documents set current_version_id=${body.documentVersionId},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${record.documentId}`);
      const updated = await this.records.decide(id, ctx.userId, body.result);
      await this.grants.closeReview(record.organizationId, id, ctx.userId);
      await this.record(
        ctx,
        updated,
        "identity.authorization.reviewed",
        body.reason,
      );
      return updated;
    });
  }

  refresh(ctx: SessionContext, id: string, expected: number) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const record = await this.records.lock(id);
      assertVersion(record, expected);
      if (ctx.recintoId && ctx.recintoId !== record.recintoId)
        throw new ResourceNotFound("org_authorization", id);
      if (
        record.status !== "pendiente" ||
        !record.documentId ||
        !record.documentVersionId
      )
        throw new AppError(409, "INVALID_STATE");
      const platform = await this.grants.platformId();
      if (
        await this.grants.hasActiveReview(org, platform, id, record.documentId)
      )
        throw new AppError(
          409,
          "INVALID_STATE",
          "La habilitación sigue en revisión.",
        );
      await this.lockEvidence(org, record.documentVersionId);
      await this.grants.closeReview(org, id, ctx.userId);
      await this.grants.openReview(org, platform, id, record.documentId);
      const updated = await this.records.refresh(id);
      await this.record(ctx, updated, "identity.authorization.submitted");
      return updated;
    });
  }

  private async lockEvidence(org: string, version: string) {
    const result = await this.db.tx().execute<{
      document_id: string;
      uploaded_by: string;
      valid_until: string | null;
      rowVersion: number;
    }>(sql`
      select v.document_id,v.uploaded_by,v.valid_until,v.row_version as "rowVersion"
      from docs.document_versions v join docs.documents d on d.id=v.document_id
      where v.id=${version} and v.organization_id=${org} and d.organization_id=${org}
        and v.status='en_revision' and d.type_code<>'AGD-SEN-DOC-INF-001'
      for update of v,d
    `);
    if (!result.rows[0])
      throw new AppError(
        422,
        "RULE_VIOLATION",
        "La versión de respaldo debe estar lista para revisión.",
      );
    return result.rows[0];
  }

  private async record(
    ctx: SessionContext,
    record: { id: string; organizationId: string; status: string },
    name: string,
    reason?: string,
  ) {
    await this.audit.record(
      { ...ctx, orgId: record.organizationId },
      {
        action: name,
        entityType: "org_authorization",
        entityId: record.id,
        result: "ok",
        reason,
      },
    );
    await this.outbox.emit({
      name,
      version: 1,
      organizationId: record.organizationId,
      aggregateType: "org_authorization",
      aggregateId: record.id,
      payload: { authorizationId: record.id, status: record.status },
    });
  }
}
