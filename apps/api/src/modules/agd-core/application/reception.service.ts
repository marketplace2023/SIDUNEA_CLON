import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  arrivalOrder,
  receptionAct,
  receptionReview,
  type arrivalInput,
  type confirmInput,
  type countList,
} from "@repo/contracts/agd/reception";
import { contractEvidence } from "@repo/contracts/agd/setup";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { SequenceService, assertVersion } from "../../identity/index.js";
import { isoTime, ReceiptService, StockService } from "../../wms/index.js";
import { contractScope } from "./contracts.service.js";
import { caracasDay, requireAgd, SiteService } from "./site.service.js";

type Act = z.output<typeof receptionAct>;
type ActLine = Act["lines"][number];
type Discrepancy = Act["discrepancies"][number];
type Order = {
  id: string;
  code: string;
  status: string;
  rowVersion: number;
  organizationId: string;
  depositorId: string;
  contractId: string;
  siteId: string;
  recintoId: string;
  vehiclePlate: string | null;
  transportDocument: string | null;
};

const orderFields = sql`i.id,i.code,i.status,i.row_version as "rowVersion",i.organization_id as "organizationId",
  i.counterparty_org_id as "depositorId",i.contract_id as "contractId",c.site_id as "siteId",s.recinto_id as "recintoId",
  i.vehicle_plate as "vehiclePlate",i.transport_document as "transportDocument"`;
const actFields = sql`a.id,a.snapshot,a.receipt_id as "receiptId",a.pdf_version_id is not null as "pdfReady",
  a.signed_version_id as "signedVersionId",a.row_version as "rowVersion",a.organization_id as "organizationId"`;

@Injectable()
export class ReceptionService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
    private readonly sequence: SequenceService,
    private readonly sites: SiteService,
    private readonly receipts: ReceiptService,
    private readonly stock: StockService,
    private readonly files: FileStore,
  ) {}

  queue(ctx: SessionContext, query: z.output<typeof countList>) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select i.id,i.code,i.status,i.row_version as "rowVersion",c.site_name as "siteName",s.recinto_id as "recintoId",
          ${isoTime(sql`i.expected_at`)} as "expectedAt",r.id as "receiptId",
          coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'code',w.code,'name',w.name) order by w.name,w.id)
            from wms.warehouses w where w.organization_id=${org} and w.recinto_id=s.recinto_id),'[]'::jsonb) as warehouses
        from agd.inbound_orders i join agd.deposit_contracts c on c.id=i.contract_id
          join agd.agd_sites s on s.id=c.site_id left join wms.receipts r on r.source_id=i.id
        where i.organization_id=${org} and ${contractScope(ctx)}
          and i.status in ('autorizada','en_recepcion','recibida','cerrada')
          and (${query.cursor ?? null}::uuid is null or i.id<${query.cursor ?? null})
        order by i.id desc limit ${query.limit + 1}
      `);
      const items = rows
        .slice(0, query.limit)
        .map((row) => arrivalOrder.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  arrive(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof arrivalInput>,
  ) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const order = await this.lock(ctx, id, org);
      assertVersion(order, expected);
      if (order.status !== "autorizada")
        throw new AppError(
          409,
          "INVALID_STATE",
          "Solo se puede registrar la llegada de una orden autorizada.",
        );
      await this.sites.lock(ctx, order.siteId);
      await this.sites.checkAdmission(order.siteId);
      await this.activeContract(order.contractId, org);
      if (
        (
          await this.db
            .tx()
            .execute(
              sql`select id from agd.transfer_intakes where inbound_order_id=${id} and linked_at is null`,
            )
        ).rowCount
      )
        throw new AppError(
          422,
          "TRANSFER_PENDING",
          "Espera la salida confirmada de la terminal.",
        );
      const receiptId = await this.receipts.open(ctx, order, body.warehouseId);
      await this.db.tx().execute(sql`
        update agd.inbound_orders set status='en_recepcion',arrived_at=clock_timestamp(),arrived_by=${ctx.userId},
          vehicle_plate=${body.vehiclePlate.toUpperCase()},driver_name=${body.driverName},driver_national_id=${body.driverNationalId},
          transport_document=${body.transportDocument},row_version=row_version+1,updated_at=clock_timestamp()
        where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "agd.inbound.arrived",
        entityType: "inbound_order",
        entityId: id,
        result: "ok",
      });
      return receptionReview.parse({
        receiptId,
        warehouseId: body.warehouseId,
        status: "abierta",
        act: null,
      });
    });
  }

  review(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute<{
        receiptId: string;
        warehouseId: string;
        status: string;
      }>(sql`
        select r.id as "receiptId",r.warehouse_id as "warehouseId",r.status
        from agd.inbound_orders i join agd.deposit_contracts c on c.id=i.contract_id join wms.receipts r on r.source_id=i.id
        where i.id=${id} and ${contractScope(ctx)}
      `);
      const row = result.rows[0];
      if (!row) throw new AppError(404, "NOT_FOUND");
      return receptionReview.parse({
        ...row,
        act: row.status === "confirmada" ? await this.findAct(ctx, id) : null,
      });
    });
  }

  confirm(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof confirmInput>,
  ) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const order = await this.lock(ctx, id, org);
      if (["recibida", "cerrada"].includes(order.status))
        return this.findAct(ctx, id);
      assertVersion(order, expected);
      if (order.status !== "en_recepcion")
        throw new AppError(
          409,
          "INVALID_STATE",
          "Registra primero la llegada de la orden.",
        );
      const tx = this.db.tx();
      const result = await tx.execute<{ id: string }>(
        sql`select id from wms.receipts where source_id=${id}`,
      );
      if (!result.rows[0])
        throw new AppError(
          409,
          "INVALID_STATE",
          "No hay una recepción abierta para esta orden.",
        );
      const receipt = await this.receipts.find(ctx, result.rows[0].id, true);
      if (receipt.status !== "contada")
        throw new AppError(
          422,
          "COUNT_REQUIRED",
          "Completa los conteos y los reconteos pendientes antes de confirmar.",
        );
      await this.sites.lock(ctx, order.siteId);
      await this.sites.checkAdmission(order.siteId);
      await this.activeContract(order.contractId, org);
      const { rows: transfers } = await tx.execute<{
        container: string;
        reference: string | null;
        voyage: string | null;
        seal: string | null;
        codecoReference: string | null;
      }>(sql`select i.container_number container,a.coarri_reference reference,a.coarri_voyage voyage,a.coarri_seal seal,
        a.codeco_reference "codecoReference"
        from agd.transfer_intakes i left join tos.transfer_orders a on a.intake_id=i.id and a.inbound_order_id=i.inbound_order_id
        where i.inbound_order_id=${id} and i.organization_id=${org}`);
      const transfer = transfers[0];
      const transferred = Boolean(transfer);
      if (transferred && !body.receivedSeal)
        throw new AppError(
          422,
          "SEAL_REQUIRED",
          "Registra el precinto observado en la transferencia.",
        );
      await this.sites.checkReceivedCapacity(order.siteId, id, receipt.id);
      const final = await this.receipts.finalizedLines(receipt.id);
      const lots = await this.stock.receive(
        ctx,
        receipt,
        body.storageLocationId,
        body.quarantineLocationId,
      );
      const lotByLine = new Map(lots.map((lot) => [lot.receiptLineId, lot]));
      const code = await this.sequence.nextCode(org, "ACT");
      const lines: ActLine[] = [];
      const discrepancies: Discrepancy[] = [];
      for (const line of final) {
        const lot = lotByLine.get(line.receiptLineId);
        const custodyCode = lot ? "CUS-" + lot.code : null;
        let custodyId: string | null = null;
        if (lot) {
          const custody = await tx.execute<{ id: string }>(sql`
            insert into agd.custody_records(organization_id,counterparty_org_id,code,contract_id,inbound_line_id,
              lot_id,received_qty,uom_code,custodian_id,created_by,status)
            values(${org},${order.depositorId},${custodyCode},${order.contractId},${line.inboundLineId},${lot.id},
              ${line.received},${line.uom},${ctx.userId},${ctx.userId},${transferred ? "en_proceso" : "en_custodia"}) returning id
          `);
          custodyId = custody.rows[0]!.id;
        }
        if (Number(line.difference) !== 0) {
          const kind = line.difference.startsWith("-")
            ? "faltante"
            : "sobrante";
          discrepancies.push(
            await this.discrepancy(
              ctx,
              order,
              line,
              code,
              kind,
              line.difference.replace(/^-/, ""),
              custodyId,
            ),
          );
        }
        if (Number(line.damaged) > 0)
          discrepancies.push(
            await this.discrepancy(
              ctx,
              order,
              line,
              code,
              "dano",
              line.damaged,
              custodyId,
            ),
          );
        lines.push({
          lineNo: line.lineNo,
          description: line.description,
          uom: line.uom,
          blReference: line.blReference,
          expected: line.expected,
          received: line.received,
          damaged: line.damaged,
          first: line.first,
          second: line.second,
          lot: lot?.code ?? null,
          custody: custodyCode,
        });
      }
      const { rows } = await tx.execute<{ at: string }>(
        sql`select ${isoTime(sql`clock_timestamp()`)} as at`,
      );
      const at = rows[0]!.at;

      const snapshot = {
        receivedSeal: body.receivedSeal ?? null,
        codecoReference: transfer?.codecoReference ?? null,
        coarri:
          transfer?.reference && transfer.voyage
            ? {
                reference: transfer.reference,
                voyage: transfer.voyage,
                container: transfer.container,
                seal: transfer.seal,
                sealMismatch:
                  transfer.seal === null
                    ? null
                    : body.receivedSeal !== transfer.seal,
              }
            : null,
        code,
        orderCode: order.code,
        receiptCode: receipt.code,
        warehouse: receipt.warehouse,
        confirmedAt: at,
        carrierRepresentative: body.carrierRepresentative,
        vehiclePlate: order.vehiclePlate ?? "",
        transportDocument: order.transportDocument ?? "",
        remarks: body.remarks ?? null,
        lines,
        discrepancies,
      };
      const act = await tx.execute<{ id: string }>(sql`
        insert into agd.reception_acts(organization_id,counterparty_org_id,code,inbound_order_id,receipt_id,received_by,
          carrier_representative,remarks,confirmed_at,snapshot,created_by)
        values(${org},${order.depositorId},${code},${id},${receipt.id},${ctx.userId},${body.carrierRepresentative},
          ${body.remarks ?? null},${at},${JSON.stringify(snapshot)}::jsonb,${ctx.userId}) returning id
      `);
      const actId = act.rows[0]!.id;
      await tx.execute(sql`
        update wms.receipts set status='confirmada',confirmed_at=${at},confirmed_by=${ctx.userId},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${receipt.id}
      `);
      await tx.execute(sql`
        update agd.inbound_orders set status='recibida',row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "agd.reception.confirmed",
        entityType: "reception_act",
        entityId: actId,
        result: "ok",
      });
      await this.outbox.emit({
        name: "agd.reception.confirmed",
        version: 1,
        organizationId: org,
        aggregateType: "reception_act",
        aggregateId: actId,
        payload: { inboundOrderId: id, receiptId: receipt.id },
      });
      return this.findAct(ctx, id);
    });
  }

  signed(ctx: SessionContext, id: string, expected: number, versionId: string) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      await this.lock(ctx, id, org);
      const act = await this.findAct(ctx, id);
      assertVersion(act, expected);
      if (act.signedVersionId)
        throw new AppError(
          409,
          "INVALID_STATE",
          "El acta ya tiene una versión firmada vinculada.",
        );
      const evidence = await this.db.tx().execute<{ documentId: string }>(sql`
        select d.id as "documentId" from docs.documents d join docs.document_versions v on v.document_id=d.id
        where v.id=${versionId} and d.organization_id=${org} and v.organization_id=${org}
          and d.type_code='AGD-AGD-DOC-INF-006' and v.status in ('en_revision','aprobado')
          and v.mime_type in ('application/pdf','image/png','image/jpeg')
          and not exists(select 1 from agd.reception_acts generated where generated.pdf_version_id=v.id)
        for share of v
      `);
      const doc = evidence.rows[0]?.documentId;
      if (!doc)
        throw new AppError(
          422,
          "INVALID_EVIDENCE",
          "Selecciona una versión del acta firmada cargada en Documentos.",
        );
      await this.db.tx().execute(sql`
        update agd.reception_acts set signed_version_id=${versionId},row_version=row_version+1,updated_at=clock_timestamp()
        where id=${act.id}
      `);
      await this.db.tx().execute(sql`
        insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose,created_by)
        values(${org},${doc},'reception_act',${act.id},'acta_firmada',${ctx.userId}) on conflict do nothing
      `);
      await this.audit.record(ctx, {
        action: "agd.reception.signed_attached",
        entityType: "reception_act",
        entityId: act.id,
        result: "ok",
      });
      await this.db
        .tx()
        .execute(
          sql`update agd.custody_records k set status='en_custodia',started_at=clock_timestamp(),updated_at=clock_timestamp(),row_version=k.row_version+1 from agd.inbound_lines l join agd.transfer_intakes i on i.inbound_order_id=l.inbound_order_id where l.id=k.inbound_line_id and i.inbound_order_id=${id} and k.status='en_proceso'`,
        );
      await this.outbox.emit({
        name: "agd.reception.signed",
        version: 1,
        organizationId: org,
        aggregateType: "reception_act",
        aggregateId: act.id,
        payload: { inboundOrderId: id },
      });
      return this.findAct(ctx, id);
    });
  }

  signedOptions(ctx: SessionContext) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select v.id,d.id as "documentId",d.title,v.version_no as version
        from docs.documents d join docs.document_versions v on v.document_id=d.id
        where d.organization_id=${org} and v.organization_id=${org} and d.type_code='AGD-AGD-DOC-INF-006'
          and v.status in ('en_revision','aprobado') and v.mime_type in ('application/pdf','image/png','image/jpeg')
          and not exists(select 1 from agd.reception_acts a where v.id in (a.pdf_version_id,a.signed_version_id))
        order by v.id desc limit 100
      `);
      return rows.map((row) => contractEvidence.parse(row));
    });
  }

  async pdf(ctx: SessionContext, id: string) {
    const act = await this.db.run(ctx, () => this.findAct(ctx, id));
    if (!act.pdfReady)
      throw new AppError(
        409,
        "PDF_PENDING",
        "El PDF se está generando. La recepción ya quedó confirmada.",
      );
    const file = await this.db.run(ctx, async () => {
      const result = await this.db.tx().execute<{
        reference: string;
        hash: string;
      }>(sql`
        select a.pdf_ref as reference,a.pdf_sha256 as hash from agd.reception_acts a
        join agd.inbound_orders i on i.id=a.inbound_order_id join agd.deposit_contracts c on c.id=i.contract_id
        where a.id=${act.id} and ${contractScope(ctx)}
      `);
      return result.rows[0];
    });
    if (!file || !(await this.files.verify(file.reference, file.hash)))
      throw new AppError(503, "PDF_UNAVAILABLE", "El PDF no está disponible.");
    await this.db.run(ctx, () =>
      this.audit.record(ctx, {
        action: "agd.reception.pdf_download",
        entityType: "reception_act",
        entityId: act.id,
        result: "ok",
      }),
    );
    return { code: act.code, stream: this.files.stream(file.reference) };
  }

  private async lock(ctx: SessionContext, id: string, org: string) {
    const { rows } = await this.db.tx().execute<Order>(sql`
      select ${orderFields} from agd.inbound_orders i join agd.deposit_contracts c on c.id=i.contract_id
        join agd.agd_sites s on s.id=c.site_id
      where i.id=${id} and i.organization_id=${org} and ${contractScope(ctx)} for update of i
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }

  private async activeContract(id: string, org: string) {
    const result = await this.db.tx().execute(sql`
      select c.id from agd.deposit_contracts c join docs.document_versions v on v.id=c.signed_document_version_id
      where c.id=${id} and c.organization_id=${org} and c.status='vigente' and ${caracasDay} between c.starts_on and c.ends_on
        and v.organization_id=${org} and v.status='aprobado'
        and (v.valid_from is null or v.valid_from<=${caracasDay}) and (v.valid_until is null or v.valid_until>=${caracasDay})
      for share of c,v
    `);
    if (!result.rowCount)
      throw new AppError(
        422,
        "CONTRACT_NOT_ACTIVE",
        "El contrato y su respaldo deben estar vigentes para recibir mercancía.",
      );
  }

  private async findAct(ctx: SessionContext, id: string) {
    const { rows } = await this.db.tx().execute<{
      snapshot: object;
      organizationId: string;
    }>(sql`
      select ${actFields} from agd.reception_acts a
      join agd.inbound_orders i on i.id=a.inbound_order_id join agd.deposit_contracts c on c.id=i.contract_id
      where a.inbound_order_id=${id} and ${contractScope(ctx)}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    const act = receptionAct.parse({ ...rows[0].snapshot, ...rows[0] });
    if (ctx.orgId !== rows[0].organizationId) {
      act.signedVersionId = null;
      act.lines = act.lines.map((line) => ({
        ...line,
        first: { ...line.first, photoVersionIds: [] },
        second: line.second && { ...line.second, photoVersionIds: [] },
      }));
    }
    return act;
  }

  private async discrepancy(
    ctx: SessionContext,
    order: Order,
    line: {
      lineNo: number;
      inboundLineId: string;
      expected: string;
      received: string;
    },
    actCode: string,
    kind: Discrepancy["kind"],
    quantity: string,
    custodyId: string | null,
  ): Promise<Discrepancy> {
    const code = `DIS-${actCode}-${line.lineNo}-${kind.toUpperCase()}`;
    const description = {
      faltante: "Cantidad recibida menor que la esperada",
      sobrante: "Cantidad recibida mayor que la esperada",
      dano: "Unidades dañadas en la recepción",
    };
    await this.db.tx().execute(sql`
      insert into agd.discrepancies(organization_id,counterparty_org_id,code,inbound_line_id,custody_id,
        kind,expected_qty,found_qty,quantity,description,created_by)
      values(${order.organizationId},${order.depositorId},${code},${line.inboundLineId},${custodyId},${kind},
        ${line.expected},${line.received},${quantity},${description[kind]},${ctx.userId})
    `);
    return { code, lineNo: line.lineNo, kind, quantity };
  }
}
