import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/regimes";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";
import { OperationsService } from "./operations.service.js";
import { represented, reviewRecord } from "./representation.js";

type Input<K extends keyof typeof schema> = (typeof schema)[K] extends z.ZodType
  ? z.output<(typeof schema)[K]>
  : never;
const today = sql`(now() at time zone 'America/Caracas')::date`;
const limit = (code: string) =>
  sql`(select amount from customs.deadline_rules where code=${code})`;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}

// Exportación no petrolera por la ventanilla única (Decreto 5.191).
@Injectable()
export class VuceService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
    private readonly operations: OperationsService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  exporter(ctx: SessionContext, b: Input<"exporterInput">) {
    return this.db.run(ctx, () =>
      this.customs.authorized(ctx, b.mandateId, "crear", async (mandateId) => {
        const party = await represented(this.db, mandateId);
        const [known] = await this.rows(
          sql`select 1 from customs.exporters where organization_id=${party.owner} and counterparty_org_id=${party.customer} and status<>'rechazado'`,
        );
        if (known) invalid("Esta empresa ya está inscrita como exportadora.");
        const [company] = await this.db.withMode(
          "auth",
          "mandato_aduanero",
          () =>
            this.rows(
              sql`select legal_name as name,tax_id as rif from core.organizations where id=${party.customer}`,
            ),
        );
        const saved = await this.customs.save(
          ctx,
          "exporter.recorded",
          sql`insert into customs.exporters(organization_id,counterparty_org_id,legal_name,tax_id,activity,recorded_by)
values(${party.owner},${party.customer},${company?.name},${company?.rif},${b.activity},${ctx.userId}) returning id`,
        );
        for (const kind of schema.exporterDocuments) {
          const doc = await this.operations.document(
            ctx,
            b.documents[kind],
            party,
          );
          await this.rows(
            sql`insert into customs.exporter_documents(organization_id,counterparty_org_id,exporter_id,kind,document_id,version_id) values(${party.owner},${party.customer},${saved.id},${kind},${doc.id},${b.documents[kind]})`,
          );
        }
        return saved;
      }),
    );
  }
  decideExporter(ctx: SessionContext, id: string, b: Input<"decisionInput">) {
    return this.db.run(ctx, () =>
      reviewRecord(
        this.customs,
        ctx,
        "exporters",
        "exporter",
        id,
        b,
        "rechazado",
      ),
    );
  }
  product(ctx: SessionContext, id: string, b: Input<"productInput">) {
    return this.db.run(ctx, async () => {
      // El representante actúa con el mandato vigente de esa misma empresa.
      const [found] = await this
        .rows(sql`select m.id from customs.exporters e join customs.mandates m on m.organization_id=e.organization_id and m.counterparty_org_id=e.counterparty_org_id
where e.id=${id} and e.status<>'rechazado' and core.mandate_active(m.id) and core.current_org() in (m.organization_id,m.agent_org_id) order by m.id desc limit 1`);
      if (!found) throw new AppError(404, "NOT_FOUND");
      return this.customs.authorized(
        ctx,
        String(found.id),
        "crear",
        async (mandateId) => {
          const party = await represented(this.db, mandateId);
          const doc = await this.operations.document(ctx, b.versionId, party);
          return this.customs.save(
            ctx,
            "export_product.recorded",
            sql`insert into customs.export_products(organization_id,counterparty_org_id,exporter_id,name,tariff_code,uom_code,document_id,version_id,recorded_by)
select e.organization_id,e.counterparty_org_id,e.id,${b.name},${b.tariff},u.code,${doc.id},${b.versionId},${ctx.userId} from customs.exporters e join core.uom u on u.code=${b.uom} where e.id=${id}
and not exists(select from customs.export_products p where p.exporter_id=e.id and p.tariff_code=${b.tariff} and p.name=${b.name} and p.status<>'rechazado') returning id`,
          );
        },
      );
    });
  }
  decideProduct(ctx: SessionContext, id: string, b: Input<"decisionInput">) {
    return this.db.run(ctx, () =>
      reviewRecord(
        this.customs,
        ctx,
        "export_products",
        "export_product",
        id,
        b,
        "rechazado",
      ),
    );
  }
  // Acto Único y CINI en una sola solicitud, con diez días de antelación al embarque.
  request(ctx: SessionContext, id: string, b: Input<"inspectionRequestInput">) {
    return this.operations.change(
      ctx,
      id,
      "Acto Único solicitado",
      async (c) => {
        const [state] = await this
          .rows(sql`select g.direction,b.id is not null as bill,e.id as exporter,${b.shipmentOn}::date>=${today}+${limit("VUCE_SOLICITUD")} as timely,
(select f.code from customs.customs_offices f left join customs.declarations x on x.bl_id=b.id and x.office_code=f.code order by x.id is null,f.code limit 1) as office,
exists(select from customs.inspection_requests q where q.bl_id=b.id and q.status in ('solicitado','programado','ejecutado')) as active
from customs.customs_cases k left join customs.regime_rule_versions g on g.id=k.regime_rule_id left join customs.bills_of_lading b on b.id=${b.blId} and b.case_id=k.id
left join customs.exporters e on e.organization_id=k.organization_id and e.counterparty_org_id=k.counterparty_org_id and e.status='vigente' where k.id=${c.id}`);
        if (state?.direction !== "exportacion")
          invalid("El Acto Único es propio de un expediente de exportación.");
        if (!state.bill)
          invalid("Selecciona un conocimiento de este expediente.");
        if (!state.exporter)
          invalid("La empresa no tiene aprobado su registro de exportador.");
        if (state.active)
          invalid("Este embarque ya tiene una solicitud activa.");
        if (!state.timely)
          invalid(
            "El Acto Único se solicita al menos diez días antes del embarque.",
          );
        const security = await this.operations.document(
          ctx,
          b.securityVersionId,
          c,
        );
        const cini = await this.operations.document(ctx, b.requestVersionId, c);
        const saved = await this.customs.save(
          ctx,
          "vuce.requested",
          sql`insert into customs.inspection_requests(organization_id,counterparty_org_id,case_id,bl_id,exporter_id,number,requested_on,shipment_on,place,security_document_id,security_version_id,cini_document_id,cini_version_id,requested_by)
values(${c.owner},${c.customer},${c.id},${b.blId},${state.exporter},core.next_registry(${state.office},'AU'),${today},${b.shipmentOn},${b.place},${security.id},${b.securityVersionId},${cini.id},${b.requestVersionId},${ctx.userId}) returning id`,
        );
        for (const permit of b.permits)
          await this.rows(
            sql`insert into customs.export_permits(organization_id,counterparty_org_id,case_id,request_id,agency,name,express,due_on)
values(${c.owner},${c.customer},${c.id},${saved.id},${permit.agency},${permit.name},${permit.express},core.add_business_days(${today},${limit("VUCE_PERMISO")}))`,
          );
        await this.operations.emit(c.owner, c.id, "vuce.requested");
        return saved;
      },
    );
  }
  decidePermit(ctx: SessionContext, id: string, b: Input<"permitDecision">) {
    return this.operations.change(
      ctx,
      id,
      b.approve ? "Permiso de exportación aprobado" : "Permiso negado",
      async (c) => {
        const doc = b.versionId
          ? await this.operations.document(ctx, b.versionId, c)
          : null;
        // Tras el silencio positivo el ente ya no puede negar el permiso.
        return this.customs.save(
          ctx,
          "export_permit.decided",
          sql`update customs.export_permits p set status=${b.approve ? "aprobado" : "negado"},decided_by=${ctx.userId},decided_at=now(),note=${b.note ?? null},document_id=${doc?.id ?? null},version_id=${b.versionId ?? null},updated_at=now()
from customs.export_permit_state s join customs.inspection_requests q on q.id=s.request_id where p.id=${id} and s.id=p.id and s.effective='pendiente' and q.status='solicitado' and q.requested_by<>${ctx.userId} returning p.id`,
        );
      },
      true,
      "permit",
    );
  }
  schedule(ctx: SessionContext, id: string, b: Input<"scheduleInput">) {
    return this.operations.change(
      ctx,
      id,
      "Acto Único programado",
      async (c) => {
        const pending = await this.rows(
          sql`select agency from customs.export_permit_state where request_id=${id} and effective not in ('aprobado','aprobado_por_silencio')`,
        );
        if (pending.length)
          invalid(
            "Falta la aprobación de " +
              pending.map((x) => String(x.agency)).join(", ") +
              ".",
          );
        const saved = await this.customs.save(
          ctx,
          "vuce.scheduled",
          sql`update customs.inspection_requests set status='programado',scheduled_at=${b.at},scheduled_by=${ctx.userId},due_at=${b.at}::timestamptz+make_interval(hours=>${limit("VUCE_ACTO")}),updated_at=now()
where id=${id} and status in ('solicitado','programado') and requested_by<>${ctx.userId} and ${b.at}::timestamptz>now()-interval '10 minutes' and (${b.at}::timestamptz at time zone 'America/Caracas')::date<=shipment_on returning id`,
        );
        await this.operations.emit(c.owner, c.id, "vuce.scheduled");
        return saved;
      },
      true,
      "inspectionRequest",
    );
  }
  void(ctx: SessionContext, id: string, b: Input<"voidRequest">) {
    return this.operations.change(
      ctx,
      id,
      "Acto Único anulado",
      () =>
        this.customs.save(
          ctx,
          "vuce.voided",
          sql`update customs.inspection_requests set status='anulado',void_reason=${b.reason},updated_at=now() where id=${id} and status in ('solicitado','programado') returning id`,
        ),
      false,
      "inspectionRequest",
    );
  }
  // Acta de Conformidad con fotos. Conforme, el precinto abre la cadena de custodia de la Guardia Nacional.
  act(ctx: SessionContext, id: string, b: Input<"conformityInput">) {
    return this.operations.change(
      ctx,
      id,
      b.result === "conforme"
        ? "Acta de Conformidad levantada"
        : "Acto Único no conforme",
      async (c) => {
        const [target] = await this
          .rows(sql`select q.status,q.scheduled_at<=now()+interval '10 minutes' as started,q.requested_by=${ctx.userId} as mine,split_part(q.number,'-',2) as office
from customs.inspection_requests q where q.id=${id} for update`);
        if (target?.status !== "programado")
          invalid("Programa el Acto Único antes de levantar su acta.");
        if (!target.started) invalid("El Acto Único todavía no ha empezado.");
        if (target.mine) invalid("Quien pidió el Acto Único no lo ejecuta.");
        const act = await this.customs.save(
          ctx,
          "vuce.act",
          sql`insert into customs.conformity_acts(organization_id,counterparty_org_id,case_id,request_id,number,result,packages,weight_kg,seal_number,guard_name,guard_national_id,notes,late,recorded_by,recorded_name)
select q.organization_id,q.counterparty_org_id,q.case_id,q.id,core.next_registry(${target.office},'AC'),${b.result},${b.packages},${b.weight},${b.seal},${b.guard},${b.guardId},${b.notes ?? null},now()>q.due_at,u.id,u.full_name
from customs.inspection_requests q join core.users u on u.id=${ctx.userId} where q.id=${id} returning id`,
        );
        // Las fotos se toman en el sitio: valen las que subió quien levanta el acta, sin esperar otra revisión.
        for (const photo of b.photos) {
          const [saved] = await this
            .rows(sql`insert into customs.conformity_photos(organization_id,counterparty_org_id,case_id,act_id,caption,document_id,version_id)
select ${c.owner},${c.customer},${c.id},${act.id},${photo.caption},v.document_id,v.id from docs.document_versions v where v.id=${photo.versionId} and v.organization_id=${c.owner}
and v.mime_type like 'image/%' and (v.status='aprobado' or (v.status='en_revision' and v.uploaded_by=${ctx.userId})) returning document_id as document`);
          if (!saved)
            invalid("La reseña fotográfica debe ser una imagen JPG o PNG.");
          await this.operations.share(String(saved.document), c);
        }
        await this.rows(
          sql`update customs.inspection_requests set status=${b.result === "conforme" ? "ejecutado" : "no_conforme"},updated_at=now() where id=${id}`,
        );
        await this.operations.emit(c.owner, c.id, "vuce.executed");
        return act;
      },
      true,
      "inspectionRequest",
    );
  }
}
