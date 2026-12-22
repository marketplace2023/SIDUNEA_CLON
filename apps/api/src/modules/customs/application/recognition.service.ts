import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/recognition";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { OperationsService } from "./operations.service.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}

@Injectable()
export class RecognitionService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  // El agente consigna el expediente físico. Llegar tarde no bloquea: queda a la vista frente al límite.
  confront(ctx: SessionContext, id: string, b: Input<"confrontationInput">) {
    return this.operations.change(
      ctx,
      id,
      "Expediente físico consignado",
      async () => {
        const [target] = await this.rows(
          sql`select d.transport_mode as mode from customs.selectivity s join customs.declarations d on d.id=s.declaration_id where s.id=${id}`,
        );
        const needed =
          schema.dossierSets[target?.mode as keyof typeof schema.dossierSets];
        if (b.sets < needed)
          invalid(`Esta vía exige ${needed} juegos del expediente.`);
        return this.customs.save(
          ctx,
          "selectivity.confronted",
          sql`update customs.selectivity set confronted_at=now(),confronted_by=${ctx.userId},dossier_sets=${b.sets},updated_at=now(),
inspect_on=case when channel='rojo' then core.add_business_days((now() at time zone 'America/Caracas')::date,(select amount from customs.deadline_rules where code='RECONOCIMIENTO')) end
where id=${id} and channel in ('amarillo','rojo') and confronted_at is null and released_at is null returning id`,
        );
      },
      false,
      "selectivity",
    );
  }
  // Acta de reconocimiento (Art. 66). Conforme redirige a verde (Art. 67); no conforme corrige la DUA (Art. 68) y propone multas.
  act(ctx: SessionContext, id: string, b: Input<"actInput">) {
    return this.operations.change(
      ctx,
      id,
      "Acta de reconocimiento " +
        (b.result === "conforme" ? "conforme" : "no conforme"),
      async (c) => {
        const [target] = await this.rows(
          sql`select s.declaration_id as declaration,s.released_at is null as retained,s.inspector_id=${ctx.userId} as mine,s.confronted_at is not null as confronted,
s.channel='azul' and coalesce(e.audit_result='hallazgo',false) as audited,exists(select from fiscal.liquidation_runs r where r.declaration_id=s.declaration_id) as taxed
from customs.selectivity s join customs.risk_evaluations e on e.declaration_id=s.declaration_id where s.id=${id} for update of s`,
        );
        if (!target) throw new AppError(404, "NOT_FOUND");
        if (target.retained) {
          if (!target.mine) invalid("Esta DUA está asignada a otra persona.");
          if (!target.confronted)
            invalid("Falta que el agente consigne el expediente físico.");
        } else if (!target.audited)
          invalid("Esta DUA no espera un acta de reconocimiento.");
        const declaration = String(target.declaration);
        const act = await this.customs.save(
          ctx,
          "recognition.recorded",
          sql`insert into customs.recognition_acts(organization_id,counterparty_org_id,case_id,declaration_id,number,result,findings,false_data,packages,origin_country,recorded_by,recorded_name,created_by)
select d.organization_id,d.counterparty_org_id,d.case_id,d.id,core.next_registry(d.office_code,'AR'),${b.result},${b.findings},${b.falseData ?? false},
coalesce(${b.packages ?? null}::numeric,d.packages),coalesce(${b.origin ?? null}::text,d.origin_country),i.id,i.name,i.id
from customs.declarations d join core.customs_inspectors() i on i.id=${ctx.userId}
where d.id=${declaration} and not exists(select from customs.recognition_acts where declaration_id=d.id) returning id`,
        );
        if (b.lines) {
          await this.correct(declaration, act.id, b.lines);
          if (target.taxed) {
            const [result] = await this.rows(
              sql`select fiscal.assess(${declaration},${ctx.userId},${act.id}) as problem`,
            );
            if (result?.problem) invalid(String(result.problem));
            await this.rows(sql`select customs.propose_fines(${act.id})`);
          }
        }
        if (target.retained) {
          await this.rows(
            sql`update customs.selectivity set released_at=now(),released_by=${ctx.userId},updated_at=now() where id=${id}`,
          );
          await this.rows(
            sql`update customs.customs_cases set phase=greatest(phase,5) where id=${c.id} and not exists(select from customs.selectivity where case_id=${c.id} and released_at is null)`,
          );
        }
        await this.settle(c.owner, c.id, declaration);
        return act;
      },
      true,
      "selectivity",
    );
  }
  private async correct(
    declaration: string,
    act: string,
    lines: NonNullable<Input<"actInput">["lines"]>,
  ) {
    const saved = await this
      .rows(sql`insert into customs.recognition_lines(organization_id,counterparty_org_id,case_id,act_id,line_no,declared_line_no,description,quantity,uom_code,weight_kg,tariff_code,fob,freight,insurance)
select d.organization_id,d.counterparty_org_id,d.case_id,${act},n,l.line_no,x->>'description',(x->>'quantity')::numeric,u.code,(x->>'weight')::numeric,x->>'tariff',(x->>'fob')::numeric,(x->>'freight')::numeric,(x->>'insurance')::numeric
from jsonb_array_elements(${JSON.stringify(lines)}::jsonb) with ordinality a(x,n) join customs.declarations d on d.id=${declaration} join core.uom u on u.code=x->>'uom'
left join customs.declaration_lines l on l.declaration_id=d.id and l.line_no=(x->>'declared')::int
where x->>'declared' is null or l.id is not null returning id`);
    if (saved.length !== lines.length)
      invalid("Revisa las partidas y sus unidades.");
    const [changed] = await this
      .rows(sql`select (a.packages,a.origin_country) is distinct from (d.packages,d.origin_country) or exists(
select from (select line_no,description,quantity,uom_code,weight_kg,tariff_code,fob,freight,insurance from customs.declaration_lines where declaration_id=d.id) x
full join (select declared_line_no,description,quantity,uom_code,weight_kg,tariff_code,fob,freight,insurance from customs.recognition_lines where act_id=a.id) y on y.declared_line_no=x.line_no
where (x.*) is distinct from (y.*)) as yes from customs.recognition_acts a join customs.declarations d on d.id=a.declaration_id where a.id=${act}`);
    if (!changed?.yes)
      invalid("Un acta no conforme debe corregir al menos un dato de la DUA.");
  }
  // Con el canal libre y las multas decididas, el boletín se emite solo.
  async settle(owner: string, caseId: string, declaration: string) {
    const [pending] = await this.rows(
      sql`select 1 from customs.fines where declaration_id=${declaration} and status='propuesta' limit 1`,
    );
    if (pending) await this.operations.emit(owner, caseId, "fine.proposed");
    else await this.rows(sql`select customs.issue_bulletin(${declaration})`);
  }
  decide(ctx: SessionContext, id: string, b: Input<"fineDecision">) {
    return this.operations.change(
      ctx,
      id,
      b.issue ? "Multa emitida" : "Multa desestimada",
      async () => {
        const [result] = await this.rows(
          sql`select customs.decide_fine(${id},${ctx.userId},${b.issue},${b.units ?? null},${b.note ?? null}) as problem`,
        );
        if (result?.problem) invalid(String(result.problem));
        await this.rows(
          sql`select customs.issue_bulletin(declaration_id) from customs.fines where id=${id}`,
        );
        return this.customs.save(
          ctx,
          b.issue ? "fine.issued" : "fine.dismissed",
          sql`select id from customs.fines where id=${id}`,
        );
      },
      true,
      "fine",
    );
  }
}
