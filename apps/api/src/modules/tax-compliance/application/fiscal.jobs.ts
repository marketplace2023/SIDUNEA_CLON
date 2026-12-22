import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { Outbox } from "../../../platform/events/outbox.js";

@Injectable()
export class FiscalJobs implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly registry: EventRegistry,
    private readonly events: Outbox,
  ) {}
  onModuleInit() {
    for (const name of ["docs.evidence.expired", "docs.evidence.revoked"]) {
      this.registry.add({
        name,
        version: 1,
        code: "fiscal.evidence",
        receive: async (event) => {
          const version = event.payload.documentVersionId;
          if (typeof version === "string") await this.refresh(version);
        },
      });
    }
  }
  async refresh(version?: string) {
    const companies = await this.db.withMode(
      "worker",
      "trabajo_programado",
      () =>
        this.db
          .tx()
          .execute<{ id: string }>(
            sql`select id from core.organizations where kind='agd' order by id`,
          ),
    );
    for (const { id: org } of companies.rows) {
      await this.db.withOrganization(org, "trabajo_programado", async () => {
        const tx = this.db.tx();
        const changed = await tx.execute<{
          id: string;
          obligation_id: string;
        }>(sql`update fiscal.fiscal_evidence e set status='revocada',review_note='Documento vencido, sustituido o revocado',updated_at=now(),row_version=e.row_version+1
from fiscal.evidence_state s where s.id=e.id and e.organization_id=${org} and e.status in ('pendiente','conforme')
and (${version ?? null}::uuid is null or e.version_id=${version ?? null}) and s.effective_status='revocada' returning e.id,e.obligation_id`);
        for (const item of changed.rows) {
          await tx.execute(
            sql`select fiscal.refresh_obligation(${item.obligation_id})`,
          );
          await this.events.emit({
            organizationId: org,
            aggregateId: item.id,
            aggregateType: "fiscal_evidence",
            name: "fiscal.evidence.revoked",
            version: 1,
            payload: { id: item.id },
          });
        }
        if (version) return;
        const due = await tx.execute<{
          id: string;
          status: string;
        }>(sql`update fiscal.obligations set reminded_at=now(),updated_at=now(),row_version=row_version+1,
status=case when due_on<(now() at time zone 'America/Caracas')::date then 'vencida' else 'pendiente' end
where status='pendiente' and (due_on<(now() at time zone 'America/Caracas')::date or (reminded_at is null and due_on<=(now() at time zone 'America/Caracas')::date+3)) returning id,status`);
        for (const item of due.rows)
          await this.events.emit({
            organizationId: org,
            aggregateId: item.id,
            aggregateType: "fiscal_obligation",
            name:
              item.status === "vencida"
                ? "fiscal.obligation.overdue"
                : "fiscal.obligation.due",
            version: 1,
            payload: { id: item.id },
          });
      });
    }
  }
}
