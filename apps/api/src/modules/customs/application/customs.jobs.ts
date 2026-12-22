import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";

// Avisa una vez de cada cuenta In Bond a la que le quedan 30 días o menos y de cada tránsito que no llegó a tiempo.
@Injectable()
export class CustomsJobs {
  constructor(
    private readonly db: Database,
    private readonly events: Outbox,
  ) {}
  async remind() {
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
    for (const { id: org } of companies.rows)
      await this.db.withOrganization(org, "trabajo_programado", async () => {
        const tx = this.db.tx();
        const bonds = await tx.execute<{ case_id: string }>(
          sql`update customs.bonded_accounts a set reminded_at=now(),updated_at=now() from customs.bonded_balances b where b.account_id=a.id and b.balance>0 and a.reminded_at is null and a.due_on<=(now() at time zone 'America/Caracas')::date+30 and a.organization_id=${org} returning a.case_id`,
        );
        const transits = await tx.execute<{ case_id: string }>(
          sql`update customs.transit_operations set reminded_at=now(),updated_at=now() where status='en_transito' and reminded_at is null and due_at<now() and organization_id=${org} returning case_id`,
        );
        for (const [name, rows] of [
          ["bond.due", bonds.rows],
          ["transit.overdue", transits.rows],
        ] as const)
          for (const { case_id } of rows)
            await this.events.emit({
              organizationId: org,
              aggregateId: case_id,
              aggregateType: "customs_case",
              name: "customs." + name,
              version: 1,
              payload: { caseId: case_id },
            });
      });
  }
}
