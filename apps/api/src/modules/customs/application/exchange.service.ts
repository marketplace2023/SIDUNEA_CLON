import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import type * as schema from "@repo/contracts/customs/exchange";
import { houseInput, manifestInput, masterInput } from "@repo/contracts/customs/manifests"; // prettier-ignore
import { fileOutput } from "@repo/contracts/customs/exchange";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { validContainer } from "../../../platform/edi/container.js";
import { malformed } from "../../../platform/edi/envelope.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { calinf, coprar, MessageService, type Call, type ListedUnit, type Operation } from "../../messaging/index.js"; // prettier-ignore
import { readHouses, readManifest, writeDeclaration, writeHouses, writeManifest, type Declaration, type Manifest } from "../domain/asycuda.js"; // prettier-ignore
import { ManifestService } from "./manifest.service.js";

type Input<K extends "announceInput" | "callInput" | "loadInput" | "manifestFile"> = z.output<(typeof schema)[K]>; // prettier-ignore
type Row<T> = T & Record<string, unknown>;
function invalid(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}
const utc = (column: string) =>
  sql.raw(`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`);

/** Mensajes de la naviera a la terminal y archivos XML de aduana. */
@Injectable()
export class ExchangeService extends CommandQueries {
  constructor(
    db: Database,
    private readonly messages: MessageService,
    private readonly manifests: ManifestService,
  ) {
    super(db);
  }
  /** El manifiesto es la única fuente: de él salen el aviso de escala y la lista de descarga. */
  announce(ctx: SessionContext, id: string, b: Input<"announceInput">) {
    return this.db.run(ctx, async () => {
      const m = await this.one<
        Row<{
          status: string;
          mode: string;
          terminal: string | null;
          imo: string | null;
          name: string;
          flag: string;
          voyage: string;
          eta: string;
        }>
      >(
        sql`select status,mode,counterparty_org_id as terminal,imo_number as imo,vehicle_name as name,flag,voyage,${utc("eta")} as eta
from customs.manifests where id=${id} and organization_id=core.current_org() for share`,
      );
      if (m.status !== "transmitido")
        invalid("Anuncia la escala con el manifiesto transmitido y antes del arribo."); // prettier-ignore
      if (m.mode !== "maritimo" || !m.imo || !m.terminal)
        invalid("El manifiesto debe ser marítimo y llevar el número IMO y la terminal."); // prettier-ignore
      if (Date.parse(b.etd) <= Date.parse(m.eta))
        invalid("La salida del buque debe ser posterior a su llegada.");
      const units = await this.rows<Row<ListedUnit>>(
        sql`select c.number,min(c.iso_type) as "isoType",min(c.cargo_class) as "cargoClass",min(c.seal_number) as seal,left(string_agg(b.number,', ' order by b.number),48) as bl,sum(c.gross_weight_kg)::float8::text as weight
from customs.manifest_containers c join customs.manifest_bills b on b.id=c.bill_id where c.manifest_id=${id} and b.parent_id is null group by c.number order by c.number`,
      );
      this.checkUnits(units);
      const call: Call = {
        manifestId: id,
        imo: m.imo,
        name: m.name,
        flag: m.flag,
        voyage: m.voyage,
        length: b.length,
        draft: b.draft,
        eta: m.eta,
        etd: new Date(b.etd).toISOString(),
      };
      const sent = await this.sendCall(ctx, m.terminal, call);
      if (units.length)
        await this.sendList(ctx, m.terminal, call, "descarga", units);
      return { id: sent.id };
    });
  }
  announceCall(ctx: SessionContext, b: Input<"callInput">) {
    return this.db.run(ctx, async () => {
      const [terminal] = await this.db.withMode("auth", "mandato_aduanero", () => this.rows(sql`select id from core.organizations where id=${b.terminalId} and kind='terminal' and status='verificada'`)); // prettier-ignore
      if (!terminal) invalid("Selecciona una terminal verificada.");
      const { terminalId, ...call } = b;
      const sent = await this.sendCall(ctx, terminalId, {
        ...call,
        manifestId: null,
        eta: new Date(b.eta).toISOString(),
        etd: new Date(b.etd).toISOString(),
      });
      return { id: sent.id };
    });
  }
  loadList(ctx: SessionContext, id: string, b: Input<"loadInput">) {
    return this.db.run(ctx, async () => {
      const call = await this.one<Row<{ terminal: string; data: Call }>>(
        sql`select counterparty_org_id as terminal,data from ops.messages where id=${id} and organization_id=core.current_org() and type='CALINF' and status in ('entregado','aceptado')`,
      );
      const units = b.containers.map(({ booking, ...unit }) => ({
        ...unit,
        bl: booking,
        weight: null,
      }));
      this.checkUnits(units);
      const sent = await this.sendList(ctx, call.terminal, call.data, "carga", units); // prettier-ignore
      return { id: sent.id };
    });
  }
  private checkUnits(units: ListedUnit[]) {
    const incomplete = units.filter((unit) => !unit.isoType);
    if (incomplete.length)
      invalid("Falta el tipo ISO de " + incomplete.map((u) => u.number).join(", ") + "."); // prettier-ignore
    const wrong = units.filter((unit) => !validContainer(unit.number));
    if (wrong.length)
      invalid("El dígito de control no corresponde en " + wrong.map((u) => u.number).join(", ") + "."); // prettier-ignore
  }
  private sendCall(ctx: SessionContext, terminal: string, call: Call) {
    return this.messages.send(
      {
        receiver: terminal,
        standard: "edifact",
        type: "CALINF",
        thread: `${call.imo}:${call.voyage}`,
        subject: { type: "manifest", id: call.manifestId },
        title: `${call.name} · viaje ${call.voyage}`,
        data: { ...call },
        build: calinf(call, terminal),
      },
      ctx.userId,
    );
  }
  private sendList(
    ctx: SessionContext,
    terminal: string,
    call: Call,
    operation: Operation,
    containers: ListedUnit[],
  ) {
    return this.messages.send(
      {
        receiver: terminal,
        standard: "edifact",
        type: "COPRAR",
        thread: `${call.imo}:${call.voyage}:${operation}`,
        subject: { type: "manifest", id: call.manifestId },
        title: `${operation === "carga" ? "Carga" : "Descarga"} de ${containers.length} ${containers.length === 1 ? "contenedor" : "contenedores"} · ${call.name} · viaje ${call.voyage}`,
        data: { operation, call: `${call.imo}:${call.voyage}`, containers },
        build: coprar(operation, call, containers),
      },
      ctx.userId,
    );
  }

  private async manifest(id: string): Promise<Manifest> {
    const found = await this.one<Row<Manifest>>(
      sql`select m.mode,m.office_code as office,m.reference,m.carrier_name as carrier,coalesce(d.tax_id,'') as "carrierTax",m.vehicle_name as vehicle,m.imo_number as imo,m.flag,m.voyage,m.master_name as master,
m.port_of_loading as loading,m.port_of_discharge as discharge,${utc("m.eta")} as eta,m.declared_packages::text as packages,m.gross_weight_kg::text as weight,
coalesce((select min(b.issued_on) from customs.manifest_bills b where b.manifest_id=m.id),(m.eta at time zone 'America/Caracas')::date)::text as departure,
coalesce((select json_agg(json_build_object('number',b.number,'parent',p.number,'issuer',b.issuer_name,'issuedOn',b.issued_on,'consignee',b.consignee_name,'taxId',b.consignee_tax_id,'goods',b.goods_description,'packages',b.packages::text,'uom',b.uom_code,'weight',b.gross_weight_kg::text,
 'containers',(select coalesce(json_agg(json_build_object('number',c.number,'seal',c.seal_number,'weight',c.gross_weight_kg::text,'isoType',c.iso_type) order by c.number),'[]') from customs.manifest_containers c where c.bill_id=b.id)) order by b.id)
 from customs.manifest_bills b left join customs.manifest_bills p on p.id=b.parent_id where b.manifest_id=m.id),'[]') as bills
from customs.manifests m left join core.organizations d on d.id=m.organization_id where m.id=${id}`,
    );
    return found;
  }
  manifestXml(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const m = await this.manifest(id);
      if (!m.bills.length) invalid("El manifiesto todavía no tiene conocimientos."); // prettier-ignore
      return fileOutput.parse({
        name: `awmds-${m.reference}.xml`,
        body: writeManifest(m),
      });
    });
  }
  housesXml(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const bill = await this.one<Row<{ manifest: string; number: string }>>(
        sql`select manifest_id as manifest,number from customs.manifest_bills where id=${id} and parent_id is null`,
      );
      return fileOutput.parse({
        name: `awbolds-${bill.number}.xml`,
        body: writeHouses(await this.manifest(bill.manifest), bill.number),
      });
    });
  }
  /** Carga un manifiesto completo como borrador. La naviera lo revisa y lo transmite. */
  importManifest(ctx: SessionContext, b: Input<"manifestFile">) {
    const file = readManifest(b.message);
    const manifest = checked(manifestInput, {
      ...file.manifest,
      eta: new Date(file.manifest.eta).toISOString(),
      reference: b.reference,
      terminalId: b.terminalId,
    });
    const bills = file.bills.map((bill) => checked(masterInput, bill));
    return this.db.run(ctx, async () => {
      const item = await this.manifests.insert(ctx, manifest);
      const target = await this.manifests.lock(item.id);
      for (const bill of bills) {
        const [partner] = await this.db.withMode("auth", "mandato_aduanero", () => this.rows(sql`select id from core.organizations where kind='operador_logistico' and status='verificada' and regexp_replace(upper(tax_id),'[^A-Z0-9]','','g')=regexp_replace(upper(${bill.taxId}),'[^A-Z0-9]','','g')`)); // prettier-ignore
        await this.manifests.insertBill(ctx, target, bill, partner?.id ?? null, null); // prettier-ignore
      }
      return item;
    });
  }
  importHouses(ctx: SessionContext, id: string, message: string) {
    return this.db.run(ctx, async () => {
      const master =
        await this.one<Row<{ number: string; issuer: string; voyage: string }>>( // prettier-ignore
          sql`select b.number,o.legal_name as issuer,m.voyage from customs.manifest_bills b join customs.manifests m on m.id=b.manifest_id join core.organizations o on o.id=core.current_org() where b.id=${id} and b.parent_id is null and b.counterparty_org_id=core.current_org()`,
        );
      const file = readHouses(message, master.issuer);
      if (file.master !== master.number || file.voyage !== master.voyage)
        invalid("El archivo desagrupa otro conocimiento o corresponde a otro viaje."); // prettier-ignore
      for (const bill of file.bills)
        await this.manifests.degroup(ctx, id, checked(houseInput, bill));
      return { id };
    });
  }
  declarationXml(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const d = await this.one<Row<Declaration & { kind: string }>>(
        sql`select d.kind,case d.procedure when 'exportacion' then 'E' when 'reexportacion' then 'E' else 'I' end as flow,d.office_code as office,f.name as "officeName",
case d.procedure when 'exportacion' then '1' when 'reexportacion' then '3' when 'importacion' then '4' when 'nacionalizacion' then '4' when 'reimportacion' then '6' when 'deposito' then '7' else '8' end as type,
t.registry_number as manifest,d.registry_number as registry,(d.registered_at at time zone 'America/Caracas')::date::text as "registeredOn",b.issuer_name as exporter,coalesce(o.legal_name,o2.trade_name,'') as consignee,d.consignee_tax_id as "consigneeTax",
coalesce(a.trade_name,'') as declarant,coalesce(a2.tax_id,'') as "declarantTax",d.origin_country as origin,d.provenance_country as provenance,d.incoterm,d.currency,
(select x.rate::text from core.exchange_rates x where x.from_currency=d.currency and x.to_currency='VES' and x.valid_on<=coalesce((d.registered_at at time zone 'America/Caracas')::date,current_date) order by x.valid_on desc limit 1) as rate,
d.packages::text,d.gross_weight_kg::text as weight,null as vehicle,b.port_of_loading as loading,d.fob::text,d.freight::text,d.insurance::text,d.valuation_method as method,b.number as bill,b.uom_code as bultos,
(select json_agg(json_build_object('description',l.description,'tariff',l.tariff_code,'quantity',l.quantity::text,'uom',l.uom_code,'weight',l.weight_kg::text,'fob',l.fob::text,'freight',l.freight::text,'insurance',l.insurance::text) order by l.line_no) from customs.declaration_lines l where l.declaration_id=d.id) as lines,
(select coalesce(json_agg(json_build_object('concept',upper(l.concept),'base',l.base_amount::text,'rate',l.rate::text,'amount',l.amount::text) order by l.sequence),'[]') from fiscal.liquidation_lines l join fiscal.liquidation_runs r on r.id=l.run_id where r.declaration_id=d.id and r.act_id is null) as taxes
from customs.declarations d join customs.bills_of_lading b on b.id=d.bl_id join customs.customs_cases c on c.id=d.case_id join customs.customs_offices f on f.code=d.office_code
left join lateral core.case_transport(c.id) t on t.bl_id=d.bl_id left join core.organizations o on o.id=c.counterparty_org_id left join core.organization_directory o2 on o2.id=c.counterparty_org_id
left join core.organization_directory a on a.id=c.agent_org_id left join core.organizations a2 on a2.id=c.agent_org_id where d.id=${id}`,
      );
      return fileOutput.parse({
        name: `sad-${d.registry ?? "borrador"}.xml`,
        body: writeDeclaration(d),
      });
    });
  }
}
/** Un archivo ajeno pasa por las mismas reglas que el formulario. */
function checked<T extends z.ZodType>(type: T, value: unknown): z.output<T> {
  const result = type.safeParse(value);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  malformed(
    `El dato «${issue?.path.join(".") ?? ""}» del archivo no es válido.`,
  );
}
