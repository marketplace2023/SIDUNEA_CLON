import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  certificates,
  publicCertificate,
  records,
  type validateRecord,
  type configure,
} from "@repo/contracts/lms/certificates";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import {
  AuditWriter,
  type CommandContext,
} from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

export const today = sql`(now() at time zone 'America/Caracas')::date`;
function academy(ctx: SessionContext) {
  if (ctx.orgKind !== "academia" || !ctx.orgId)
    throw new AppError(403, "FORBIDDEN");
}
function members(ctx: SessionContext) {
  if (!ctx.orgId || ctx.orgKind === "plataforma")
    throw new AppError(403, "FORBIDDEN");
  return sql`select distinct u.id,u.full_name name from core.users u join core.memberships m on m.user_id=u.id
where m.organization_id=core.current_org() and m.status='activa' and (m.valid_until is null or m.valid_until>now()) and u.status='activo'
and (${ctx.recintoId ?? null}::uuid is null or m.recinto_id=${ctx.recintoId ?? null})`;
}
@Injectable()
export class Certificates extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
    private readonly files: FileStore,
  ) {
    super(db);
  }
  verify(code: string) {
    return this.db.run({ mode: "public" }, async () =>
      publicCertificate.parse(
        await this.one(
          sql`select course,issued_on::text "issuedOn",valid_until::text "validUntil",status,holder from lms.verify_certificate(${code})`,
        ),
      ),
    );
  }
  list(ctx: SessionContext, issuer: boolean) {
    if (issuer) academy(ctx);
    return this.db.run(ctx, async () =>
      certificates.parse(
        await this
          .rows(sql`select t.id,t.enrollment_id "enrollmentId",t.code,t.verification_code "verificationCode",t.holder,t.course,t.issued_on::text "issuedOn",t.valid_until::text "validUntil",
case when e.status='cancelada' then 'revocada' when t.status='vigente' and t.valid_until<${today} then 'vencida' else t.status end status,t.revoked_reason reason,v.competencies
from lms.training_certificates t join lms.enrollments e on e.id=t.enrollment_id join lms.course_versions v on v.id=e.course_version_id
where ${issuer ? sql`t.organization_id=core.current_org()` : sql`e.user_id=core.current_user_id()`} order by t.created_at desc`),
      ),
    );
  }
  async pdf(ctx: SessionContext, id: string) {
    const file = await this.db.run(ctx, async () => {
      const row = await this.one(
        sql`select t.organization_id id from lms.training_certificates t join lms.enrollments e on e.id=t.enrollment_id where t.id=${id} and (e.user_id=core.current_user_id() or (${ctx.orgKind === "academia" && ctx.permissions.has("lms.certificate.revoke")} and t.organization_id=core.current_org()))`,
      );
      return this.db.withOrganization(row.id, "constancia", async () => {
        const data = await this.one<{
          code: string;
          reference: string;
          hash: string;
        }>(
          sql`select t.code,d.storage_ref reference,d.sha256 hash from lms.training_certificates t join docs.document_versions d on d.id=t.pdf_version_id and d.document_id=t.document_id join lms.enrollments e on e.id=t.enrollment_id where t.id=${id} and t.organization_id=core.current_org() and t.status='vigente' and (t.valid_until is null or t.valid_until>=${today}) and e.status='completada'`,
          "La constancia ya no está vigente.",
        );
        if (!(await this.files.verify(data.reference, data.hash)))
          throw new AppError(503, "PDF_UNAVAILABLE");
        await this.audit.record(
          { ...ctx, orgId: row.id },
          {
            action: "lms.certificate.download",
            entityType: "training_certificate",
            entityId: id,
            result: "ok",
          },
        );
        return data;
      });
    });
    return { code: file.code, stream: this.files.stream(file.reference) };
  }
  revoke(ctx: SessionContext, id: string, reason: string) {
    academy(ctx);
    return this.db.run(ctx, () => this.invalidate(ctx, id, "revocada", reason));
  }
  async invalidate(
    ctx: CommandContext,
    id: string,
    status: "revocada" | "vencida",
    reason: string,
  ) {
    const existing = await this.one(
      sql`select id,status from lms.training_certificates where id=${id} and organization_id=core.current_org() for update`,
    );
    if (existing.status === "revocada" || existing.status === status) {
      if (ctx.userId)
        throw new AppError(409, "CONFLICT", "La constancia ya fue revocada.");
      return existing;
    }
    const revoke = status === "revocada";
    const saved = await this.one(
      sql`update lms.training_certificates set status=${status},revoked_reason=${revoke ? reason : null},revoked_by=${ctx.userId ?? null},revoked_at=case when ${revoke} then clock_timestamp() end,updated_at=clock_timestamp(),row_version=row_version+1 where id=${id} returning id,status`,
    );
    const employers = await this.rows(
      sql`select distinct organization_id id from lms.competency_records where counterparty_org_id=core.current_org() and certificate_id=${id} order by organization_id`,
    );
    for (const employer of employers)
      await this.db.withOrganization(employer.id, "constancia", async () => {
        const affected = await this.rows(
          sql`update lms.competency_records set status=${status},revoked_reason=${revoke ? reason : null},updated_at=clock_timestamp(),row_version=row_version+1 where organization_id=core.current_org() and certificate_id=${id} and status<>'revocada' returning id`,
        );
        for (const r of affected)
          await this.events.emit({
            name: revoke ? "lms.competency.revoked" : "lms.competency.expired",
            version: 1,
            organizationId: employer.id,
            aggregateType: "competency_record",
            aggregateId: r.id,
            payload: { recordId: r.id, certificateId: id },
          });
      });
    await this.audit.record(ctx, {
      action: revoke ? "lms.certificate.revoked" : "lms.certificate.expired",
      entityType: "training_certificate",
      entityId: id,
      result: "ok",
      reason,
    });
    return saved;
  }
  configure(ctx: SessionContext, b: z.output<typeof configure>) {
    const people = members(ctx);
    if (ctx.recintoId && (b.kind === "position" || b.kind === "rule"))
      throw new AppError(
        403,
        "FORBIDDEN",
        "Se requiere alcance de organización.",
      );
    return this.db.run(ctx, async () => {
      let row: { id: string; status: string };
      switch (b.kind) {
        case "position":
          row = await this.one(
            sql`insert into lms.job_positions(organization_id,code,name,created_by) values(core.current_org(),${b.code},${b.name},core.current_user_id()) on conflict(organization_id,code) do update set name=excluded.name,updated_at=now(),row_version=lms.job_positions.row_version+1 returning id,'activo' status`,
          );
          await this.rows(
            sql`delete from lms.position_competencies where position_id=${row.id}`,
          );
          await this.rows(
            sql`insert into lms.position_competencies(organization_id,position_id,competency_code,created_by) select core.current_org(),${row.id},value,core.current_user_id() from jsonb_array_elements_text(${JSON.stringify([...new Set(b.codes)])}::jsonb)`,
          );
          break;
        case "assign":
          row = await this.one(
            sql`insert into lms.position_assignments(organization_id,position_id,user_id,since,created_by) select core.current_org(),p.id,u.id,${today},core.current_user_id() from lms.job_positions p cross join (${people}) u where p.id=${b.positionId} and u.id=${b.userId} on conflict do nothing returning id,'asignado' status`,
            "Revisa el puesto y el miembro o comprueba si ya está asignado.",
          );
          break;
        case "remove":
          row = await this.one(
            sql`delete from lms.position_assignments where id=${b.assignmentId} and user_id in(select id from (${people}) u) returning id,'retirado' status`,
          );
          break;
        case "rule":
          row = await this.one(
            sql`insert into lms.task_requirements(organization_id,permission_code,competency_code,enforced_from,created_by) values(core.current_org(),${b.permission},${b.code},${b.from},core.current_user_id()) on conflict do nothing returning id,'registrada' status`,
            "Ya existe este requisito para la tarea.",
          );
          break;
        case "revoke": {
          const r = await this.one<{
            id: string;
            status: string;
            certificate_id: string;
          }>(
            sql`update lms.competency_records set status='revocada',revoked_reason=${b.reason},updated_at=now(),row_version=row_version+1 where id=${b.recordId} and organization_id=core.current_org() and status='vigente' and user_id<>core.current_user_id() and user_id in(select id from (${people}) u) returning id,status,certificate_id`,
            "Competencia no disponible.",
          );
          await this.events.emit({
            name: "lms.competency.revoked",
            version: 1,
            organizationId: ctx.orgId!,
            aggregateType: "competency_record",
            aggregateId: r.id,
            payload: { recordId: r.id, certificateId: r.certificate_id },
          });
          row = { id: r.id, status: r.status };
          break;
        }
      }
      await this.audit.record(ctx, {
        action: "lms.matrix." + b.kind,
        entityType: "competency_matrix",
        entityId: row.id,
        result: "ok",
        ...(b.kind === "revoke" ? { reason: b.reason } : {}),
      });
      return row;
    });
  }
  records(ctx: SessionContext) {
    const people = members(ctx);
    return this.db.run(ctx, async () =>
      records.parse({
        positions: await this.rows(
          sql`select p.id,p.name,p.code,jsonb_agg(n.competency_code order by n.competency_code) codes from lms.job_positions p join lms.position_competencies n on n.position_id=p.id group by p.id order by p.name`,
        ),
        rules: await this.rows(
          sql`select permission_code permission,competency_code code,enforced_from::text "from",enforced_from<=${today} active from lms.task_requirements order by enforced_from,permission_code`,
        ),
        gaps: await this
          .rows(sql`select a.id assignment,u.name,p.name position,n.competency_code code,r.valid_until::text until,
 case when r.id is null then 'pendiente' when r.status<>'vigente' then r.status when r.valid_until<${today} then 'vencida' when r.valid_until<=${today}+30 then 'vence pronto' else 'vigente' end status,
 array(select distinct c.title from lms.courses c join lms.course_versions v on v.course_id=c.id where v.is_public and v.status='publicada' and v.competencies ? n.competency_code order by c.title) courses
 from lms.position_assignments a join (${people}) u on u.id=a.user_id join lms.job_positions p on p.id=a.position_id join lms.position_competencies n on n.position_id=p.id
 left join lateral(select id,valid_until,status from lms.competency_records where organization_id=core.current_org() and user_id=u.id and competency_code=n.competency_code and valid_from<=${today} order by (status='vigente' and (valid_until is null or valid_until>=${today})) desc,valid_until desc nulls first,created_at desc limit 1) r on true
 where a.since<=${today} order by u.name,p.name,n.competency_code`),
        members: await this.rows(
          sql`${people} and u.id<>core.current_user_id() order by name`,
        ),
        items: await this.rows(
          sql`select r.id,u.name,r.competency_code code,r.valid_until::text "validUntil",case when r.status='vigente' and r.valid_until<${today} then 'vencida' else r.status end status from lms.competency_records r join (${people}) u on u.id=r.user_id where r.organization_id=core.current_org() order by r.created_at desc`,
        ),
      }),
    );
  }
  validate(ctx: SessionContext, b: z.output<typeof validateRecord>) {
    const people = members(ctx);
    if (ctx.userId === b.userId)
      throw new AppError(
        403,
        "FORBIDDEN",
        "No puedes validar tu propia competencia.",
      );
    return this.db.run(ctx, async () => {
      const issuer = await this.one(
        sql`select lms.certificate_issuer(${b.code},u.id) id from (${people}) u where u.id=${b.userId}`,
      );
      if (!issuer.id) throw new AppError(404, "NOT_FOUND");
      const source = await this.db.withOrganization(
        issuer.id,
        "constancia",
        () =>
          this.one<{ id: string; until: string | null }>(
            sql`select t.id,t.valid_until::text until from lms.training_certificates t join lms.enrollments e on e.id=t.enrollment_id join lms.course_versions v on v.id=e.course_version_id
where t.organization_id=core.current_org() and t.verification_code=${b.code} and e.user_id=${b.userId} and e.status='completada'
and t.status='vigente' and (t.valid_until is null or t.valid_until>=${today}) and v.competencies ? ${b.competencyCode}::text for share of t,e`,
            "La constancia no está vigente o no acredita esa competencia.",
          ),
      );
      const row = await this
        .one(sql`insert into lms.competency_records(organization_id,counterparty_org_id,user_id,competency_code,certificate_id,valid_from,valid_until,validated_by,created_by)
values(core.current_org(),${issuer.id},${b.userId},${b.competencyCode},${source.id},${today},${source.until},core.current_user_id(),core.current_user_id()) returning id,status`);
      await this.audit.record(ctx, {
        action: "lms.competency.validated",
        entityType: "competency_record",
        entityId: row.id,
        result: "ok",
      });
      return row;
    });
  }
}
