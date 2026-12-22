import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../db/database.js";

export interface EventDraft {
  name: string;
  version: number;
  organizationId: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}
export interface InternalEvent extends EventDraft {
  eventId: string;
  occurredAt: string;
}

@Injectable()
export class Outbox {
  constructor(private readonly database: Database) {}

  async emit(event: EventDraft) {
    const tx = this.database.tx();
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${event.aggregateId}, 19001))`,
    );
    const row = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
    const id = row.rows[0]?.id;
    if (!id) throw new Error("OUTBOX_ID_UNAVAILABLE");
    await tx.execute(sql`
      insert into ops.outbox_events(id, name, version, organization_id, aggregate_type, aggregate_id, payload, created_at)
      values (${id}, ${event.name}, ${event.version}, ${event.organizationId}, ${event.aggregateType},
        ${event.aggregateId}, ${JSON.stringify(event.payload)}::jsonb, clock_timestamp())
    `);
    return id;
  }
}
