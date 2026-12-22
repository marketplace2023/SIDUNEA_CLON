import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/operations";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import { Outbox } from "../../../platform/events/outbox.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { DeclarationRecords } from "./declaration-records.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
type Case = {
  id: string;
  owner: string;
  customer: string;
  agent: string;
  status: string;
  regime: string | null;
  mandate: string;
};
type Result = { id: string };
const today = sql`(now() at time zone 'America/Caracas')::date`;
const validDoc = sql`v.status='aprobado' and d.current_version_id=v.id and (v.valid_from is null or v.valid_from<=${today}) and (v.valid_until is null or v.valid_until>=${today})`;
function scope(ctx: SessionContext) {
  return sql`(${ctx.recintoId ?? null}::uuid is null or c.recinto_id=${ctx.recintoId ?? null})`;
}
function own(ctx: SessionContext) {
  if (!ctx.orgId || ctx.orgKind !== "agd") throw new AppError(403, "FORBIDDEN");
  return ctx.orgId;
}
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}
function checkDates(b: { from: string; until?: string }) {
  if (b.until && b.until < b.from) invalid("Revisa las fechas de vigencia.");
}
const collections = {
  declaration: sql`customs.declarations`,
  requirement: sql`customs.case_requirements`,
  event: sql`customs.official_status_events`,
  issue: sql`customs.case_discrepancies`,
  selectivity: sql`customs.selectivity`,
  fine: sql`customs.fines`,
  bulletin: sql`fiscal.liquidation_bulletins`,
  payment: sql`customs.duty_payments`,
  exitPass: sql`customs.exit_passes`,
  transit: sql`customs.transit_operations`,
  account: sql`customs.bonded_accounts`,
  permit: sql`customs.export_permits`,
  inspectionRequest: sql`customs.inspection_requests`,
} as const;
@Injectable()
export class OperationsService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly outbox: Outbox,
    private readonly records: DeclarationRecords,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  private async findCase(ctx: SessionContext, id: string, lock = false) {
    const item = (
      await this.db.tx()
        .execute<Case>(sql`select c.id,c.organization_id as owner,c.counterparty_org_id as customer,c.agent_org_id as agent,c.status,c.regime_rule_id as regime,c.mandate_id as mandate
from customs.customs_cases c where c.id=${id} and ${scope(ctx)} ${lock ? sql`for update` : sql``}`)
    ).rows[0];
    if (!item) throw new AppError(404, "NOT_FOUND");
    return item;
  }
  change(
    ctx: SessionContext,
    id: string,
    action: string,
    work: (c: Case) => Promise<Result>,
    review = false,
    collection?: keyof typeof collections,
  ) {
    return this.db.run(ctx, async () => {
      let caseId = id;
      if (collection) {
        const target = (
          await this.db
            .tx()
            .execute<{ case_id: string }>(
              sql`select case_id from ${collections[collection]} where id=${id}`,
            )
        ).rows[0];
        if (!target) throw new AppError(404, "NOT_FOUND");
        caseId = target.case_id;
      }
      const apply = async () => {
        const c = await this.findCase(ctx, caseId, true);
        if (c.status === "cerrado") invalid("El expediente ya está cerrado.");
        const result = await work(c);
        if (c.status === "aprobado" && !review) {
          await this.db
            .tx()
            .execute(
              sql`update customs.customs_cases set status='en_tramite' where id=${c.id} and status='aprobado'`,
            );
        }
        await this.history(ctx, c, action, result.id);
        await this.reconcile(c);
        // En cuanto la DUA queda saldada se emite su pase de salida o, si es de depósito, se abre su cuenta suspensiva.
        const [passes] = await this.rows(
          sql`select customs.issue_exit_passes(${c.id}) as issued,customs.open_bonded_accounts(${c.id}) as opened`,
        );
        if (Number(passes?.issued) > 0)
          await this.emit(c.owner, c.id, "exit.issued");
        const [bond] = await this.rows(
          sql`select customs.bond_overdrawn(${c.id}) as excess`,
        );
        if (bond?.excess)
          invalid(
            "Supera el saldo de la cuenta suspensiva: " +
              String(bond.excess) +
              ".",
          );
        return result;
      };
      if (review) {
        own(ctx);
        return apply();
      }
      return this.customs.authorized(ctx, caseId, "editar", apply);
    });
  }
  private async history(
    ctx: SessionContext,
    c: Case,
    action: string,
    id: string,
  ) {
    await this.db.tx()
      .execute(sql`insert into customs.case_history(organization_id,counterparty_org_id,case_id,action,resource_id,created_by)
values(${c.owner},${c.customer},${c.id},${action},${id},${ctx.userId})`);
  }
  emit(org: string, id: string, name: string) {
    return this.outbox.emit({
      organizationId: org,
      aggregateId: id,
      aggregateType: "customs_case",
      name: "customs." + name,
      version: 1,
      payload: { caseId: id },
    });
  }
  // Con representación, el documento queda visible para el AGD, el cliente y el agente mientras dure el mandato.
  async document(
    ctx: SessionContext,
    versionId: string,
    c?: Pick<Case, "agent" | "mandate">,
  ) {
    if (c && ctx.orgId === c.agent) {
      return this.db.withOrganization(c.agent, "mandato_aduanero", async () => {
        const doc = (
          await this.db
            .tx()
            .execute<{ id: string; type: string }>(
              sql`select d.id,d.type_code as type from docs.documents d join docs.document_versions v on v.document_id=d.id where v.id=${versionId} and ${validDoc} and d.organization_id=core.current_org() for share of v,d`,
            )
        ).rows[0];
        if (!doc) invalid("Selecciona un documento aprobado de la agencia.");
        await this.db.tx()
          .execute(sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until)
select core.current_org(),g.org,'document',${doc.id},'read','Evidencia aportada al expediente','mandato',m.id,(m.valid_until+1)::timestamp at time zone 'America/Caracas'
from customs.mandates m cross join lateral (values(m.organization_id),(m.counterparty_org_id)) g(org)
where m.id=${c.mandate} and m.agent_org_id=core.current_org() and core.mandate_active(m.id)
and not exists(select 1 from core.access_grants where source_id=m.id and resource_id=${doc.id} and grantee_org_id=g.org and revoked_at is null)`);
        return doc;
      });
    }
    const doc = (
      await this.db.tx().execute<{
        id: string;
        type: string;
      }>(sql`select d.id,d.type_code as type from docs.documents d join docs.document_versions v on v.document_id=d.id
where v.id=${versionId} and ${validDoc} and d.organization_id=core.current_org() and core.current_org()=${ctx.orgId} for share of d,v`)
    ).rows[0];
    if (!doc) invalid("Selecciona una versión aprobada y vigente del AGD.");
    if (c) await this.share(doc.id, c);
    return doc;
  }
  // El cliente y el agente ven la evidencia del AGD mientras dure el mandato.
  async share(document: string, c: Pick<Case, "mandate">) {
    await this.db.tx()
      .execute(sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until)
select m.organization_id,g.org,'document',${document},'read','Evidencia aduanera','mandato',m.id,(m.valid_until+1)::timestamp at time zone 'America/Caracas'
from customs.mandates m cross join lateral (values(m.agent_org_id),(m.counterparty_org_id)) g(org)
where m.id=${c.mandate} and core.mandate_active(m.id) and not exists(select 1 from core.access_grants where source_id=m.id and resource_id=${document} and grantee_org_id=g.org and revoked_at is null)`);
  }
  catalog(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const rules = await this
        .rows(sql`select id,regime_code||' · '||name||' v'||version_no as title,
case when status='vigente' and not (${today} between valid_from and coalesce(valid_until,'infinity')) then 'fuera de vigencia' else status end as status,
legal_source||' · '||valid_from as note from customs.regime_rule_versions where organization_id=core.current_org() or (is_public and organization_id in (select organization_id from customs.customs_cases)) order by id desc`);
      const permits = await this.rows(
        sql`select id,code||' · '||tariff_prefix||' · '||document_type_code||' v'||version_no as title,case when approved_by is null then 'borrador' when valid_until<${today} then 'vencido' else 'publicado' end as status,legal_source as note from customs.permit_requirements where organization_id=core.current_org() or (is_public and organization_id in (select organization_id from customs.customs_cases)) order by id desc`,
      );
      const types = await this.rows(
        sql`select code as id,name as title from docs.document_types order by code`,
      );
      const documents = await this.rows(
        sql`select v.id,d.title||' · '||d.code as title,d.type_code as status from docs.documents d join docs.document_versions v on d.id=v.document_id where ${validDoc} and d.organization_id=core.current_org() order by d.id desc`,
      );
      const stock =
        ctx.orgKind === "agd"
          ? await this
              .rows(sql`select k.id,k.code||' · '||l.description as title,k.status from agd.custody_records k join agd.inbound_lines l on l.id=k.inbound_line_id
join agd.deposit_contracts a on a.id=k.contract_id join agd.agd_sites c on c.id=a.site_id where k.organization_id=core.current_org() and ${scope(ctx)}`)
          : [];
      const holds =
        ctx.orgKind === "agd"
          ? await this
              .rows(sql`select h.id,k.code||' · '||h.reason as title,h.origin as status from customs.customs_holds h join agd.custody_records k on k.id=h.custody_id
join agd.deposit_contracts a on a.id=k.contract_id join agd.agd_sites c on c.id=a.site_id where h.organization_id=core.current_org() and h.lifted_at is null and ${scope(ctx)}`)
          : [];
      return schema.catalog.parse({
        rules,
        permits,
        documents,
        types,
        stock,
        holds,
      });
    });
  }
  detail(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const c = await this.findCase(ctx, id);
      const transport = await this
        .rows(sql`select t.bl_id as id,b.number as title,case when t.status is null then 'sin manifiesto' when not t.consignee_ok then 'otro consignatario' when t.status='registrado' then 'arribo confirmado' else 'en memoria' end as status,
concat_ws(' · ',t.registry_number,case when t.consignee_ok then t.packages::float8||' '||t.uom||' · '||t.weight::float8||' kg' end,'Llegada '||to_char(coalesce(t.arrived_at,t.eta) at time zone 'America/Caracas','DD/MM/YYYY HH24:MI')) as note
from core.case_transport(${id}) t join customs.bills_of_lading b on b.id=t.bl_id order by b.id`);
      const offices = await this.rows(
        sql`select code as id,code||' · '||name as title from customs.customs_offices order by code`,
      );
      const deadlines = await this.records.deadlines(id);
      const declarations = await this.records.list(id, ctx.userId);
      const requirements = await this
        .rows(sql`select r.id,t.name||' · '||r.needed_for as title,case when r.status='conforme' and not coalesce(${validDoc},false) then 'vencido' when r.waiver_requested_by is not null and r.status='pendiente' then 'justificación pendiente' else r.status end as status,
r.document_type_code||case when r.is_critical then ' · crítico' else '' end||coalesce(' · '||r.waiver_reason,'') as note,r.version_id as "versionId" from customs.case_requirements r join docs.document_types t on t.code=r.document_type_code left join docs.documents d on d.id=r.document_id left join docs.document_versions v on v.id=r.version_id where r.case_id=${id}`);
      const events = await this
        .rows(sql`select e.id,e.official_reference as title,case when e.status='conforme' and not coalesce(${validDoc},false) then 'vencido' else e.status end as status,
to_char(e.occurred_at at time zone 'America/Caracas','DD/MM/YYYY HH24:MI') as note,e.version_id as "versionId"
from customs.official_status_events e
left join docs.documents d on d.id=e.document_id left join docs.document_versions v on v.id=e.version_id where e.case_id=${id} order by e.id desc`);
      const holds = await this.rows(
        sql`select id,reason as title,case when lifted_at is null then origin else 'levantada' end as status from customs.customs_holds where case_id=${id}`,
      );
      const issues = await this.rows(
        sql`select id,kind as title,status,'Esperado '||expected||' · registrado '||found||coalesce(' · '||resolution,'') as note from customs.case_discrepancies where case_id=${id} order by id desc`,
      );
      const history = await this.rows(
        sql`select id,action as title,created_at::text as status from customs.case_history where case_id=${id} order by id desc`,
      );
      const state = (
        await this.rows(
          sql`select c.phase,r.name||' v'||r.version_no as regime,r.direction from customs.customs_cases c left join customs.regime_rule_versions r on r.id=c.regime_rule_id where c.id=${id}`,
        )
      )[0];
      const exports = await this.rows(
        sql`select d.id,d.registry_number||' · '||b.number as title from customs.declarations d join customs.bills_of_lading b on b.id=d.bl_id
where d.procedure='exportacion' and d.status='validada' and d.counterparty_org_id=${c.customer} order by d.id desc limit 100`,
      );
      const expired = [...requirements, ...events].some(
        (row) => row.status === "vencido",
      );
      return schema.detail.parse({
        ...state,
        status: expired ? "observado" : c.status,
        transport,
        deadlines,
        offices,
        requirements,
        declarations,
        events,
        holds,
        issues,
        history,
        exports,
      });
    });
  }

  regime(ctx: SessionContext, b: Input<"regime">) {
    const org = own(ctx);
    checkDates(b);
    return this.db.run(ctx, async () => {
      const rule = await this.customs.save(
        ctx,
        "regime.drafted",
        sql`insert into customs.regime_rule_versions(organization_id,regime_code,name,version_no,direction,legal_source,valid_from,valid_until,drafted_by)
select ${org},${b.code},${b.name},coalesce(max(version_no),0)+1,${b.direction},${b.source},${b.from},${b.until ?? null},${ctx.userId} from customs.regime_rule_versions where organization_id=${org} and regime_code=${b.code} returning id`,
      );
      for (const r of b.requirements)
        await this.customs.save(
          ctx,
          "regime.requirement",
          sql`insert into customs.regime_requirements(organization_id,regime_rule_id,document_type_code,is_critical,needed_for)
select ${org},${rule.id},code,${r.critical},${r.stage} from docs.document_types where code=${r.type} returning id`,
        );
      return rule;
    });
  }
  permit(ctx: SessionContext, b: Input<"permit">) {
    const org = own(ctx);
    checkDates(b);
    return this.db.run(ctx, () =>
      this.customs.save(
        ctx,
        "permit.drafted",
        sql`insert into customs.permit_requirements(organization_id,code,version_no,tariff_prefix,regime_code,document_type_code,legal_source,valid_from,valid_until,drafted_by)
select ${org},${b.code},(select coalesce(max(version_no),0)+1 from customs.permit_requirements where organization_id=${org} and code=${b.code}),${b.prefix},${b.regime ?? null},code,${b.source},${b.from},${b.until ?? null},${ctx.userId} from docs.document_types where code=${b.type} returning id`,
      ),
    );
  }
  publish(ctx: SessionContext, id: string) {
    return this.publishRule(ctx, id, false);
  }
  publishPermit(ctx: SessionContext, id: string) {
    return this.publishRule(ctx, id, true);
  }
  private publishRule(ctx: SessionContext, id: string, permit: boolean) {
    const org = own(ctx);
    const table = sql.identifier(
      permit ? "permit_requirements" : "regime_rule_versions",
    );
    const code = sql.identifier(permit ? "code" : "regime_code");
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${org},42))`,
      );
      const saved = await this.customs.save(
        ctx,
        "rule.published",
        sql`update customs.${table} a set approved_by=${ctx.userId},is_public=true ${permit ? sql`` : sql`,status='vigente'`}
where id=${id} and organization_id=${org} and approved_by is null and drafted_by<>${ctx.userId} and coalesce(valid_until,'infinity')>=${today}
and not exists(select 1 from customs.${table} old where old.organization_id=a.organization_id and old.${code}=a.${code} and old.approved_by is not null and (old.version_no>=a.version_no or old.valid_from>=a.valid_from)) returning id`,
      );
      await tx.execute(sql`update customs.${table} old set valid_until=a.valid_from-1 from customs.${table} a where a.id=${id} and old.organization_id=a.organization_id and old.${code}=a.${code}
and old.approved_by is not null and old.id<>a.id and coalesce(old.valid_until,'infinity')>=a.valid_from`);
      if (!permit)
        await tx.execute(
          sql`update customs.regime_requirements set is_public=true where regime_rule_id=${id}`,
        );
      return saved;
    });
  }
  start(ctx: SessionContext, id: string, b: Input<"selection">) {
    return this.change(ctx, id, "Régimen seleccionado", async (c) => {
      const item = await this.customs.save(
        ctx,
        "case.started",
        sql`update customs.customs_cases c set regime_rule_id=r.id,status='en_tramite' from customs.regime_rule_versions r
where c.id=${id} and c.regime_rule_id is null and r.id=${b.ruleId} and r.organization_id=c.organization_id and r.status='vigente' and ${today} between r.valid_from and coalesce(r.valid_until,'infinity') returning c.id`,
      );
      await this.db.tx()
        .execute(sql`insert into customs.case_requirements(organization_id,counterparty_org_id,case_id,document_type_code,origin,is_critical,needed_for)
select ${c.owner},${c.customer},${id},document_type_code,'regimen',is_critical,needed_for from customs.regime_requirements where regime_rule_id=${b.ruleId}`);
      await this.emit(c.owner, id, "case.opened");
      return item;
    });
  }
  requirement(ctx: SessionContext, id: string, b: Input<"requirement">) {
    own(ctx);
    return this.change(
      ctx,
      id,
      "Requisito añadido",
      async (c) => {
        if (!c.regime) invalid("Selecciona primero un régimen.");
        return this.customs.save(
          ctx,
          "requirement.created",
          sql`insert into customs.case_requirements(organization_id,counterparty_org_id,case_id,document_type_code,origin,is_critical,needed_for)
select ${c.owner},${c.customer},${id},code,'manual',${b.critical},${b.stage} from docs.document_types where code=${b.type} returning id`,
        );
      },
      true,
    );
  }
  provide(ctx: SessionContext, id: string, b: Input<"evidence">) {
    return this.change(
      ctx,
      id,
      "Documento vinculado",
      async (c) => {
        const doc = await this.document(ctx, b.versionId, c);
        return this.customs.save(
          ctx,
          "requirement.document",
          sql`update customs.case_requirements set document_id=${doc.id},version_id=${b.versionId},status='conforme',waiver_reason=null,waiver_requested_by=null,waived_by=null where id=${id} and document_type_code=${doc.type} returning id`,
        );
      },
      false,
      "requirement",
    );
  }
  waiver(ctx: SessionContext, id: string, b: Input<"reason">) {
    return this.change(
      ctx,
      id,
      "Solicitud de no aplicación",
      () =>
        this.customs.save(
          ctx,
          "requirement.waiver_requested",
          sql`update customs.case_requirements set waiver_reason=${b.reason},waiver_requested_by=${ctx.userId} where id=${id} and status='pendiente' and waiver_requested_by is null returning id`,
        ),
      false,
      "requirement",
    );
  }
  waive(ctx: SessionContext, id: string) {
    return this.change(
      ctx,
      id,
      "No aplicación aprobada",
      () =>
        this.customs.save(
          ctx,
          "requirement.waived",
          sql`update customs.case_requirements set status='no_aplica',waived_by=${ctx.userId} where id=${id} and status='pendiente' and waiver_requested_by<>${ctx.userId} returning id`,
        ),
      true,
      "requirement",
    );
  }
  record(ctx: SessionContext, id: string, b: Input<"event">) {
    return this.change(ctx, id, "Hecho oficial aportado", async (c) => {
      const doc = await this.document(ctx, b.versionId, c);
      return this.customs.save(
        ctx,
        "event.recorded",
        sql`insert into customs.official_status_events(organization_id,counterparty_org_id,case_id,kind,official_reference,occurred_at,document_id,version_id,recorded_by)
select ${c.owner},${c.customer},${id},'otro',${b.reference},${b.occurredAt},${doc.id},${b.versionId},${ctx.userId} where ${b.occurredAt}::timestamptz<=now() returning id`,
      );
    });
  }
  reviewEvent(ctx: SessionContext, id: string, b: Input<"decision">) {
    return this.change(
      ctx,
      id,
      "Evidencia revisada",
      async (c) => {
        const tx = this.db.tx();
        const item = await this.customs.save(
          ctx,
          "event.reviewed",
          sql`update customs.official_status_events e set reviewed_by=${ctx.userId},reviewed_at=now(),status=${b.approve ? "conforme" : "observado"}
from docs.document_versions v join docs.documents d on d.id=v.document_id where e.id=${id} and e.status='pendiente' and e.recorded_by<>${ctx.userId} and e.version_id=v.id and v.uploaded_by<>${ctx.userId} and (not ${b.approve}::boolean or ${validDoc}) returning e.id`,
        );
        if (b.approve)
          await tx.execute(
            sql`update customs.customs_cases c set phase=greatest(phase,3) from customs.official_status_events e where e.id=${id} and c.id=e.case_id`,
          );
        await this.emit(c.owner, c.id, "evidence.reviewed");
        return item;
      },
      true,
      "event",
    );
  }
  private async holdTarget(
    ctx: SessionContext,
    caseId: string | null,
    custodyId: string | null,
  ) {
    if (caseId) return this.findCase(ctx, caseId, true);
    await this.db
      .tx()
      .execute(
        sql`select c.id from customs.customs_cases c join customs.custody_dossiers l on l.case_id=c.id where l.custody_id=${custodyId} and l.status='vigente' and c.organization_id=core.current_org() and ${scope(ctx)} for update of c`,
      );
    const k = (
      await this.db.tx().execute<{
        customer: string;
      }>(sql`select k.counterparty_org_id as customer from agd.custody_records k join agd.deposit_contracts a on a.id=k.contract_id join agd.agd_sites c on c.id=a.site_id
where k.id=${custodyId} and k.organization_id=core.current_org() and ${scope(ctx)} for update of k`)
    ).rows[0];
    if (!k) throw new AppError(404, "NOT_FOUND");
    return k;
  }
  hold(ctx: SessionContext, b: Input<"hold">) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const target = await this.holdTarget(
        ctx,
        b.caseId ?? null,
        b.custodyId ?? null,
      );
      const doc = b.versionId ? await this.document(ctx, b.versionId) : null;
      const item = await this.customs.save(
        ctx,
        "hold.placed",
        sql`insert into customs.customs_holds(organization_id,counterparty_org_id,case_id,custody_id,origin,reason,quantity,document_id,version_id,placed_by)
values(${org},${target.customer},${b.caseId ?? null},${b.custodyId ?? null},${b.origin},${b.reason},${b.quantity ?? null},${doc?.id ?? null},${b.versionId ?? null},${ctx.userId}) returning id`,
      );
      await this.holdChanged(
        ctx,
        b.caseId ?? null,
        b.custodyId ?? null,
        item.id,
        "placed",
      );
      return item;
    });
  }
  lift(ctx: SessionContext, id: string, b: Input<"lift">) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const h = (
        await this.db.tx().execute<{
          case_id: string | null;
          custody_id: string | null;
          origin: string;
        }>(sql`select case_id,custody_id,origin from customs.customs_holds where id=${id} and organization_id=${org}`)
      ).rows[0];
      if (!h) throw new AppError(404, "NOT_FOUND");
      await this.holdTarget(ctx, h.case_id, h.custody_id);
      const doc = b.versionId ? await this.document(ctx, b.versionId) : null;
      if (h.origin === "oficial" && !doc)
        invalid("Adjunta el documento de levantamiento.");
      const item = await this.customs.save(
        ctx,
        "hold.lifted",
        sql`update customs.customs_holds set lifted_at=now(),lifted_by=${ctx.userId},lift_document_id=${doc?.id ?? null},lift_version_id=${b.versionId ?? null}
where id=${id} and lifted_at is null and placed_by<>${ctx.userId} and (origin<>'oficial' or version_id<>${b.versionId ?? null}) returning id`,
      );
      await this.holdChanged(ctx, h.case_id, h.custody_id, id, "lifted");
      return item;
    });
  }
  private async holdChanged(
    ctx: SessionContext,
    caseId: string | null,
    custodyId: string | null,
    id: string,
    action: string,
  ) {
    const org = own(ctx);
    await this.outbox.emit({
      organizationId: org,
      name: "customs.hold." + action,
      version: 1,
      aggregateType: "customs_hold",
      aggregateId: id,
      payload: { caseId, custodyId, holdId: id },
    });
    if (caseId) {
      const c = await this.findCase(ctx, caseId);
      await this.history(
        ctx,
        c,
        action === "placed" ? "Retención registrada" : "Retención levantada",
        id,
      );
      await this.reconcile(c);
    }
  }
  resolve(ctx: SessionContext, id: string, b: Input<"reason">) {
    return this.change(
      ctx,
      id,
      "Discrepancia aceptada",
      () =>
        this.customs.save(
          ctx,
          "issue.resolved",
          sql`update customs.case_discrepancies set status='aceptada',resolution=${b.reason},resolved_by=${ctx.userId} where id=${id} and status='abierta' returning id`,
        ),
      true,
      "issue",
    );
  }
  async requireConformity(id: string, stage: string) {
    const missing = await this
      .rows(sql`select t.name from customs.case_requirements r join docs.document_types t on t.code=r.document_type_code
left join docs.documents d on d.id=r.document_id left join docs.document_versions v on v.id=r.version_id
where r.case_id=${id} and r.is_critical and (${stage}='all' or r.needed_for=${stage}) and r.status<>'no_aplica' and not coalesce(r.status='conforme' and ${validDoc},false)`);
    if (missing.length)
      invalid(
        "Requisitos pendientes · " + missing.map((x) => x.name).join(", "),
      );
  }
  approve(ctx: SessionContext, id: string) {
    return this.change(
      ctx,
      id,
      "Revisión interna conforme",
      async (c) => {
        await this.requireConformity(id, "all");
        await this.reconcile(c);
        const blockers = await this.rows(sql`select reason from (values
('Régimen',${c.regime}::uuid is null),
('Conciliación o retención pendiente',exists(select 1 from customs.customs_cases where id=${id} and status='observado')),
('B/L sin DUA validada',not exists(select 1 from customs.bills_of_lading where case_id=${id}) or exists(select 1 from customs.bills_of_lading b where b.case_id=${id} and not exists(select 1 from customs.declarations d where d.bl_id=b.id and d.status='validada'))),
('Canal pendiente de reconocimiento',exists(select 1 from customs.selectivity where case_id=${id} and released_at is null)),
('Multa o boletín pendiente',exists(select 1 from customs.fines where case_id=${id} and status='propuesta') or exists(select 1 from fiscal.liquidation_runs r where r.case_id=${id} and r.total>0 and not exists(select 1 from fiscal.liquidation_bulletins l where l.declaration_id=r.declaration_id))),
('Pase de salida sin emitir: falta confirmar el pago del boletín',not exists(select 1 from customs.exit_passes where case_id=${id}))
) t(reason,blocked) where blocked`);
        if (blockers.length) invalid(blockers.map((x) => x.reason).join(" · "));
        return this.customs.save(
          ctx,
          "case.approved",
          sql`update customs.customs_cases set status='aprobado' where id=${id} and status='en_tramite' returning id`,
        );
      },
      true,
    );
  }
  private async reconcile(c: Case) {
    const tx = this.db.tx();
    await tx.execute(sql`select customs.reconcile_case(${c.id})`);
    if (
      c.status !== "observado" &&
      (
        await this.rows(
          sql`select 1 from customs.customs_cases where id=${c.id} and status='observado'`,
        )
      ).length
    )
      await this.emit(c.owner, c.id, "case.observed");
  }
}
