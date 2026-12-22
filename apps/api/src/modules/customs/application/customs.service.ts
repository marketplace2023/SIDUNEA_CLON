import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/cases";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "../../identity/index.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
const today = sql`(now() at time zone 'America/Caracas')::date`;
const evidence = sql`d.type_code in ('AGD-AGD-DOC-INF-002','AGD-SID-DOC-INF-001') and v.status in ('en_revision','aprobado')
and v.valid_until>=${today} and d.organization_id=core.current_org() and v.organization_id=d.organization_id`;
const contracts = sql`from agd.deposit_contracts c where c.counterparty_org_id=core.current_org() and c.status='vigente'`;
const agents = sql`from core.organizations where kind='agente_aduanal' and status='verificada'`;
function site(ctx: SessionContext) {
  return sql`(${ctx.recintoId ?? null}::uuid is null or m.recinto_id=${ctx.recintoId ?? null})`;
}
@Injectable()
export class CustomsService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}
  async save(ctx: SessionContext, action: string, query: SQL) {
    const result = await this.db.tx().execute(query);
    if (!result.rows[0])
      throw new AppError(
        422,
        "INVALID_STATE",
        "Comprueba la vigencia y los datos del registro.",
      );
    const item = schema.saved.parse(result.rows[0]);
    await this.audit.record(ctx, {
      action: "customs." + action,
      entityType: action.split(".")[0]!,
      entityId: item.id,
      result: "ok",
    });
    return item;
  }
  options(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const agreements = await tx.execute(
        sql`select c.id,c.code as label ${contracts} order by c.code`,
      );
      const documents =
        await tx.execute(sql`select v.id,d.code||' · '||d.title as label from docs.documents d
 join docs.document_versions v on v.id=d.current_version_id where ${evidence} order by d.code`);
      const brokers = await this.db.withMode("auth", "mandato_aduanero", () =>
        this.db
          .tx()
          .execute(
            sql`select id,legal_name||' · '||tax_id as label ${agents} order by legal_name`,
          ),
      );
      return schema.options.parse({
        contracts: agreements.rows,
        documents: documents.rows,
        agents: brokers.rows,
      });
    });
  }
  workspace(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const mandates =
        await tx.execute(sql`select m.id,m.contract_code as contract,m.agent_name as agent,m.agent_license as license,
 m.powers,m.valid_from::text as "from",m.valid_until::text as until,m.document_id as "documentId",m.version_id as "versionId",
 case when m.status<>'revocado' and m.valid_until<${today} then 'vencido' else m.status end as status,
 core.mandate_active(m.id) as active,m.row_version as "rowVersion" from customs.mandates m where ${site(ctx)} order by m.id desc`);
      const cases = await tx.execute(
        sql`select m.id,m.code,m.mandate_id as "mandateId",m.status from customs.customs_cases m where ${site(ctx)} order by m.id desc`,
      );
      const bills =
        await tx.execute(sql`select b.id,b.case_id as "caseId",b.number,b.issuer_name as issuer,b.issued_on::text as "issuedOn",
 b.port_of_loading as loading,b.port_of_discharge as discharge,b.goods_description as goods,b.packages::text,b.uom_code as uom,
 b.gross_weight_kg::text as weight from customs.bills_of_lading b join customs.customs_cases m on m.id=b.case_id where ${site(ctx)} order by b.id desc`);
      const links =
        await tx.execute(sql`select l.id,l.case_id as "caseId",l.custody_code as custody,b.number,l.version_no as version,l.status,l.row_version as "rowVersion"
 from customs.custody_dossiers l join customs.customs_cases m on m.id=l.case_id join customs.bills_of_lading b on b.id=l.bl_id
 where ${site(ctx)} order by l.id desc`);
      const stock =
        await tx.execute(sql`select k.id,m.id as "caseId",k.code,l.bl_reference as reference,k.uom_code as uom,
 (k.received_qty+k.adjusted_qty-k.released_qty)::text as balance from customs.customs_cases m
 join agd.custody_records k on k.contract_id=m.contract_id join agd.inbound_lines l on l.id=k.inbound_line_id
 where ${site(ctx)} and m.organization_id=core.current_org()
 union all select k.id,m.id,k.code,k.reference,k.uom,k.balance from customs.customs_cases m
 cross join lateral core.agent_custody(m.id) k where m.agent_org_id=core.current_org() and ${site(ctx)} order by 1 desc`);
      return schema.workspace.parse({
        mandates: mandates.rows,
        cases: cases.rows,
        bills: bills.rows,
        links: links.rows,
        stock: stock.rows,
      });
    });
  }
  createMandate(ctx: SessionContext, b: Input<"mandateInput">) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const contract = (
        await tx.execute<{ owner: string }>(
          sql`select c.organization_id as owner ${contracts} and c.id=${b.contractId}`,
        )
      ).rows[0];
      const doc = (
        await tx.execute<{
          id: string;
        }>(sql`select d.id from docs.documents d join docs.document_versions v on v.id=d.current_version_id
 where ${evidence} and v.id=${b.versionId} and v.valid_until>=${b.until} and ${b.until}::date>=${today}
 and (v.valid_from is null or v.valid_from<=${b.from}) for share of d,v`)
      ).rows[0];
      if (!contract || !doc)
        throw new AppError(
          422,
          "INVALID_EVIDENCE",
          "Selecciona un contrato vigente y un documento que cubra las fechas del mandato.",
        );
      const agent = await this.db.withMode(
        "auth",
        "mandato_aduanero",
        async () =>
          (
            await this.db
              .tx()
              .execute<{ name: string }>(
                sql`select legal_name as name ${agents} and id=${b.agentId}`,
              )
          ).rows[0],
      );
      if (!agent) throw new AppError(422, "INVALID_AGENT");
      await tx.execute(sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until)
values(core.current_org(),${contract.owner},'document',${doc.id},'read','Revisión del mandato','mandato',${b.versionId},(${b.until}::date+1)::timestamp at time zone 'America/Caracas')`);
      return this.db.withOrganization(contract.owner, "mandato_aduanero", () =>
        this.save(
          ctx,
          "mandate.created",
          sql`
insert into customs.mandates(organization_id,counterparty_org_id,contract_id,recinto_id,contract_code,agent_org_id,agent_name,agent_license,powers,document_id,version_id,valid_from,valid_until,created_by)
select c.organization_id,c.counterparty_org_id,c.id,s.recinto_id,c.code,${b.agentId},${agent.name},${b.license},${sql.param(b.powers)},${doc.id},${b.versionId},${b.from},${b.until},${ctx.userId}
from agd.deposit_contracts c join agd.agd_sites s on s.id=c.site_id where c.id=${b.contractId} and c.counterparty_org_id=${ctx.orgId} and c.status='vigente' returning id`,
        ),
      );
    });
  }
  private async grant(mid: string, type: string, id: string) {
    await this.db.tx()
      .execute(sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_from,valid_until)
select organization_id,agent_org_id,${type},${id},'read','Representación aduanera','mandato',id,
 valid_from::timestamp at time zone 'America/Caracas',(valid_until+1)::timestamp at time zone 'America/Caracas' from customs.mandates where id=${mid}`);
  }
  reviewMandate(
    ctx: SessionContext,
    id: string,
    version: number,
    b: Input<"decision">,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const m = (
        await tx.execute<{
          rowVersion: number;
          creator: string;
          status: string;
        }>(sql`select row_version as "rowVersion",created_by as creator,status from customs.mandates m
 where id=${id} and organization_id=core.current_org() and ${site(ctx)} for update`)
      ).rows[0];
      if (!m) throw new AppError(404, "NOT_FOUND");
      assertVersion(m, version);
      if (m.creator === ctx.userId) throw new AppError(403, "SELF_REVIEW");
      if (m.status === "revocado" || (b.approve && m.status !== "pendiente"))
        throw new AppError(409, "INVALID_STATE");
      const result = await this.save(
        ctx,
        b.approve ? "mandate.approved" : "mandate.revoked",
        sql`update customs.mandates m set status=${b.approve ? "vigente" : "revocado"},
reviewed_by=${ctx.userId},row_version=row_version+1,updated_at=now() where id=${id}
and (not ${b.approve}::boolean or (valid_until>=${today} and exists(select 1 from docs.documents d join docs.document_versions v on v.id=d.current_version_id
where d.id=m.document_id and v.id=m.version_id and v.uploaded_by<>${ctx.userId} and v.status in ('aprobado','en_revision') and v.valid_until>=m.valid_until))) returning id`,
      );
      if (b.approve) await this.grant(id, "mandate", id);
      else
        await tx.execute(
          sql`update core.access_grants set revoked_at=now(),revoked_by=${ctx.userId} where source_id=${id} and source_type='mandato' and revoked_at is null`,
        );
      return result;
    });
  }

  async authorized(
    ctx: SessionContext,
    id: string,
    power: "crear" | "editar",
    work: (mid: string) => Promise<{ id: string }>,
  ) {
    const target =
      power === "crear"
        ? sql`m.id=${id}`
        : sql`exists(select 1 from customs.customs_cases c where c.id=${id} and c.mandate_id=m.id and c.status<>'cerrado')`;
    const m = (
      await this.db.tx().execute<{
        owner: string;
        id: string;
      }>(sql`select m.id,m.organization_id as owner from customs.mandates m where ${target} and ${site(ctx)}
 and (m.organization_id=core.current_org() or (m.agent_org_id=core.current_org() and ${power}=any(m.powers)))`)
    ).rows[0];
    if (!m)
      throw new AppError(
        403,
        "MANDATE_REQUIRED",
        "Hace falta un mandato vigente con esta facultad.",
      );
    return this.db.withOrganization(m.owner, "mandato_aduanero", async () => {
      const tx = this.db.tx();
      await tx.execute(
        sql`select id from customs.mandates where id=${m.id} for share`,
      );
      const active = await tx.execute(
        sql`select 1 where core.mandate_active(${m.id})`,
      );
      if (!active.rowCount) throw new AppError(403, "MANDATE_REQUIRED");
      return work(m.id);
    });
  }
  createCase(ctx: SessionContext, b: Input<"caseInput">) {
    return this.db.run(ctx, () =>
      this.authorized(ctx, b.mandateId, "crear", async (mid) => {
        const item = await this.save(
          ctx,
          "case.created",
          sql`insert into customs.customs_cases(organization_id,counterparty_org_id,contract_id,recinto_id,mandate_id,agent_org_id,code,created_by)
select m.organization_id,m.counterparty_org_id,m.contract_id,m.recinto_id,m.id,m.agent_org_id,${b.code},${ctx.userId}
from customs.mandates m join agd.deposit_contracts c on c.id=m.contract_id where m.id=${mid} and c.status='vigente' returning id`,
        );
        await this.grant(mid, "customs_case", item.id);
        return item;
      }),
    );
  }
  bill(ctx: SessionContext, id: string, b: Input<"billInput">) {
    if (b.caseId !== id) throw new AppError(422, "CASE_MISMATCH");
    return this.db.run(ctx, () =>
      this.authorized(ctx, id, "editar", async () => {
        await this.db
          .tx()
          .execute(
            sql`update customs.customs_cases set status=case when status='aprobado' then 'en_tramite' else status end where id=${id}`,
          );
        return this.save(
          ctx,
          "bill.created",
          sql`
insert into customs.bills_of_lading(organization_id,counterparty_org_id,case_id,number,issuer_name,issued_on,port_of_loading,port_of_discharge,goods_description,packages,uom_code,gross_weight_kg,created_by)
select c.organization_id,c.counterparty_org_id,c.id,${b.number},${b.issuer},${b.issuedOn},${b.loading},${b.discharge},${b.goods},${b.packages},${b.uom},${b.weight},${ctx.userId}
from customs.customs_cases c where c.id=${id} and ${b.issuedOn}::date<=${today} and exists(select 1 from core.uom where code=${b.uom}) returning id`,
        );
      }),
    );
  }
  private async lock(caseId: string, custodyId: string) {
    const tx = this.db.tx();
    await tx.execute(
      sql`select id from customs.customs_cases where id=${caseId} for update`,
    );
    const found =
      await tx.execute(sql`select k.id from agd.custody_records k join customs.customs_cases c on c.contract_id=k.contract_id
and c.organization_id=k.organization_id and c.counterparty_org_id=k.counterparty_org_id where k.id=${custodyId} and c.id=${caseId} for update of k`);
    if (!found.rowCount) throw new AppError(422, "CUSTODY_MISMATCH");
  }
  propose(ctx: SessionContext, b: Input<"dossierInput">) {
    return this.db.run(ctx, () =>
      this.authorized(ctx, b.caseId, "editar", async () => {
        await this.lock(b.caseId, b.custodyId);
        return this.save(
          ctx,
          "dossier.proposed",
          sql`insert into customs.custody_dossiers(organization_id,counterparty_org_id,case_id,bl_id,custody_id,custody_code,version_no,proposed_by,created_by)
select k.organization_id,k.counterparty_org_id,h.case_id,h.id,k.id,k.code,1+coalesce((select max(version_no) from customs.custody_dossiers where custody_id=k.id),0),${ctx.userId},${ctx.userId}
from agd.custody_records k join customs.bills_of_lading h on h.uom_code=k.uom_code join agd.inbound_lines l on l.id=k.inbound_line_id
where h.case_id=${b.caseId} and h.id=${b.blId} and k.id=${b.custodyId} and ((${ctx.orgId}=k.organization_id and nullif(trim(l.bl_reference),'') is null) or upper(trim(l.bl_reference))=h.number)
and not exists(select 1 from customs.custody_dossiers where custody_id=k.id and (status='propuesto' or (status='vigente' and bl_id=h.id))) returning id`,
        );
      }),
    );
  }
  reviewLink(
    ctx: SessionContext,
    id: string,
    version: number,
    b: Input<"decision">,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const link = (
        await tx.execute<{
          caseId: string;
          custodyId: string;
          proposer: string;
        }>(sql`select l.case_id as "caseId",l.custody_id as "custodyId",l.proposed_by as proposer
from customs.custody_dossiers l join customs.customs_cases m on m.id=l.case_id where l.id=${id} and m.organization_id=core.current_org() and ${site(ctx)}`)
      ).rows[0];
      if (!link) throw new AppError(404, "NOT_FOUND");
      if (link.proposer === ctx.userId)
        throw new AppError(
          403,
          "SELF_REVIEW",
          "Otra persona debe revisar el vínculo.",
        );
      await this.lock(link.caseId, link.custodyId);
      if (b.approve)
        await tx.execute(
          sql`update customs.custody_dossiers set status='reemplazado',row_version=row_version+1,updated_at=now() where custody_id=${link.custodyId} and status='vigente'`,
        );
      return this.save(
        ctx,
        b.approve ? "dossier.approved" : "dossier.rejected",
        sql`update customs.custody_dossiers set status=${b.approve ? "vigente" : "rechazado"},reviewed_by=${ctx.userId},
reviewed_at=now(),updated_at=now(),row_version=row_version+1 where id=${id} and status='propuesto' and row_version=${version} returning id`,
      );
    });
  }
}
