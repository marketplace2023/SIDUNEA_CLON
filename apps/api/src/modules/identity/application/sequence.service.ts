import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";

const years = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  timeZone: "America/Caracas",
});

@Injectable()
export class SequenceService {
  constructor(private readonly db: Database) {}

  async nextCode(orgId: string, kind: string) {
    const year = Number(years.format(new Date()));
    const result = await this.db.tx().execute<{
      last_value: string | bigint;
    }>(sql`
      insert into core.number_sequences(organization_id,kind,year,last_value)
      values(${orgId},${kind},${year},1)
      on conflict(organization_id,kind,year) do update set last_value=core.number_sequences.last_value+1
      returning last_value
    `);
    const value = result.rows[0]?.last_value;
    if (value === undefined) throw new Error("SEQUENCE_NOT_ALLOCATED");
    return kind + "-" + year + "-" + String(value).padStart(6, "0");
  }
}
