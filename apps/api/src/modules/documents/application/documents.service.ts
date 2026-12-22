import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  documentRecord,
  documentLink,
  documentVersion,
  docQuery,
  docTypePatch,
  docTypeValue,
  linkBody,
  reviewBody,
  uploadedDocument,
  uploadMetadata,
} from "@repo/contracts/documents/documents";
import { uuidSchema } from "@repo/contracts/common/ids";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { CommandRunner } from "../../../platform/command-runner.js";
import { sha256 } from "../../../platform/crypto.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { ClamAv } from "../../../platform/files/clamav.js";
import {
  FileStore,
  type StagedFile,
} from "../../../platform/files/file-store.js";
import { mimeOf } from "../../../platform/files/signature.js";
import { AppError } from "../../../platform/http/app-error.js";
import { ResourceNotFound } from "../../../platform/http/not-found.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  SequenceService,
  activeOrganization,
  assertVersion,
} from "../../identity/index.js";

const docFields = sql`d.id,d.code,d.type_code as "typeCode",d.title,d.issuer_name as "issuerName",
  d.external_number as "externalNumber",d.current_version_id as "currentVersionId",d.row_version as "rowVersion"`;
const versionFields = sql`v.id,v.document_id as "documentId",v.version_no as "versionNo",v.status,v.mime_type as "mimeType",
  v.size_bytes::int as "sizeBytes",v.original_name as "originalName",v.sha256,v.issued_on::text as "issuedOn",
  v.valid_from::text as "validFrom",v.valid_until::text as "validUntil",v.fields,v.uploaded_by as "uploadedBy",v.row_version as "rowVersion"`;
const typeFields = sql`code,engine,name,sensitivity,requires_expiry as "requiresExpiry",
  requires_issuer as "requiresIssuer",row_version as "rowVersion"`;
type Upload = z.output<typeof uploadMetadata>;
type Version = z.output<typeof documentVersion>;
type UploadResult = z.output<typeof uploadedDocument>;
type Link = z.output<typeof linkBody>;

function sortedJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(sortedJson).join(",") + "]";
  return (
    "{" +
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => JSON.stringify(key) + ":" + sortedJson(child))
      .join(",") +
    "}"
  );
}
function afterCursor(raw?: string) {
  if (!raw) return null;
  if (!/^[A-Za-z0-9_-]{48}$/.test(raw)) throw new AppError(400, "VALIDATION");
  const decoded = uuidSchema.safeParse(
    Buffer.from(raw, "base64url").toString("ascii"),
  );
  if (!decoded.success) throw new AppError(400, "VALIDATION");
  return decoded.data;
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly runner: CommandRunner,
    private readonly outbox: Outbox,
    private readonly clamav: ClamAv,
    private readonly files: FileStore,
    private readonly sequences: SequenceService,
  ) {}

  async upload(
    ctx: SessionContext,
    id: string | undefined,
    key: string,
    meta: Upload,
    staged: StagedFile,
    originalName: string,
  ) {
    const org = activeOrganization(ctx);
    let stored: string | undefined;
    try {
      const action = id ? "document.version.create" : "document.create";
      const hash = sha256(
        sortedJson({ id: id ?? null, meta, hash: staged.hash, originalName }),
      );
      const command = {
        action,
        entityType: "document",
        entityId: id,
        idempotencyKey: key,
        requestHash: hash,
      };
      const prior = await this.runner.replay<UploadResult>(ctx, command);
      if (prior) return prior;
      await this.db.run(ctx, () => this.validateMetadata(meta));
      const mime = await mimeOf(staged.path);
      const scan = await this.clamav.scan(staged.path);
      if (scan === "infected") {
        await this.incident(ctx, "FILE_INFECTED");
        throw new AppError(422, "FILE_INFECTED");
      }
      const target = this.files.target(staged, scan === "unavailable");
      return await this.runner.run<UploadResult>(ctx, command, async () => {
        await this.validateMetadata(meta);
        const documentId = id
          ? await this.assertUploadable(ctx, id, meta.typeCode)
          : await this.createRecord(ctx, meta);
        if (meta.link) await this.insertLink(ctx, documentId, meta.link);
        const tx = this.db.tx();
        const duplicate = (
          await tx.execute<{ document_id: string }>(sql`
          select document_id from docs.document_versions where organization_id=${org} and sha256=${staged.hash}
          and document_id<>${documentId} order by version_no desc limit 1
        `)
        ).rows[0]?.document_id;
        if (!stored) {
          await this.files.promote(staged, target);
          stored = target;
        }
        const status = scan === "unavailable" ? "cuarentena" : "en_revision";
        const result = await tx.execute<{ id: string }>(sql`
          insert into docs.document_versions(document_id,organization_id,version_no,sha256,mime_type,size_bytes,storage_ref,original_name,
            issued_on,valid_from,valid_until,fields,status,uploaded_by,created_by)
          values(${documentId},${org},(select coalesce(max(version_no),0)+1 from docs.document_versions where document_id=${documentId}),
            ${staged.hash},${mime},${staged.bytes},${target},${originalName},${meta.issuedOn ?? null},${meta.validFrom ?? null},
            ${meta.validUntil ?? null},${JSON.stringify(meta.fields)}::jsonb,${status},${ctx.userId},${ctx.userId})
          returning id
        `);
        const versionId = result.rows[0]?.id;
        if (!versionId) throw new Error("VERSION_NOT_CREATED");
        return {
          status: scan === "unavailable" ? 503 : 201,
          entityId: documentId,
          body: uploadedDocument.parse({
            documentId,
            versionId,
            status,
            duplicateOf: duplicate,
          }),
        };
      });
    } catch (error) {
      if (stored) {
        try {
          const committed = await this.db.run(
            ctx,
            async () =>
              await this.db.tx().execute(sql`
            select id from docs.document_versions where storage_ref=${stored}
          `),
          );
          if (!committed.rowCount) await this.files.remove(stored);
        } catch {
          /* A verified cleanup job can reclaim the file if the database cannot be reached. */
        }
      }
      throw error;
    } finally {
      if (!stored) await this.files.remove(staged.reference).catch(() => {});
    }
  }

  list(ctx: SessionContext, query: z.output<typeof docQuery>) {
    activeOrganization(ctx);
    const after = afterCursor(query.cursor);
    return this.db.run(ctx, async () => {
      const rows = await this.db.tx().execute(sql`
        select ${docFields} from docs.documents d where (${after}::uuid is null or d.id<${after}::uuid)
        and (${query.typeCode ?? null}::text is null or d.type_code=${query.typeCode ?? null})
        and (${query.search ?? null}::text is null or position(lower(${query.search ?? ""}) in lower(d.title))>0
          or position(lower(${query.search ?? ""}) in lower(coalesce(d.external_number,'')))>0)
        and ((${query.status ?? null}::text is null and ${query.validUntilBefore ?? null}::date is null) or exists(
          select 1 from docs.document_versions v where v.document_id=d.id
          and (${query.status ?? null}::text is null or v.status=${query.status ?? null})
          and (${query.validUntilBefore ?? null}::date is null or v.valid_until<=${query.validUntilBefore ?? null}::date)
        ))
        and (${query.entityId ?? null}::uuid is null or exists(select 1 from docs.document_links l where l.document_id=d.id
          and l.entity_type=${query.entityType ?? null} and l.entity_id=${query.entityId ?? null}::uuid))
        order by d.id desc limit ${query.limit + 1}
      `);
      const items = rows.rows
        .slice(0, query.limit)
        .map((row) => documentRecord.parse(row));
      return {
        items,
        nextCursor:
          rows.rows.length > query.limit && items.at(-1)
            ? Buffer.from(items.at(-1)!.id).toString("base64url")
            : null,
      };
    });
  }

  detail(ctx: SessionContext, id: string) {
    activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { owner, ...document } = await this.findDocument(id);
      const tx = this.db.tx();
      const versions = (
        await tx.execute(
          sql`select ${versionFields} from docs.document_versions v where document_id=${id} order by version_no desc`,
        )
      ).rows.map((row) => documentVersion.parse(row));
      const links = (
        await tx.execute(sql`select entity_type as "entityType",entity_id as "entityId",purpose
        from docs.document_links where document_id=${id} order by id`)
      ).rows.map((row) => documentLink.parse(row));
      const reviews = (
        await tx.execute(sql`select id,document_version_id as "versionId",reviewer_id as "reviewerId",result,reason,
        to_char(reviewed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "reviewedAt"
        from docs.evidence_reviews where document_id=${id} order by reviewed_at desc,id desc`)
      ).rows;
      return {
        document,
        ownedByCurrentOrganization: owner === ctx.orgId,
        versions,
        links,
        reviews,
      };
    });
  }

  link(ctx: SessionContext, id: string, link: Link) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const parent = await this.findDocument(id);
      if (parent.owner !== org) throw new AppError(403, "NOT_RECORD_OWNER");
      await this.insertLink(ctx, id, link);
      await this.audit.record(ctx, {
        action: "document.link",
        entityType: "document",
        entityId: id,
        result: "ok",
      });
    });
  }

  async content(ctx: SessionContext, id: string) {
    activeOrganization(ctx);
    const stored = await this.db.run(ctx, async () => {
      const found = (
        await this.db.tx().execute<{
          storage_ref: string;
          sha256: string;
          mime_type: string;
          original_name: string;
          status: string;
        }>(sql`
        select storage_ref,sha256,mime_type,original_name,status from docs.document_versions where id=${id}
      `)
      ).rows[0];
      if (!found) throw new ResourceNotFound("document_version", id);
      if (
        ["recibido", "cuarentena", "rechazado", "normalizado"].includes(
          found.status,
        )
      )
        throw new AppError(404, "NOT_FOUND");
      return found;
    });
    if (!(await this.files.verify(stored.storage_ref, stored.sha256))) {
      await this.incident(ctx, "INTEGRITY_FAILED", id);
      throw new AppError(500, "INTEGRITY_FAILED");
    }
    return {
      stream: this.files.stream(stored.storage_ref),
      mime: stored.mime_type,
      filename: stored.original_name,
    };
  }

  review(
    ctx: SessionContext,
    id: string,
    expected: number,
    result: z.output<typeof reviewBody>["result"] | "revocado",
    reason?: string,
  ) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const source = (
        await tx.execute<Version & { owner: string }>(sql`
        select ${versionFields},v.organization_id as owner from docs.document_versions v where id=${id}
      `)
      ).rows[0];
      if (!source) throw new ResourceNotFound("document_version", id);
      assertVersion(source, expected);
      if (source.owner !== org) {
        const allowed =
          await tx.execute(sql`select id from core.access_grants g where g.organization_id=${source.owner} and g.grantee_org_id=${org}
          and resource_type='document' and resource_id=${source.documentId} and source_type='revision' and scope='write'
          and revoked_at is null and valid_from<=clock_timestamp() and valid_until>clock_timestamp()`);
        if (!allowed.rowCount) throw new AppError(403, "NOT_RECORD_OWNER");
      }
      const confirmed = (
        await tx.execute<{ rowVersion: number }>(sql`
        select row_version as "rowVersion" from docs.document_versions where id=${id} for update
      `)
      ).rows[0];
      if (!confirmed) throw new AppError(403, "NOT_RECORD_OWNER");
      assertVersion(confirmed, expected);
      const dedicatedReview = await tx.execute(sql`
        select 1 from core.org_authorizations where document_version_id=${id} and status in ('pendiente','vigente')
        union all
        select 1 from core.organizations where submitted_rif_version_id=${id} and status='en_revision'
        limit 1
      `);
      if (dedicatedReview.rowCount) throw new AppError(409, "INVALID_STATE");
      if (source.uploadedBy === ctx.userId)
        throw new AppError(422, "SAME_PERSON");
      if (
        source.status !== (result === "revocado" ? "aprobado" : "en_revision")
      )
        throw new AppError(409, "INVALID_STATE");
      await tx.execute(sql`
        insert into docs.evidence_reviews(organization_id,document_version_id,document_id,reviewer_id,uploaded_by,result,reason)
        values(${source.owner},${id},${source.documentId},${ctx.userId},${source.uploadedBy},${result},${reason ?? null})
      `);
      const updated =
        await tx.execute(sql`update docs.document_versions v set status=${result},status_reason=${reason ?? null},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id} and row_version=${expected}
        returning ${versionFields}`);
      if (result === "aprobado" || result === "revocado") {
        await tx.execute(sql`update docs.documents set current_version_id=${result === "aprobado" ? id : null},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${source.documentId}
          and (${result === "aprobado"} or current_version_id=${id})`);
      }
      if (result === "revocado" || result === "observado") {
        await this.outbox.emit({
          name:
            result === "revocado"
              ? "docs.evidence.revoked"
              : "docs.evidence.observed",
          version: 1,
          organizationId: source.owner,
          aggregateType: "document",
          aggregateId: source.documentId,
          payload: {
            documentId: source.documentId,
            documentVersionId: id,
            uploadedBy: source.uploadedBy,
          },
        });
      }
      await this.audit.record(
        { ...ctx, orgId: source.owner },
        {
          action: "document." + result,
          entityType: "document_version",
          entityId: id,
          result: "ok",
          reason,
        },
      );
      return documentVersion.parse(updated.rows[0]);
    });
  }

  types(ctx: SessionContext, engine?: string) {
    return this.db.run(ctx, async () =>
      (
        await this.db.tx().execute(sql`
      select ${typeFields} from docs.document_types where ${engine ?? null}::text is null or engine=${engine ?? null} order by code
    `)
      ).rows.map((row) => docTypeValue.parse(row)),
    );
  }

  patchType(
    ctx: SessionContext,
    code: string,
    version: number,
    meta: z.output<typeof docTypePatch>,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const found = (
        await tx.execute<{ rowVersion: number }>(
          sql`select row_version as "rowVersion" from docs.document_types where code=${code} for update`,
        )
      ).rows[0];
      if (!found) throw new AppError(404, "NOT_FOUND");
      assertVersion(found, version);
      const data =
        await tx.execute(sql`update docs.document_types set sensitivity=${meta.sensitivity},requires_expiry=${meta.requiresExpiry},
        requires_issuer=${meta.requiresIssuer},row_version=row_version+1,updated_at=clock_timestamp()
        where code=${code} and row_version=${version} returning ${typeFields}`);
      await this.audit.record(ctx, {
        action: "document_type.update",
        entityType: "document_type",
        result: "ok",
        changes: meta,
      });
      return docTypeValue.parse(data.rows[0]);
    });
  }

  private async validateMetadata(meta: Upload) {
    const type = (
      await this.db.tx().execute<{
        requires_expiry: boolean;
        requires_issuer: boolean;
      }>(sql`
      select requires_expiry,requires_issuer from docs.document_types where code=${meta.typeCode}
    `)
    ).rows[0];
    if (!type)
      throw new AppError(422, "RULE_VIOLATION", "Tipo documental desconocido.");
    if (
      (type.requires_expiry && !meta.validUntil) ||
      (type.requires_issuer && !meta.issuerName)
    )
      throw new AppError(422, "VALIDITY_REQUIRED");
  }

  private async findDocument(id: string, lock = false) {
    const result = await this.db.tx().execute(sql`
      select ${docFields},d.organization_id as owner from docs.documents d where d.id=${id} ${lock ? sql`for update` : sql``}
    `);
    if (!result.rows[0]) throw new ResourceNotFound("document", id);
    return {
      ...documentRecord.parse(result.rows[0]),
      owner: String(result.rows[0].owner),
    };
  }

  private async assertUploadable(
    ctx: SessionContext,
    id: string,
    code: string,
  ) {
    const doc = await this.findDocument(id, true);
    if (doc.owner !== ctx.orgId) throw new AppError(403, "NOT_RECORD_OWNER");
    if (doc.typeCode !== code) throw new AppError(422, "RULE_VIOLATION");
    if (
      (
        await this.db.tx()
          .execute(sql`select id from docs.document_versions where document_id=${id}
      and status in ('en_revision','cuarentena') limit 1`)
      ).rowCount
    )
      throw new AppError(409, "INVALID_STATE");
    return id;
  }

  private async createRecord(ctx: SessionContext, meta: Upload) {
    const org = activeOrganization(ctx);
    const code = await this.sequences.nextCode(org, "DOC");
    const result = await this.db.tx().execute<{ id: string }>(sql`
      insert into docs.documents(organization_id,code,type_code,title,issuer_name,external_number,created_by)
      values(${org},${code},${meta.typeCode},${meta.title},${meta.issuerName ?? null},${meta.externalNumber ?? null},${ctx.userId})
      returning id
    `);
    const id = result.rows[0]?.id;
    if (!id) throw new Error("DOCUMENT_NOT_CREATED");
    return id;
  }

  private async insertLink(ctx: SessionContext, id: string, link: Link) {
    const org = activeOrganization(ctx);
    const tx = this.db.tx();
    const target =
      link.entityType === "organization"
        ? link.entityId === org
        : Boolean(
            (
              await tx.execute(sql`
      select id from core.org_authorizations where id=${link.entityId} and organization_id=${org}
    `)
            ).rowCount,
          );
    if (!target) {
      if (link.entityType === "org_authorization")
        throw new ResourceNotFound("org_authorization", link.entityId);
      throw new AppError(404, "NOT_FOUND");
    }
    await tx.execute(sql`
      insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose,created_by)
      values(${org},${id},${link.entityType},${link.entityId},${link.purpose},${ctx.userId}) on conflict do nothing
    `);
  }

  private incident(ctx: SessionContext, code: string, version?: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      await this.db.tx().execute(sql`
        insert into ops.incident_reports(organization_id,code,kind,severity,summary)
        values(${org},${code},'seguridad','alta',${code === "FILE_INFECTED" ? "Archivo rechazado por detección de antivirus." : "Archivo con integridad incorrecta."})
      `);
      await this.audit.record(ctx, {
        action: "document.scan",
        entityType: "document_version",
        entityId: version,
        result: "denegado",
        reason: code,
      });
    });
  }
}
