import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import PDFDocument from "pdfkit";
import { actSnapshot } from "@repo/contracts/agd/reception";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import type { InternalEvent } from "../../../platform/events/outbox.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { SequenceService } from "../../identity/index.js";

@Injectable()
export class ReceptionPdfConsumer implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly registry: EventRegistry,
    private readonly files: FileStore,
    private readonly sequence: SequenceService,
    private readonly audit: AuditWriter,
  ) {}

  onModuleInit() {
    this.registry.add({
      code: "agd.reception.pdf",
      name: "agd.reception.confirmed",
      version: 1,
      receive: (event) => this.generate(event),
    });
  }

  private async generate(event: InternalEvent) {
    const tx = this.db.tx();
    const { rows } = await tx.execute<{
      snapshot: unknown;
      receivedBy: string;
      version: string | null;
    }>(sql`
      select snapshot,received_by as "receivedBy",pdf_version_id as version from agd.reception_acts
      where id=${event.aggregateId} and organization_id=${event.organizationId} for update
    `);
    const act = rows[0];
    if (!act) throw new Error("RECEPTION_ACT_MISSING");
    if (act.version) return;
    const snapshot = actSnapshot.parse(act.snapshot);
    const pdf = new PDFDocument({
      size: "A4",
      margin: 46,
      info: { Title: "Acta de recepción " + snapshot.code },
    });
    const stagedPdf = this.files.stage(pdf);
    pdf.font("Helvetica-Bold").fontSize(20).text("Acta de recepción");
    pdf.moveDown(0.3).fontSize(14).text(snapshot.code);
    pdf.moveDown(0.6).font("Helvetica").fontSize(11);
    const confirmedAt = new Date(snapshot.confirmedAt).toLocaleString("es-VE", {
      timeZone: "America/Caracas",
    });
    pdf.text(`Orden ${snapshot.orderCode} · Recepción ${snapshot.receiptCode}`);
    pdf.text(`Almacén: ${snapshot.warehouse} · ${confirmedAt} (Caracas)`);
    pdf.text(
      `Vehículo: ${snapshot.vehiclePlate} · Documento de transporte: ${snapshot.transportDocument}`,
    );
    pdf.text(
      `Representante del transportista: ${snapshot.carrierRepresentative}`,
    );
    if (snapshot.receivedSeal)
      pdf.text("Precinto observado " + snapshot.receivedSeal);
    if (snapshot.codecoReference)
      pdf.text("CODECO de salida de terminal " + snapshot.codecoReference);
    if (snapshot.coarri) {
      const { reference, voyage, container, seal, sealMismatch } =
        snapshot.coarri;
      pdf.text(
        `COARRI ${reference} · Viaje ${voyage} · Contenedor ${container}`,
      );
      pdf.text(
        seal === null
          ? "El aviso no informó precinto."
          : `Precinto COARRI ${seal} · ${sealMismatch ? "Distinto al observado" : "Coincide con el observado"}`,
      );
    }
    if (snapshot.remarks) pdf.text(`Observaciones: ${snapshot.remarks}`);
    pdf
      .moveDown()
      .font("Helvetica-Bold")
      .text("Mercancía y conteos")
      .font("Helvetica");
    for (const line of snapshot.lines) {
      pdf
        .moveDown(0.5)
        .font("Helvetica-Bold")
        .text(`${line.lineNo}. ${line.description}`)
        .font("Helvetica");
      if (line.blReference) pdf.text(`BL: ${line.blReference}`);
      pdf.text(
        `Esperado: ${line.expected} ${line.uom} · Recibido: ${line.received} · Dañado: ${line.damaged}`,
      );
      pdf.text(
        `Conteo: ${line.first.quantity} (${line.first.damaged} dañados)`,
      );
      if (line.second)
        pdf.text(
          `Reconteo: ${line.second.quantity} (${line.second.damaged} dañados)`,
        );
      if (line.lot)
        pdf.text(`Lote: ${line.lot} · Custodia: ${line.custody ?? ""}`);
    }
    if (snapshot.discrepancies.length) {
      pdf
        .moveDown()
        .font("Helvetica-Bold")
        .text("Discrepancias")
        .font("Helvetica");
      const labels = {
        faltante: "Faltante",
        sobrante: "Sobrante",
        dano: "Daño",
      };
      for (const item of snapshot.discrepancies)
        pdf.text(
          `${item.code} · Línea ${item.lineNo} · ${labels[item.kind]}: ${item.quantity}`,
        );
    }
    pdf
      .moveDown(2)
      .text("Firma de recepción: ___________________________________");
    pdf
      .moveDown()
      .text("Firma del transportista: _______________________________");
    pdf.end();
    const staged = await stagedPdf;
    const reference = this.files.target(staged, false);
    try {
      const code = await this.sequence.nextCode(event.organizationId, "DOC");
      const document = (
        await tx.execute<{ id: string }>(sql`
        insert into docs.documents(organization_id,code,type_code,title,issuer_name,external_number,created_by)
        values(${event.organizationId},${code},'AGD-AGD-DOC-INF-006',${"Acta de recepción " + snapshot.code},
          'Recepción AGD',${snapshot.code},${act.receivedBy}) returning id
      `)
      ).rows[0]!.id;
      const version = (
        await tx.execute<{ id: string }>(sql`
        insert into docs.document_versions(document_id,organization_id,version_no,sha256,mime_type,size_bytes,storage_ref,original_name,
          status,uploaded_by,created_by)
        values(${document},${event.organizationId},1,${staged.hash},'application/pdf',${staged.bytes},
          ${reference},${snapshot.code + ".pdf"},'normalizado',${act.receivedBy},${act.receivedBy}) returning id
      `)
      ).rows[0]!.id;
      await this.files.promote(staged, reference);
      await tx.execute(
        sql`update docs.documents set current_version_id=${version} where id=${document}`,
      );
      await tx.execute(sql`
        insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose,created_by)
        values(${event.organizationId},${document},'reception_act',${event.aggregateId},'acta_generada',${act.receivedBy})
      `);
      await tx.execute(sql`
        update agd.reception_acts set pdf_version_id=${version},pdf_ref=${reference},pdf_sha256=${staged.hash},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${event.aggregateId}
      `);
      await this.audit.record(
        { mode: "tenant", orgId: event.organizationId, traceId: event.eventId },
        {
          action: "agd.reception.pdf_generated",
          entityType: "reception_act",
          entityId: event.aggregateId,
          result: "ok",
        },
      );
    } catch (error) {
      await this.files.remove(reference).catch(() => {});
      throw error;
    } finally {
      await this.files.remove(staged.reference).catch(() => {});
    }
  }
}
