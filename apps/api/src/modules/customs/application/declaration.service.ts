import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/operations";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { DeclarationRecords } from "./declaration-records.js";
import { OperationsService } from "./operations.service.js";
import { RecognitionService } from "./recognition.service.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
const today = sql`(now() at time zone 'America/Caracas')::date`;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}

@Injectable()
export class DeclarationService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
    private readonly records: DeclarationRecords,
    private readonly recognition: RecognitionService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  save(ctx: SessionContext, id: string, b: Input<"declaration">) {
    return this.operations.change(
      ctx,
      id,
      "Borrador de " + b.kind,
      async (c) => {
        const [regime] = await this.rows(
          sql`select direction from customs.regime_rule_versions where id=${c.regime}`,
        );
        if (!regime) invalid("Selecciona el régimen del expediente.");
        if (b.procedure && regime.direction !== "importacion")
          invalid(
            "La reexportación directa y la reimportación se declaran en un expediente de importación.",
          );
        if (regime.direction === "exportacion" && b.kind === "DAI")
          invalid("La exportación se declara con DUA.");
        const procedure =
          b.procedure ??
          (regime.direction === "suspensivo" ? "deposito" : regime.direction);
        const [closed] = await this.rows(
          sql`select registry_number as registry from customs.declarations where bl_id=${b.blId} and kind=${b.kind} and status in ('registrada','validada') and not ex_warehouse`,
        );
        if (closed)
          invalid(
            `La ${b.kind} ${String(closed.registry)} ya está registrada y es inalterable.`,
          );
        await this.rows(
          sql`update customs.declarations set status='reemplazado' where bl_id=${b.blId} and case_id=${id} and kind=${b.kind} and status='borrador' and not ex_warehouse`,
        );
        const [client] = await this.db.withMode(
          "auth",
          "mandato_aduanero",
          () =>
            this.rows(
              sql`select tax_id as rif from core.organizations where id=${c.customer}`,
            ),
        );
        const item = await this.customs.save(
          ctx,
          "declaration.saved",
          sql`insert into customs.declarations(organization_id,counterparty_org_id,case_id,bl_id,kind,procedure,previous_id,version_no,office_code,transport_mode,arrival_on,packages,gross_weight_kg,consignee_tax_id,incoterm,valuation_method,valuation_note,dai_exemption,invoice_number,origin_country,provenance_country,currency,fob,freight,insurance,prepared_by)
select ${c.owner},${c.customer},h.case_id,h.id,${b.kind},${procedure},${b.previousId ?? null}::uuid,(select coalesce(max(version_no),0)+1 from customs.declarations where bl_id=h.id and kind=${b.kind}),f.code,${b.mode},${b.arrivalOn},${b.packages},${b.weight},${client!.rif},${b.incoterm},${b.valuationMethod},${b.valuationNote ?? null},${b.daiExemption ?? null},${b.invoice},${b.origin},${b.provenance},m.code,${b.fob},${b.freight},${b.insurance},${ctx.userId}
from customs.bills_of_lading h join customs.customs_offices f on f.code=${b.office} join core.currencies m on m.code=${b.currency} where h.id=${b.blId} and h.case_id=${id} returning id`,
        );
        const lines = await this
          .rows(sql`insert into customs.declaration_lines(organization_id,counterparty_org_id,case_id,declaration_id,line_no,description,quantity,uom_code,weight_kg,tariff_code,fob,freight,insurance)
select ${c.owner},${c.customer},${id},${item.id},n,x->>'description',(x->>'quantity')::numeric,u.code,(x->>'weight')::numeric,x->>'tariff',(x->>'fob')::numeric,(x->>'freight')::numeric,(x->>'insurance')::numeric
from jsonb_array_elements(${JSON.stringify(b.lines)}::jsonb) with ordinality a(x,n) join core.uom u on u.code=x->>'uom' returning id`);
        if (lines.length !== b.lines.length)
          invalid("Revisa las unidades de las partidas.");
        await this.permits(item.id);
        return item;
      },
    );
  }
  // Añade al expediente los permisos que exigen las partidas. Una regla sin régimen propio solo rige al consumir en el país.
  permits(declaration: string) {
    return this
      .rows(sql`insert into customs.case_requirements(organization_id,counterparty_org_id,case_id,document_type_code,origin,is_critical,needed_for,permit_id)
select distinct on(p.document_type_code) d.organization_id,d.counterparty_org_id,d.case_id,p.document_type_code,'permiso',true,'liberacion',p.id
from customs.declarations d join customs.customs_cases c on c.id=d.case_id join customs.regime_rule_versions r on r.id=c.regime_rule_id join customs.declaration_lines l on l.declaration_id=d.id
join customs.permit_requirements p on p.organization_id=d.organization_id and l.tariff_code like p.tariff_prefix||'%'
where d.id=${declaration} and p.approved_by is not null and (p.regime_code=r.regime_code or (p.regime_code is null and d.procedure in ('importacion','nacionalizacion'))) and ${today} between p.valid_from and coalesce(p.valid_until,'infinity')
order by p.document_type_code,length(p.tariff_prefix) desc,p.id on conflict(case_id,document_type_code,needed_for) do update set is_critical=true,permit_id=coalesce(customs.case_requirements.permit_id,excluded.permit_id)`);
  }
  // Asigna el número correlativo. Desde aquí el declarante no puede cambiar la declaración.
  register(ctx: SessionContext, id: string) {
    return this.operations.change(
      ctx,
      id,
      "Declaración registrada",
      async (c) => {
        const all = await this.records.list(c.id, ctx.userId);
        const item = all.find((d) => d.id === id);
        if (item?.status !== "borrador")
          invalid("Solo se registra un borrador vigente.");
        const failed = item.checks.filter((check) => !check.ok);
        if (failed.length)
          invalid(
            "No se puede registrar. Falta · " +
              failed.map((check) => check.title).join(" · "),
          );
        if (item.kind === "DUA")
          await this.operations.requireConformity(c.id, "declaracion");
        const dai =
          item.kind === "DUA" && !item.daiExemption
            ? all.find(
                (d) =>
                  d.kind === "DAI" &&
                  d.blId === item.blId &&
                  d.status === "registrada",
              )
            : undefined;
        const saved = await this.customs.save(
          ctx,
          "declaration.registered",
          sql`update customs.declarations set status='registrada',registry_number=core.next_registry(office_code,${item.kind === "DAI" ? "A" : "C"}),registered_at=now(),registered_by=${ctx.userId},
due_on=${item.dueOn},late=${today}>${item.dueOn}::date,dai_id=${dai?.id ?? null}::uuid,updated_at=now() where id=${id} and status='borrador' returning id`,
        );
        if (item.procedure === "transito" && item.kind === "DUA")
          await this.rows(sql`select customs.commit_guarantee(${id})`);
        // La DAI solo perfila el riesgo. El canal se asigna al validar la DUA.
        if (item.kind === "DAI")
          await this.rows(sql`select customs.evaluate_risk(${id})`);
        if (item.kind === "DUA")
          await this.rows(
            sql`update customs.customs_cases set phase=greatest(phase,3) where id=${c.id}`,
          );
        return saved;
      },
      false,
      "declaration",
    );
  }
  // Calcula los tributos con las reglas vigentes y asigna el canal. Los destinos sin tributos guardan un cálculo en cero.
  validate(ctx: SessionContext, id: string) {
    return this.operations.change(
      ctx,
      id,
      "DUA validada",
      async (c) => {
        const [item] = await this.rows(
          sql`select d.procedure,d.ex_warehouse as withdrawal from customs.declarations d where d.id=${id} and d.kind='DUA' and d.status='registrada'`,
        );
        if (!item) invalid("Registra la DUA antes de validarla.");
        const [result] = await this.rows(
          sql`select fiscal.assess(${id},${ctx.userId}) as problem`,
        );
        if (result?.problem) invalid(String(result.problem));
        const saved = await this.customs.save(
          ctx,
          "declaration.validated",
          sql`update customs.declarations set status='validada',validated_at=now(),updated_at=now() where id=${id} returning id`,
        );
        const [assigned] = await this.rows(
          sql`select customs.assign_channel(${id}) as channel`,
        );
        if (!assigned?.channel)
          invalid(
            "Falta publicar la matriz de riesgo que asigna el canal de selectividad.",
          );
        const retained = ["amarillo", "rojo"].includes(
          String(assigned.channel),
        );
        await this.rows(
          sql`update customs.customs_cases set phase=greatest(phase,${retained ? 4 : 5}) where id=${c.id}`,
        );
        if (retained)
          await this.operations.emit(c.owner, c.id, "channel.retained");
        // Una DUA extemporánea genera multa aunque salga en canal verde. La exportación y la salida de depósito
        // tienen plazos propios, que se avisan pero no sanciona el literal f.
        if (item.procedure !== "exportacion" && !item.withdrawal)
          await this
            .rows(sql`insert into customs.fines(organization_id,counterparty_org_id,case_id,declaration_id,letter,currency,units_min,units_max)
select organization_id,counterparty_org_id,case_id,id,'f',currency,5,5 from customs.declarations where id=${id} and late`);
        await this.recognition.settle(c.owner, c.id, id);
        return saved;
      },
      false,
      "declaration",
    );
  }
  // Anota el número real cuando el trámite se hace fuera. No sustituye al interno.
  official(ctx: SessionContext, id: string, b: Input<"officialNumber">) {
    return this.operations.change(
      ctx,
      id,
      "Número oficial anotado",
      async (c) => {
        const doc = await this.operations.document(ctx, b.versionId, c);
        return this.customs.save(
          ctx,
          "declaration.official",
          sql`update customs.declarations set official_number=${b.number},official_document_id=${doc.id},updated_at=now() where id=${id} and registry_number is not null and official_number is null returning id`,
        );
      },
      false,
      "declaration",
    );
  }
}
