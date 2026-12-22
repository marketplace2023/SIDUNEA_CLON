import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/selectivity";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { fineColumns } from "./declaration-records.js";
import { OperationsService } from "./operations.service.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
const instant = (column: SQL) => sql`to_json(${column})#>>'{}'`;
function own(ctx: SessionContext) {
  if (!ctx.orgId || ctx.orgKind !== "agd") throw new AppError(403, "FORBIDDEN");
  return ctx.orgId;
}
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}

@Injectable()
export class SelectivityService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  workspace(ctx: SessionContext) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const matrices = await this
        .rows(sql`select m.id,m.version_no as version,m.status,m.blue_from as "blueFrom",m.yellow_from as "yellowFrom",m.red_from as "redFrom",m.source,m.drafted_by=${ctx.userId} as mine,${instant(sql`m.approved_at`)} as "approvedAt",
(select coalesce(json_agg(json_build_object('criterion',r.criterion,'value',r.value,'currency',r.currency,'points',r.points,'minChannel',r.min_channel) order by r.line_no),'[]') from customs.risk_rules r where r.matrix_id=m.id) as rules
from customs.risk_matrices m where m.status in ('vigente','borrador')`);
      const assignments = await this
        .rows(sql`select s.id,s.case_id as "caseId",c.code as "case",d.registry_number as declaration,b.number as bill,d.consignee_tax_id as consignee,s.reference,s.channel,
${instant(sql`s.assigned_at`)} as "assignedAt",s.inspector_name as inspector,coalesce(s.inspector_id=${ctx.userId},false) as mine,${instant(sql`s.released_at`)} as "releasedAt",s.official_channel as official,
${instant(sql`s.confront_due`)} as "confrontDue",${instant(sql`s.confronted_at`)} as "confrontedAt",s.inspect_on::text as "inspectOn",d.origin_country as origin,
(select json_agg(json_build_object('line',l.line_no,'declared',l.line_no,'description',l.description,'quantity',l.quantity::text,'uom',l.uom_code,'weight',l.weight_kg::text,'tariff',l.tariff_code,'fob',l.fob::text,'freight',l.freight::text,'insurance',l.insurance::text) order by l.line_no) from customs.declaration_lines l where l.declaration_id=d.id) as lines,
(select json_build_object('number',a.number,'result',a.result,'findings',a.findings) from customs.recognition_acts a where a.declaration_id=d.id) as act,
d.cif::text,d.currency,e.score,e.reasons,(select string_agg(distinct l.tariff_code,', ') from customs.declaration_lines l where l.declaration_id=d.id) as tariffs,d.packages::text,d.gross_weight_kg::text as weight,
case when e.audited_at is not null then json_build_object('result',e.audit_result,'note',e.audit_note,'at',e.audited_at) end as audit
from customs.selectivity s join customs.declarations d on d.id=s.declaration_id join customs.customs_cases c on c.id=s.case_id
join customs.bills_of_lading b on b.id=d.bl_id join customs.risk_evaluations e on e.declaration_id=d.id
where s.organization_id=${org} order by s.released_at is null desc,s.id desc limit 300`);
      const profiles = await this
        .rows(sql`select e.id,c.code as "case",d.registry_number as declaration,b.number as bill,e.channel,e.score,e.reasons
from customs.risk_evaluations e join customs.declarations d on d.id=e.declaration_id join customs.customs_cases c on c.id=e.case_id join customs.bills_of_lading b on b.id=d.bl_id
where d.kind='DAI' and not exists(select from customs.declarations u where u.bl_id=d.bl_id and u.kind='DUA' and u.status='validada') order by e.score desc,e.id desc limit 100`);
      const inspectors = await this.rows(
        sql`select id,name,pending::int from core.customs_inspectors() order by name`,
      );
      const fines = await this
        .rows(sql`select ${fineColumns},c.code as "case",d.registry_number as declaration,b.number as bill,d.consignee_tax_id as consignee,a.number as act,a.findings
from customs.fines f join customs.declarations d on d.id=f.declaration_id join customs.customs_cases c on c.id=f.case_id join customs.bills_of_lading b on b.id=d.bl_id
left join customs.recognition_acts a on a.id=f.act_id where f.organization_id=${org} order by f.status='propuesta' desc,f.id desc limit 300`);
      return schema.selectivityWorkspace.parse({
        matrix: matrices.find((m) => m.status === "vigente") ?? null,
        draft: matrices.find((m) => m.status === "borrador") ?? null,
        assignments,
        profiles,
        fines,
        inspectors,
      });
    });
  }
  // Solo hay un borrador: guardar de nuevo lo reemplaza y conserva su número de versión.
  draft(ctx: SessionContext, b: Input<"matrixInput">) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      await this.rows(
        sql`select pg_advisory_xact_lock(hashtextextended(${"risk" + org},45))`,
      );
      await this.rows(
        sql`delete from customs.risk_matrices where organization_id=${org} and status='borrador'`,
      );
      const item = await this.customs.save(
        ctx,
        "risk_matrix.drafted",
        sql`insert into customs.risk_matrices(organization_id,version_no,blue_from,yellow_from,red_from,source,drafted_by)
select ${org},coalesce(max(version_no),0)+1,${b.blueFrom},${b.yellowFrom},${b.redFrom},${b.source},${ctx.userId} from customs.risk_matrices where organization_id=${org} returning id`,
      );
      const rules = await this
        .rows(sql`insert into customs.risk_rules(organization_id,matrix_id,line_no,criterion,value,currency,points,min_channel)
select ${org},${item.id},n,x->>'criterion',x->>'value',m.code,(x->>'points')::int,x->>'minChannel'
from jsonb_array_elements(${JSON.stringify(b.rules)}::jsonb) with ordinality a(x,n) left join core.currencies m on m.code=x->>'currency'
where x->>'currency' is null or m.code is not null returning id`);
      if (rules.length !== b.rules.length)
        invalid("Revisa la moneda de las reglas por valor.");
      return item;
    });
  }
  publish(ctx: SessionContext, id: string) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const ready = await this.rows(
        sql`select id from customs.risk_matrices where id=${id} and organization_id=${org} for update`,
      );
      if (!ready.length) throw new AppError(404, "NOT_FOUND");
      await this.rows(
        sql`update customs.risk_matrices set status='reemplazada',updated_at=now() where organization_id=${org} and status='vigente' and exists(select from customs.risk_matrices where id=${id} and status='borrador')`,
      );
      return this.customs.save(
        ctx,
        "risk_matrix.published",
        sql`update customs.risk_matrices set status='vigente',approved_by=${ctx.userId},approved_at=now(),updated_at=now() where id=${id} and status='borrador' and drafted_by<>${ctx.userId} returning id`,
      );
    });
  }
  assign(ctx: SessionContext, id: string, b: Input<"inspectorInput">) {
    return this.operations.change(
      ctx,
      id,
      "Reconocedor asignado",
      () =>
        this.customs.save(
          ctx,
          "selectivity.assigned",
          sql`update customs.selectivity s set inspector_id=i.id,inspector_name=i.name,updated_at=now() from core.customs_inspectors() i where s.id=${id} and i.id=${b.userId} and s.released_at is null returning s.id`,
        ),
      true,
      "selectivity",
    );
  }
  // Control posterior del canal azul. No detiene la salida.
  audit(ctx: SessionContext, id: string, b: Input<"auditInput">) {
    const org = own(ctx);
    return this.db.run(ctx, async () => {
      const [target] = await this.rows(
        sql`select declaration_id as declaration from customs.selectivity where id=${id} and organization_id=${org}`,
      );
      if (!target) throw new AppError(404, "NOT_FOUND");
      return this.customs.save(
        ctx,
        "selectivity.audited",
        sql`update customs.risk_evaluations set audited_at=now(),audited_by=${ctx.userId},audit_result=${b.result},audit_note=${b.note},updated_at=now() where declaration_id=${target.declaration} and channel='azul' and audited_at is null returning id`,
      );
    });
  }
  // Canal real cuando el trámite se hace fuera. No sustituye al interno.
  official(ctx: SessionContext, id: string, b: Input<"officialChannel">) {
    return this.operations.change(
      ctx,
      id,
      "Canal oficial anotado",
      async (c) => {
        const doc = await this.operations.document(ctx, b.versionId, c);
        return this.customs.save(
          ctx,
          "selectivity.official",
          sql`update customs.selectivity set official_channel=${b.channel},official_document_id=${doc.id},updated_at=now() where id=${id} and official_channel is null returning id`,
        );
      },
      false,
      "selectivity",
    );
  }
}
