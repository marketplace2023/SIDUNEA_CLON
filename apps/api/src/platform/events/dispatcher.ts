import { Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../db/database.js";
import type { InternalEvent } from "./outbox.js";
import { EventRegistry } from "./registry.js";

type EventRow = InternalEvent & { attempts: number } & Record<string, unknown>;
const delays = [10, 60, 600, 3600, 21600];

@Injectable()
export class EventDispatcher {
  private readonly logger = new Logger(EventDispatcher.name);

  constructor(
    private readonly database: Database,
    private readonly consumers: EventRegistry,
  ) {}

  async drain(limit = 50) {
    for (let processed = 0; processed < limit; processed++) {
      if (!(await this.dispatchNext())) return;
    }
  }

  private async dispatchNext() {
    return this.database.run({ mode: "worker" }, async () => {
      const tx = this.database.tx();
      const rows = await tx.execute<EventRow>(sql`
        select e.id as "eventId", e.name, e.version, e.organization_id as "organizationId",
          e.aggregate_type as "aggregateType", e.aggregate_id as "aggregateId", e.payload, e.attempts,
          to_char(e.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "occurredAt"
        from ops.outbox_events e where e.status = 'pendiente' and e.next_attempt_at <= clock_timestamp()
          and not exists (
            select 1 from ops.outbox_events p
            where p.aggregate_id = e.aggregate_id and p.status in ('pendiente','fallido')
              and (p.created_at,p.id) < (e.created_at,e.id)
          )
        order by e.created_at, e.id limit 1 for update of e skip locked
      `);
      const event = rows.rows[0];
      if (!event) return false;
      try {
        for (const consumer of this.consumers.list(event.name, event.version)) {
          await this.database.runIndependent({ mode: "worker" }, async () => {
            const result = await this.database.tx().execute(sql`
              insert into ops.inbox_events(event_id, consumer_code) values (${event.eventId}, ${consumer.code})
              on conflict do nothing returning event_id
            `);
            if (!result.rowCount) return;
            await this.database.withOrganization(
              event.organizationId,
              "consumir_evento",
              () => consumer.receive(event),
            );
          });
        }
        await tx.execute(
          sql`update ops.outbox_events set status='entregado', last_error=null where id=${event.eventId}`,
        );
      } catch (error) {
        const errorName = error instanceof Error ? error.name : "ConsumerError";
        const wait = delays[event.attempts];
        await tx.execute(sql`
          update ops.outbox_events set attempts = attempts + 1, last_error = ${errorName},
            status = ${wait === undefined ? "fallido" : "pendiente"},
            next_attempt_at = clock_timestamp() + (${wait ?? 0} * interval '1 second')
          where id = ${event.eventId}
        `);
        this.logger.warn({
          eventId: event.eventId,
          attempts: event.attempts + 1,
          error: errorName,
        });
      }
      return true;
    });
  }
}
