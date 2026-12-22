import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { Outbox, type InternalEvent } from "../../../platform/events/outbox.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { SequenceService } from "../../identity/index.js";
import { Certificates, today } from "./certificates.js";
type Subject = {
  holder: string;
  course: string;
  academy: string;
  version: number;
  hours: string;
  issuer: string;
  issued: string;
  until: string | null;
};
export const CERTIFICATE_ORIGIN = Symbol("certificate-origin");
@Injectable()
export class CertificateConsumer
  extends CommandQueries
  implements OnModuleInit
{
  constructor(
    db: Database,
    private readonly registry: EventRegistry,
    private readonly files: FileStore,
    private readonly sequence: SequenceService,
    private readonly audit: AuditWriter,
    private readonly certificates: Certificates,
    private readonly events: Outbox,
    @Inject(CERTIFICATE_ORIGIN) private readonly origin: string,
  ) {
    super(db);
  }
  onModuleInit() {
    for (const name of [
      "lms.enrollment.completed",
      "lms.certificate.requested",
    ])
      this.registry.add({
        code: "lms.certificate.issue",
        name,
        version: 1,
        receive: (e) => this.issue(e),
      });
    this.registry.add({
      code: "lms.certificate.cancel",
      name: "market.seller_order.cancelled",
      version: 1,
      receive: async (e) => {
        const rows = await this.rows(
          sql`select t.id from lms.training_certificates t join lms.enrollments m on m.id=t.enrollment_id where m.seller_order_id=${e.aggregateId} and m.status='cancelada' and t.organization_id=core.current_org()`,
        );
        for (const row of rows)
          await this.certificates.invalidate(
            { mode: "tenant", orgId: e.organizationId, traceId: e.eventId },
            row.id,
            "revocada",
            "Subpedido cancelado",
          );
      },
    });
  }
  async refresh() {
    const orgs = await this.rows(
      sql`select id from core.organization_directory where kind='academia'`,
    );
    for (const org of orgs)
      await this.db.withOrganization(org.id, "trabajo_programado", async () => {
        const expired = await this.rows(
          sql`select id from lms.training_certificates where organization_id=core.current_org() and status='vigente' and valid_until<${today}`,
        );
        for (const row of expired)
          await this.certificates.invalidate(
            { mode: "tenant", orgId: org.id, traceId: randomUUID() },
            row.id,
            "vencida",
            "Fin de vigencia",
          );
        const missing = await this.rows(
          sql`select e.id from lms.enrollments e where organization_id=core.current_org() and status='completada' and completed_at<now()-interval '10 minutes' and not exists(select from lms.training_certificates where enrollment_id=e.id) limit 100`,
        );
        for (const row of missing)
          await this.events.emit({
            name: "lms.certificate.requested",
            version: 1,
            organizationId: org.id,
            aggregateType: "enrollment",
            aggregateId: row.id,
            payload: { enrollmentId: row.id },
          });
      });
  }
  private async issue(event: InternalEvent) {
    const org = event.organizationId;
    const [s] = await this
      .rows<Subject>(sql`select lms.certificate_holder(e.id) holder,c.title course,o.trade_name academy,v.version_no version,v.hours::text hours,v.approved_by issuer,
(e.completed_at at time zone 'America/Caracas')::date::text issued,
((e.completed_at at time zone 'America/Caracas')::date+make_interval(months=>v.validity_months))::date::text until
from lms.enrollments e join lms.course_versions v on v.id=e.course_version_id join lms.courses c on c.id=v.course_id join core.organizations o on o.id=e.organization_id
where e.id=${event.aggregateId} and e.organization_id=core.current_org() and e.status='completada' and o.kind='academia' for update of e`);
    if (!s) return;
    if (
      (
        await this.rows(
          sql`select id from lms.training_certificates where enrollment_id=${event.aggregateId}`,
        )
      ).length
    )
      return;
    const token = randomBytes(16).toString("hex");
    const code = "LMS-" + randomBytes(10).toString("hex").toUpperCase();
    const url = new URL("/constancias/" + token, this.origin).href;
    const qr = await QRCode.toBuffer(url, {
      width: 360,
      margin: 4,
      errorCorrectionLevel: "M",
    });
    const pdf = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 32,
      info: { Title: "Constancia " + code },
    });
    const staged = this.files.stage(pdf);
    pdf.rect(26, 26, 790, 542).lineWidth(2).stroke("#183451");
    pdf.rect(46, 49, 42, 5).fill("#008476");
    pdf
      .fillColor("#183451")
      .font("Helvetica-Bold")
      .fontSize(13)
      .text(s.academy, 48, 68, { width: 720 });
    pdf.fontSize(31).text("Constancia de formación", 48, 119);
    pdf.font("Helvetica").fontSize(13).text("Se acredita que", 48, 184);
    pdf
      .font("Helvetica-Bold")
      .fontSize(21)
      .text(s.holder, 48, 206, { width: 730, height: 56, ellipsis: true });
    pdf.font("Helvetica").fontSize(13).text("aprobó el curso", 48, 270);
    pdf
      .font("Helvetica-Bold")
      .fontSize(19)
      .text(s.course, 48, 292, { width: 727, height: 78, ellipsis: true });
    pdf
      .font("Helvetica")
      .fontSize(12)
      .text("Versión " + s.version + "   /   " + s.hours + " horas", 48, 383);
    pdf.text(
      "Emisión  " +
        s.issued +
        "     Vigencia  " +
        (s.until ?? "Sin vencimiento"),
      48,
      406,
    );
    pdf.font("Helvetica-Bold").text(code, 48, 445);
    pdf.image(qr, 637, 383, { width: 148 });
    pdf
      .font("Helvetica")
      .fontSize(10)
      .text("Verificar vigencia en línea", 648, 534, {
        link: url,
        underline: true,
      });
    pdf
      .fontSize(10)
      .text("Código de verificación  " + token, 48, 469, { link: url });
    pdf.text(
      "Formación interna. No equivale a una licencia ni a una autorización legal.",
      48,
      532,
    );
    pdf.end();
    const file = await staged;
    const ref = this.files.target(file, false);
    try {
      const number = await this.sequence.nextCode(org, "DOC");
      const doc = await this.one(
        sql`insert into docs.documents(organization_id,code,type_code,title,issuer_name,external_number,created_by) values(core.current_org(),${number},'AGD-LMS-DOC-INF-014',${"Constancia " + code},${s.academy},${code},${s.issuer}) returning id`,
      );
      const version = await this
        .one(sql`insert into docs.document_versions(document_id,organization_id,version_no,sha256,mime_type,size_bytes,storage_ref,original_name,status,uploaded_by,created_by)
values(${doc.id},core.current_org(),1,${file.hash},'application/pdf',${file.bytes},${ref},${code + ".pdf"},'normalizado',${s.issuer},${s.issuer}) returning id`);
      await this.rows(
        sql`update docs.documents set current_version_id=${version.id} where id=${doc.id}`,
      );
      const cert = await this
        .one(sql`insert into lms.training_certificates(organization_id,enrollment_id,code,verification_code,holder,course,issued_on,valid_until,document_id,pdf_version_id,created_by)
values(core.current_org(),${event.aggregateId},${code},${token},${s.holder},${s.course},${s.issued},${s.until},${doc.id},${version.id},${s.issuer}) returning id`);
      await this.rows(
        sql`insert into docs.document_links(organization_id,document_id,entity_type,entity_id,purpose,created_by) values(core.current_org(),${doc.id},'training_certificate',${cert.id},'constancia_generada',${s.issuer})`,
      );
      await this.audit.record(
        { mode: "tenant", orgId: org, traceId: event.eventId },
        {
          action: "lms.certificate.issued",
          entityType: "training_certificate",
          entityId: cert.id,
          result: "ok",
        },
      );
      await this.files.promote(file, ref);
    } finally {
      await this.files.remove(file.reference).catch(() => {});
    }
  }
}
