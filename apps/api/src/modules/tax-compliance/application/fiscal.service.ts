import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/fiscal/records";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
const today = sql`(now() at time zone 'America/Caracas')::date`;
const current = sql`v.status='aprobado' and d.current_version_id=v.id and ${today} between coalesce(v.valid_from,'-infinity') and coalesce(v.valid_until,'infinity')`;
const rules = sql`select id,organization_id as owner,code,name,concept,base_formula as formula,rate::text,fixed_amount::text as fixed,currency,legal_source as source,
valid_from::text as "from",valid_until::text as until,status,version_no as version from fiscal.tax_rule_versions`;
const runs = sql`select r.id,r.case_id as "caseId",r.declaration_id as "declarationId",r.code,r.currency,r.cif::text,r.total::text,r.calculated_on::text as "on",
(select coalesce(json_agg(json_build_object('ruleId',l.rule_id,'base',l.base_amount::text,'rate',l.rate::text,'amount',l.amount::text,'version',t.version_no,'code',coalesce(t.code,a.code),'concept',l.concept) order by l.sequence),'[]')
from fiscal.liquidation_lines l left join fiscal.tax_rule_versions t on t.id=l.rule_id left join fiscal.tariff_lines a on a.id=l.tariff_line_id where l.run_id=r.id) as lines
from fiscal.liquidation_runs r join customs.customs_cases c on c.id=r.case_id`;
function site(ctx: SessionContext) {
  return sql`(${ctx.recintoId ?? null}::uuid is null or c.recinto_id=${ctx.recintoId ?? null})`;
}
function own(ctx: SessionContext) {
  if (ctx.orgKind !== "agd" || !ctx.orgId) throw new AppError(403, "FORBIDDEN");
  return ctx.orgId;
}
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}
@Injectable()
export class FiscalService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  private async save(ctx: SessionContext, action: string, query: SQL) {
    const [row] = await this.rows(query);
    if (!row)
      invalid(
        "Comprueba el estado, la vigencia y que la revisión corresponda a otra persona.",
      );
    const item = schema.saved.parse(row);
    await this.audit.record(ctx, {
      action: "fiscal." + action,
      entityType: action.split(".")[0]!,
      entityId: item.id,
      result: "ok",
    });
    return item;
  }
  private emit(org: string, id: string, name: string) {
    return this.events.emit({
      organizationId: org,
      aggregateId: id,
      aggregateType: "fiscal_" + name.split(".")[0],
      name: "fiscal." + name,
      version: 1,
      payload: { id },
    });
  }
  workspace(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const internal = ctx.orgKind === "agd";
      const cases = await this.rows(
        sql`select c.id,c.organization_id as owner,c.code,c.condition from fiscal.case_condition c where ${site(ctx)} order by c.id desc`,
      );
      const available = await this.rows(
        sql`${rules} where organization_id=core.current_org() or (is_public and organization_id in(select c.organization_id from customs.customs_cases c where ${site(ctx)})) order by code,version_no desc`,
      );
      const documents = await this.rows(
        sql`select v.id,d.code||' · '||d.title as title,d.type_code as type from docs.documents d join docs.document_versions v on v.document_id=d.id where ${current} and d.organization_id=core.current_org() order by v.id desc`,
      );
      const results = await this.rows(
        sql`${runs} where ${site(ctx)} order by r.id desc`,
      );
      const evidence =
        internal && !ctx.recintoId
          ? await this.rows(
              sql`select id,obligation_id as "obligationId",kind,official_reference as reference,amount::text,currency,issued_on::text as "issuedOn",version_id as "versionId",effective_status as status,review_note as note from fiscal.evidence_state order by id desc`,
            )
          : [];
      const obligations =
        internal && !ctx.recintoId
          ? await this.rows(
              sql`select id,code,concept as title,due_on::text as due,lower(period)||' al '||(upper(period)-1) as period,status from fiscal.obligations order by due_on,id`,
            )
          : [];
      const requests =
        internal && ctx.permissions.has("fiscal.rule.approve")
          ? await this.rows(
              sql`select id,reference as code,subject as title,due_on::text as due,received_on::text as period,status,version_id as "versionId",response_version_id as "responseId" from fiscal.authority_requests order by due_on,id`,
            )
          : [];
      return schema.workspace.parse({
        cases,
        documents,
        rules: available,
        runs: results,
        evidence,
        obligations,
        requests,
      });
    });
  }
  draft(ctx: SessionContext, b: Input<"ruleInput">) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      await this.db
        .tx()
        .execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${org + b.code},83))`,
        );
      return this.save(
        ctx,
        "rule.drafted",
        sql`insert into fiscal.tax_rule_versions(organization_id,code,version_no,name,concept,base_formula,rate,fixed_amount,currency,legal_source,valid_from,valid_until,drafted_by)
select ${org},${b.code},(select coalesce(max(version_no),0)+1 from fiscal.tax_rule_versions where organization_id=${org} and code=${b.code}),${b.name},${b.concept},${b.formula},${b.rate ?? null},${b.fixed ?? null},${b.currency ?? null},${b.source},${b.from},${b.until ?? null},${ctx.userId}
where ${b.currency ?? null}::text is null or exists(select 1 from core.currencies where code=${b.currency ?? null}) returning id`,
      );
    });
  }
  approve(ctx: SessionContext, id: string) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${org},84))`,
      );
      const rule = (
        await tx.execute<{ code: string; start: string; version: number }>(
          sql`select code,valid_from::text as start,version_no as version from fiscal.tax_rule_versions where id=${id} and organization_id=${org} and drafted_by<>${ctx.userId} and status='borrador' for update`,
        )
      ).rows[0];
      if (!rule)
        invalid(
          "Solo otra persona puede aprobar un borrador de la organización.",
        );
      const older = await this.rows(
        sql`select 1 from fiscal.tax_rule_versions where organization_id=${org} and code=${rule.code} and approved_by is not null and (valid_from>=${rule.start} or version_no>=${rule.version})`,
      );
      if (older.length)
        invalid("La nueva versión debe empezar después de la anterior.");
      await tx.execute(
        sql`update fiscal.tax_rule_versions set status='reemplazada',valid_until=least(valid_until,${rule.start}::date-1),updated_at=now() where organization_id=${org} and code=${rule.code} and status='vigente'`,
      );
      const saved = await this.save(
        ctx,
        "rule.activated",
        sql`update fiscal.tax_rule_versions set status='vigente',is_public=true,approved_by=${ctx.userId},updated_at=now() where id=${id} returning id`,
      );
      await this.emit(org, id, "rule.activated");
      return saved;
    });
  }
  private async document(version: string) {
    const doc = (
      await this.db.tx().execute<{
        id: string;
        type: string;
      }>(sql`select d.id,d.type_code as type from docs.documents d join docs.document_versions v on v.document_id=d.id
where v.id=${version} and d.organization_id=core.current_org() and ${current} for share of v,d`)
    ).rows[0];
    if (!doc)
      invalid("Elige una versión aprobada y vigente de tu organización.");
    return doc;
  }
  record(ctx: SessionContext, b: Input<"evidenceInput">) {
    const org = own(ctx);
    if (ctx.recintoId) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () => {
      const doc = await this.document(b.versionId);
      const allowed = {
        comprobante_tributo: ["AGD-SEN-DOC-INF-008", "AGD-SID-DOC-INF-016"],
        acuse: [
          "AGD-SEN-DOC-INF-013",
          "AGD-SEN-DOC-INF-014",
          "AGD-SEN-DOC-INF-015",
          "AGD-SID-DOC-INF-012",
        ],
      };
      if (!allowed[b.kind].includes(doc.type))
        invalid("El tipo documental no corresponde a la evidencia.");
      const target = await this.rows(
        sql`select id from fiscal.obligations where id=${b.obligationId} and status<>'cerrada' for update`,
      );
      if (!target.length) invalid("Selecciona una obligación abierta.");
      await this.rows(
        sql`select pg_advisory_xact_lock(hashtextextended(${b.kind + b.reference},85))`,
      );
      const result = await this.save(
        ctx,
        "evidence.recorded",
        sql`insert into fiscal.fiscal_evidence(organization_id,obligation_id,kind,official_reference,amount,currency,issued_on,document_id,version_id,recorded_by)
select ${org},${b.obligationId},${b.kind},${b.reference},${b.amount ?? null},${b.currency ?? null},${b.issuedOn},${doc.id},${b.versionId},${ctx.userId}
where ${b.issuedOn}::date<=${today} and (${b.currency ?? null}::text is null or exists(select 1 from core.currencies where code=${b.currency ?? null})) returning id`,
      );
      const shared = await this.rows(
        sql`select 1 where core.fiscal_reference_shared(${result.id})`,
      );
      if (shared.length) await this.emit(org, result.id, "reference.shared");
      return result;
    });
  }
  review(ctx: SessionContext, id: string, b: Input<"decision">) {
    return this.decide(ctx, id, b.approve ? "conforme" : "observada", b.note);
  }
  revoke(ctx: SessionContext, id: string, b: Input<"reason">) {
    return this.decide(ctx, id, "revocada", b.reason);
  }
  private decide(
    ctx: SessionContext,
    id: string,
    status: string,
    note?: string,
  ) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const e = (
        await tx.execute<{ obligation_id: string }>(
          sql`select obligation_id from fiscal.fiscal_evidence where id=${id} and organization_id=${org}`,
        )
      ).rows[0];
      if (!e) throw new AppError(404, "NOT_FOUND");
      if (ctx.recintoId) throw new AppError(403, "FORBIDDEN");
      await tx.execute(
        sql`select id from fiscal.obligations where id=${e.obligation_id} for update`,
      );
      const revoke = status === "revocada";
      const saved = await this.save(
        ctx,
        revoke ? "evidence.revoked" : "evidence.reviewed",
        sql`update fiscal.fiscal_evidence e set status=${status},review_note=${note ?? null},
${revoke ? sql`revoked_by=${ctx.userId}` : sql`reviewed_by=${ctx.userId}`},updated_at=now(),row_version=e.row_version+1
from docs.document_versions v join docs.documents d on d.id=v.document_id where e.id=${id} and e.version_id=v.id
and e.recorded_by<>${ctx.userId} and v.uploaded_by<>${ctx.userId} and
(${revoke} and e.status in ('observada','conforme','pendiente') or (not ${revoke} and e.status='pendiente' and ${current})) returning e.id`,
      );
      await tx.execute(
        sql`select fiscal.refresh_obligation(${e.obligation_id})`,
      );
      await this.emit(
        org,
        id,
        revoke ? "evidence.revoked" : "evidence.reviewed",
      );
      return saved;
    });
  }
  createObligation(ctx: SessionContext, b: Input<"obligationInput">) {
    const org = own(ctx);
    if (ctx.recintoId) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, () =>
      this.save(
        ctx,
        "obligation.created",
        sql`insert into fiscal.obligations(organization_id,code,concept,period,due_on,owner_id)
values(${org},${b.code},${b.concept},daterange(${b.from}::date,${b.until}::date,'[]'),${b.due},${ctx.userId}) returning id`,
      ),
    );
  }
  close(ctx: SessionContext, id: string) {
    own(ctx);
    if (ctx.recintoId) throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, () =>
      this.save(
        ctx,
        "obligation.closed",
        sql`update fiscal.obligations o set status='cerrada',closed_by=${ctx.userId} where o.id=${id} and o.status='documentada' and exists(select 1 from fiscal.evidence_state e where e.obligation_id=o.id and effective_status='conforme' and e.kind in ('acuse','comprobante_tributo')) returning id`,
      ),
    );
  }
  request(ctx: SessionContext, b: Input<"requestInput">) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const doc = await this.document(b.versionId);
      if (doc.type !== "AGD-SEN-DOC-INF-016")
        invalid("Selecciona un requerimiento de la autoridad.");
      return this.save(
        ctx,
        "request.created",
        sql`insert into fiscal.authority_requests(organization_id,reference,received_on,due_on,subject,document_id,version_id,created_by)
values(${org},${b.reference},${b.received},${b.due},${b.subject},${doc.id},${b.versionId},${ctx.userId}) returning id`,
      );
    });
  }
  respond(ctx: SessionContext, id: string, b: Input<"responseInput">) {
    own(ctx);
    return this.db.run(ctx, async () => {
      const doc = await this.document(b.versionId);
      if (doc.type !== "AGD-SEN-DOC-INF-016")
        invalid("Selecciona una respuesta de requerimiento.");
      return this.save(
        ctx,
        "request.responded",
        sql`update fiscal.authority_requests set status='respondido',response_document_id=${doc.id},response_version_id=${b.versionId} where id=${id} and status<>'cerrado' and document_id<>${doc.id} returning id`,
      );
    });
  }
  finish(ctx: SessionContext, id: string) {
    own(ctx);
    return this.db.run(ctx, () =>
      this.save(
        ctx,
        "request.closed",
        sql`update fiscal.authority_requests a set status='cerrado' from docs.document_versions v join docs.documents d on d.id=v.document_id where a.id=${id} and a.status='respondido' and a.response_version_id=v.id and ${current} returning a.id`,
      ),
    );
  }
}
