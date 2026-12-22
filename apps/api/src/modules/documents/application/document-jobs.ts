import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { FileStore } from "../../../platform/files/file-store.js";
import { ClamAv } from "../../../platform/files/clamav.js";
import { Outbox } from "../../../platform/events/outbox.js";

type Candidate = {
  id: string;
  storage_ref: string;
  sha256: string;
  valid_until: string | null;
  issuer_name: string | null;
  requires_expiry: boolean;
  requires_issuer: boolean;
};

@Injectable()
export class DocumentJobs {
  constructor(
    private readonly database: Database,
    private readonly files: FileStore,
    private readonly antivirus: ClamAv,
    private readonly outbox: Outbox,
  ) {}

  async rescan() {
    if (!(await this.antivirus.ping())) return;
    await this.eachOrganization(async () => {
      const tx = this.database.tx();
      const list = await tx.execute<Candidate>(sql`
        select v.id,v.storage_ref,v.sha256,v.valid_until,d.issuer_name,t.requires_expiry,t.requires_issuer
        from docs.document_versions v join docs.documents d on d.id=v.document_id
        join docs.document_types t on t.code=d.type_code
        where v.status='cuarentena' order by v.updated_at,v.id
        limit 5 for update of v skip locked
      `);
      for (const file of list.rows) await this.rescanVersion(file);
    });
  }

  private async rescanVersion(file: Candidate) {
    let rejection: string | undefined;
    let reference = file.storage_ref;
    if (
      (file.requires_expiry && !file.valid_until) ||
      (file.requires_issuer && !file.issuer_name)
    )
      rejection = "VALIDITY_REQUIRED";
    else if (!(await this.files.verify(reference, file.sha256)))
      rejection = "INTEGRITY_FAILED";
    else {
      const result = await this.antivirus.scan(
        this.files.storedPath(reference),
      );
      if (result === "unavailable") return;
      if (result === "infected") rejection = "FILE_INFECTED";
    }
    if (!rejection)
      reference = await this.files.copyToOriginal(reference, file.sha256);
    await this.database.tx().execute(sql`
      update docs.document_versions set status=${rejection ? "rechazado" : "en_revision"},
      status_reason=${rejection ?? null},storage_ref=${reference},row_version=row_version+1,updated_at=clock_timestamp()
      where id=${file.id}
    `);
    if (rejection === "FILE_INFECTED" || rejection === "INTEGRITY_FAILED") {
      await this.database.tx().execute(sql`
        insert into ops.incident_reports(organization_id,kind,code,severity,summary,dedupe_key)
        values(core.current_org(),'seguridad',${rejection},'alta','Rechazo durante la revisión de cuarentena.',
          ${"document-rescan:" + file.id}) on conflict(dedupe_key) do nothing
      `);
    }
  }

  async removeOrphans() {
    const references = await this.files.staleFiles(
      new Date(Date.now() - 24 * 60 * 60 * 1000),
    );
    const unreferenced = new Set(references);
    await this.eachOrganization(async () => {
      if (!unreferenced.size) return;
      const known = await this.database.tx().execute<{
        storage_ref: string;
      }>(sql`
        select storage_ref from docs.document_versions
      `);
      for (const row of known.rows) unreferenced.delete(row.storage_ref);
    });
    for (const reference of unreferenced) await this.files.remove(reference);
  }

  async expire() {
    await this.eachOrganization(async (organizationId) => {
      const expired = await this.database.tx().execute<{
        id: string;
        document_id: string;
        uploaded_by: string;
      }>(sql`
        update docs.document_versions set status='vencido',row_version=row_version+1,updated_at=clock_timestamp()
        where status='aprobado' and valid_until < (now() at time zone 'America/Caracas')::date
        returning id,document_id,uploaded_by
      `);
      for (const version of expired.rows) {
        await this.outbox.emit({
          name: "docs.evidence.expired",
          version: 1,
          organizationId,
          aggregateType: "document",
          aggregateId: version.document_id,
          payload: {
            documentId: version.document_id,
            documentVersionId: version.id,
            uploadedBy: version.uploaded_by,
          },
        });
      }
      const upcoming = await this.database.tx().execute<{
        id: string;
        document_id: string;
        uploaded_by: string;
        days: number;
      }>(sql`
        select id,document_id,uploaded_by,
          valid_until - (now() at time zone 'America/Caracas')::date as days
        from docs.document_versions where status='aprobado'
          and valid_until - (now() at time zone 'America/Caracas')::date in (30,15,7,1)
      `);
      for (const version of upcoming.rows) {
        await this.outbox.emit({
          name: "docs.evidence.expiring",
          version: 1,
          organizationId,
          aggregateType: "document",
          aggregateId: version.document_id,
          payload: {
            documentId: version.document_id,
            documentVersionId: version.id,
            uploadedBy: version.uploaded_by,
            days: version.days,
          },
        });
      }
      await this.database.tx().execute(sql`
        update core.org_authorizations set status='vencida',row_version=row_version+1,updated_at=clock_timestamp()
        where status='vigente' and valid_until < (now() at time zone 'America/Caracas')::date
      `);
    });
  }

  private async eachOrganization(work: (id: string) => Promise<void>) {
    const { rows } = await this.database
      .tx()
      .execute<{ id: string }>(
        sql`select id from core.organizations order by id`,
      );
    for (const row of rows)
      await this.database.withOrganization(row.id, "trabajo_programado", () =>
        work(row.id),
      );
  }
}
