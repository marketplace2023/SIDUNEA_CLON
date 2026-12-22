import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import type { InternalEvent } from "../../../platform/events/outbox.js";
import { SequenceService } from "../../identity/index.js";

@Injectable()
export class CrossAccessConsumer implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly registry: EventRegistry,
    private readonly sequence: SequenceService,
  ) {}

  onModuleInit() {
    this.registry.add({
      code: "ops.cross-access",
      name: "identity.cross_access.detected",
      version: 1,
      receive: (event) =>
        this.db.withMode("worker", "incidente_acceso_ajeno", () =>
          this.receive(event),
        ),
    });
  }

  private async receive(event: InternalEvent) {
    const { rows } = await this.db.tx().execute<{ id: string }>(sql`
      select id from ops.outbox_events
      where name='identity.cross_access.detected' and aggregate_id=${event.aggregateId}
        and created_at between ${event.occurredAt}::timestamptz - interval '10 minutes' and ${event.occurredAt}::timestamptz
      order by created_at desc limit 3
    `);
    if (rows.length < 3) return;
    const platform = (
      await this.db.tx().execute<{ id: string }>(sql`
      select id from core.organizations where kind='plataforma' and tax_id='J-00000000-0'
    `)
    ).rows[0];
    if (!platform) throw new Error("PLATFORM_NOT_SEEDED");
    await this.db.withOrganization(
      platform.id,
      "incidente_acceso_ajeno",
      async () => {
        const key = "acceso-ajeno:" + event.aggregateId;
        const tx = this.db.tx();
        if (
          (
            await tx.execute(
              sql`select id from ops.incident_reports where dedupe_key=${key}`,
            )
          ).rowCount
        )
          return;
        const code = await this.sequence.nextCode(platform.id, "INC");
        await tx.execute(sql`
        insert into ops.incident_reports(organization_id,kind,code,severity,summary,dedupe_key)
        values(${platform.id},'seguridad',${code},'alta',
          'Se detectaron tres intentos de acceso a registros de otra empresa en diez minutos.',${key})
        on conflict(dedupe_key) do nothing
      `);
      },
    );
  }
}
