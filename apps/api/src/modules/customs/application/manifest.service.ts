import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/customs/manifests";
import type { decisionInput } from "@repo/contracts/customs/regimes";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { CustomsService } from "./customs.service.js";

type Input<K extends keyof typeof schema> = z.output<(typeof schema)[K]>;
type Manifest = { id: string; owner: string; status: string };
const today = sql`(now() at time zone 'America/Caracas')::date`;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}

@Injectable()
export class ManifestService {
  constructor(
    private readonly db: Database,
    private readonly customs: CustomsService,
  ) {}
  private async rows(query: SQL) {
    return (await this.db.tx().execute(query)).rows;
  }
  // Bloquea el manifiesto dentro de la organización que lo transmite.
  async lock(id: string) {
    const [found] = await this.rows(
      sql`select id,organization_id as owner,status from customs.manifests where id=${id} and organization_id=core.current_org() for update`,
    );
    if (!found) throw new AppError(404, "NOT_FOUND");
    const manifest = found as Manifest;
    if (!["borrador", "transmitido"].includes(manifest.status))
      invalid("El manifiesto ya está cerrado.");
    return manifest;
  }
  workspace(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const manifests = await this
        .rows(sql`select id,core.manifest_role(id) as role,reference,registry_number as registry,status,mode,office_code as office,carrier_name as carrier,
vehicle_name as vehicle,voyage,port_of_loading as loading,port_of_discharge as discharge,to_json(eta)#>>'{}' as eta,to_json(due_at)#>>'{}' as "dueAt",
to_json(transmitted_at)#>>'{}' as "transmittedAt",late,to_json(arrived_at)#>>'{}' as "arrivedAt",declared_packages::text as packages,gross_weight_kg::text as weight,
(select d.trade_name from core.organization_directory d where d.id=counterparty_org_id) as terminal
from customs.manifests order by id desc limit 200`);
      const bills = await this
        .rows(sql`select b.id,b.manifest_id as "manifestId",b.parent_id as "parentId",b.number,b.issuer_name as issuer,b.consignee_name as consignee,b.consignee_tax_id as "taxId",
b.goods_description as goods,b.packages::text,b.uom_code as uom,b.gross_weight_kg::text as weight,d.trade_name as consolidator,
coalesce((select json_agg(json_build_object('number',c.number,'seal',c.seal_number,'weight',c.gross_weight_kg::text,'isoType',c.iso_type) order by c.number) from customs.manifest_containers c where c.bill_id=b.id),'[]') as containers
from customs.manifest_bills b left join core.organization_directory d on d.id=b.counterparty_org_id
where b.manifest_id in(select id from customs.manifests order by id desc limit 200) order by b.id`);
      const differences = await this
        .rows(sql`select manifest_id as "manifestId",concept as title,packages::float8||' de '||expected_packages::float8||' bultos · '||weight::float8||' de '||expected_weight::float8||' kg' as detail
from customs.manifest_differences where core.manifest_role(manifest_id)<>'consolidador' or bill_id is not null`);
      const reshipments = await this
        .rows(sql`select r.id,r.manifest_id as "manifestId",r.number,r.goods,r.packages::text,r.uom_code as uom,r.weight_kg::text as weight,r.found_on::text as "foundOn",r.due_on::text as "dueOn",r.late,r.status,
(select d.trade_name from core.organization_directory d where d.id=r.requester_org_id) as requester,r.requester_org_id=core.current_org() as "requestedByUs",r.decision_note as note,r.shipped_on::text as "shippedOn",r.voyage
from customs.reshipments r order by r.id desc limit 200`);
      const offices = await this.rows(
        sql`select code as id,code||' · '||name as title from customs.customs_offices order by code`,
      );
      const partners = ctx.permissions.has("customs.manifest.file")
        ? await this.db.withMode("auth", "mandato_aduanero", () =>
            this.rows(
              sql`select id,trade_name as title,kind from core.organizations where kind in ('terminal','operador_logistico') and status='verificada' order by trade_name`,
            ),
          )
        : [];
      return schema.manifestWorkspace.parse({
        offices,
        terminals: partners.filter((p) => p.kind === "terminal"),
        consolidators: partners.filter((p) => p.kind === "operador_logistico"),
        manifests,
        bills,
        differences,
        reshipments,
      });
    });
  }
  private async partner(id: string | undefined, kind: string) {
    if (!id) return;
    const [found] = await this.db.withMode("auth", "mandato_aduanero", () =>
      this.rows(
        sql`select id from core.organizations where id=${id} and kind=${kind} and status='verificada'`,
      ),
    );
    if (!found) invalid("Selecciona una empresa verificada.");
  }
  create(ctx: SessionContext, b: Input<"manifestInput">) {
    return this.db.run(ctx, () => this.insert(ctx, b));
  }
  async insert(ctx: SessionContext, b: Input<"manifestInput">) {
    await this.partner(b.terminalId, "terminal");
    return this.customs.save(
      ctx,
      "manifest.created",
      sql`insert into customs.manifests(organization_id,counterparty_org_id,mode,office_code,reference,carrier_name,vehicle_name,imo_number,flag,voyage,master_name,port_of_loading,port_of_discharge,eta,declared_packages,gross_weight_kg,created_by)
select o.id,${b.terminalId ?? null},${b.mode},f.code,${b.reference},o.legal_name,${b.vehicle},${b.imo ?? null},${b.flag},${b.voyage},${b.master ?? null},${b.loading},${b.discharge},${b.eta},${b.packages},${b.weight},${ctx.userId}
from core.organizations o join customs.customs_offices f on f.code=${b.office} where o.id=core.current_org() returning id`,
    );
  }
  async insertBill(
    ctx: SessionContext,
    manifest: Manifest,
    b: Input<"houseInput">,
    consolidator: string | null,
    parent: string | null,
  ) {
    const item = await this.customs.save(
      ctx,
      parent ? "manifest_bill.house" : "manifest_bill.master",
      sql`insert into customs.manifest_bills(organization_id,counterparty_org_id,manifest_id,parent_id,number,issuer_name,issued_on,consignee_name,consignee_tax_id,goods_description,packages,uom_code,gross_weight_kg,created_by)
select ${manifest.owner},${consolidator},${manifest.id},${parent},${b.number},${b.issuer},${b.issuedOn},${b.consignee},${b.taxId},${b.goods},${b.packages},u.code,${b.weight},${ctx.userId}
from core.uom u where u.code=${b.uom} and ${b.issuedOn}::date<=${today} returning id`,
    );
    if (b.containers.length)
      await this.rows(
        sql`insert into customs.manifest_containers(organization_id,counterparty_org_id,manifest_id,bill_id,number,seal_number,gross_weight_kg,iso_type,cargo_class,created_by)
select ${manifest.owner},${consolidator},${manifest.id},${item.id},x->>'number',x->>'seal',(x->>'weight')::numeric,x->>'isoType',x->>'cargoClass',${ctx.userId} from jsonb_array_elements(${JSON.stringify(b.containers)}::jsonb) x`,
      );
    return item;
  }
  master(ctx: SessionContext, id: string, b: Input<"masterInput">) {
    return this.db.run(ctx, async () => {
      const manifest = await this.lock(id);
      await this.partner(b.consolidatorId, "operador_logistico");
      return this.insertBill(ctx, manifest, b, b.consolidatorId ?? null, null);
    });
  }
  // El consolidador desagrupa su conocimiento principal antes del arribo.
  house(ctx: SessionContext, id: string, b: Input<"houseInput">) {
    return this.db.run(ctx, () => this.degroup(ctx, id, b));
  }
  async degroup(ctx: SessionContext, id: string, b: Input<"houseInput">) {
    const [parent] = await this.rows(
      sql`select manifest_id as manifest,organization_id as owner,uom_code as uom from customs.manifest_bills where id=${id} and parent_id is null and counterparty_org_id=core.current_org()`,
    );
    if (!parent) throw new AppError(404, "NOT_FOUND");
    const company = ctx.orgId ?? null;
    return this.db.withOrganization(
      String(parent.owner),
      "mandato_aduanero",
      async () => {
        const manifest = await this.lock(String(parent.manifest));
        if (manifest.status !== "transmitido")
          invalid("La naviera todavía no ha transmitido el manifiesto.");
        if (b.uom !== parent.uom)
          invalid("Usa la misma unidad de bulto del conocimiento principal.");
        const item = await this.insertBill(ctx, manifest, b, company, id);
        const excess = await this.rows(
          sql`select 1 from customs.manifest_differences where bill_id=${id} and (packages>expected_packages or weight>expected_weight)`,
        );
        if (excess.length)
          invalid("Los conocimientos hijos superan al principal.");
        return item;
      },
    );
  }
  remove(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const [bill] = await this.rows(
        sql`select manifest_id as manifest,organization_id as owner,parent_id as parent from customs.manifest_bills where id=${id} and core.current_org() in (organization_id,counterparty_org_id)`,
      );
      if (!bill) throw new AppError(404, "NOT_FOUND");
      const carrier = bill.owner === ctx.orgId;
      if (
        carrier
          ? !ctx.permissions.has("customs.manifest.file")
          : !bill.parent || !ctx.permissions.has("customs.manifest.house")
      )
        throw new AppError(403, "FORBIDDEN");
      return this.db.withOrganization(
        String(bill.owner),
        "mandato_aduanero",
        async () => {
          await this.lock(String(bill.manifest));
          if (
            (
              await this.rows(
                sql`select 1 from customs.manifest_bills where parent_id=${id}`,
              )
            ).length
          )
            invalid("Quita primero los conocimientos hijos.");
          return this.customs.save(
            ctx,
            "manifest_bill.removed",
            sql`delete from customs.manifest_bills where id=${id} returning id`,
          );
        },
      );
    });
  }
  transmit(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const manifest = await this.lock(id);
      if (manifest.status !== "borrador")
        invalid("El manifiesto ya fue transmitido.");
      const differences = await this.rows(
        sql`select 1 from customs.manifest_differences where manifest_id=${id}`,
      );
      if (differences.length)
        invalid(
          "Los conocimientos deben sumar los bultos y el peso declarados en el manifiesto.",
        );
      return this.customs.save(
        ctx,
        "manifest.transmitted",
        sql`update customs.manifests m set status='transmitido',transmitted_at=now(),transmitted_by=${ctx.userId},due_at=x.due,late=coalesce(now()>x.due,false),updated_at=now()
from (select a.id,a.eta-make_interval(hours=>r.amount) due from customs.manifests a left join customs.deadline_rules r on r.code='MANIFIESTO_'||upper(a.mode)) x
where m.id=${id} and x.id=m.id returning m.id`,
      );
    });
  }
  arrive(ctx: SessionContext, id: string, b: Input<"arrivalInput">) {
    return this.db.run(ctx, async () => {
      const manifest = await this.lock(id);
      if (manifest.status !== "transmitido")
        invalid("Transmite el manifiesto antes de confirmar el arribo.");
      return this.customs.save(
        ctx,
        "manifest.registered",
        sql`update customs.manifests set status='registrado',arrived_at=${b.arrivedAt},confirmed_by=${ctx.userId},registry_number=core.next_registry(office_code,'M'),updated_at=now()
where id=${id} and ${b.arrivedAt}::timestamptz<=now() returning id`,
      );
    });
  }
  void(ctx: SessionContext, id: string, b: Input<"voidInput">) {
    return this.db.run(ctx, async () => {
      await this.lock(id);
      return this.customs.save(
        ctx,
        "manifest.voided",
        sql`update customs.manifests set status='anulado',void_reason=${b.reason},updated_at=now() where id=${id} returning id`,
      );
    });
  }
  // Bultos que aparecieron en la descarga y no estaban en el manifiesto. Pedirlo tarde se anota, no se impide.
  reship(ctx: SessionContext, id: string, b: Input<"reshipmentInput">) {
    return this.db.run(ctx, async () => {
      const [manifest] = await this.rows(
        sql`select organization_id as owner,counterparty_org_id as terminal,status,core.manifest_role(id) as role from customs.manifests where id=${id}`,
      );
      if (!manifest) throw new AppError(404, "NOT_FOUND");
      const needed =
        manifest.role === "naviera"
          ? "customs.manifest.file"
          : "customs.manifest.house";
      if (manifest.role === "terminal" || !ctx.permissions.has(needed))
        throw new AppError(403, "FORBIDDEN");
      if (manifest.status !== "registrado")
        invalid("El reembarque se pide después de confirmar el arribo.");
      if (!manifest.terminal)
        invalid("El manifiesto no indica la terminal que custodia los bultos.");
      return this.db.withOrganization(
        String(manifest.owner),
        "mandato_aduanero",
        () =>
          this.customs.save(
            ctx,
            "reshipment.requested",
            sql`insert into customs.reshipments(organization_id,counterparty_org_id,manifest_id,requester_org_id,number,goods,packages,uom_code,weight_kg,found_on,report_due_on,due_on,late,requested_by)
select m.organization_id,m.counterparty_org_id,m.id,${ctx.orgId},core.next_registry(m.office_code,'RB'),${b.goods},${b.packages},u.code,${b.weight},${b.foundOn},core.add_business_days(${b.foundOn}::date,p.amount),
core.add_business_days(${b.foundOn}::date,r.amount),core.add_business_days(${b.foundOn}::date,r.amount)<${today},${ctx.userId}
from customs.manifests m join core.uom u on u.code=${b.uom} join customs.deadline_rules p on p.code='SOBRANTE_REPORTE' join customs.deadline_rules r on r.code='REEMBARQUE'
where m.id=${id} and ${b.foundOn}::date between (m.arrived_at at time zone 'America/Caracas')::date and ${today} returning id`,
          ),
      );
    });
  }
  private reshipment(ctx: SessionContext, id: string, party: SQL, work: SQL) {
    return this.db.run(ctx, async () => {
      const [found] = await this.rows(
        sql`select organization_id as owner from customs.reshipments where id=${id} and ${party}=core.current_org()`,
      );
      if (!found) throw new AppError(404, "NOT_FOUND");
      return this.db.withOrganization(
        String(found.owner),
        "mandato_aduanero",
        () => this.customs.save(ctx, "reshipment.updated", work),
      );
    });
  }
  decideReshipment(
    ctx: SessionContext,
    id: string,
    b: z.output<typeof decisionInput>,
  ) {
    return this.reshipment(
      ctx,
      id,
      sql`counterparty_org_id`,
      sql`update customs.reshipments set status=${b.approve ? "autorizado" : "negado"},decided_by=${ctx.userId},decided_at=now(),decision_note=${b.note ?? null},updated_at=now() where id=${id} and status='solicitado' returning id`,
    );
  }
  shipped(ctx: SessionContext, id: string, b: Input<"shippedInput">) {
    if (
      !ctx.permissions.has("customs.manifest.file") &&
      !ctx.permissions.has("customs.manifest.house")
    )
      throw new AppError(403, "FORBIDDEN");
    return this.reshipment(
      ctx,
      id,
      sql`requester_org_id`,
      sql`update customs.reshipments set status='reembarcado',shipped_on=${b.shippedOn},voyage=${b.voyage},updated_at=now() where id=${id} and status='autorizado' and ${b.shippedOn}::date between found_on and ${today} returning id`,
    );
  }
}
