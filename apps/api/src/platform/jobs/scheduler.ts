import { Inject, Injectable, Optional } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../db/database.js";

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Caracas",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});

export const EXTRA_SCHEDULE = Symbol("extra-schedule");
export type ExtraSchedule = (now: Date, caracasTime: string) => string[];

@Injectable()
export class JobScheduler {
  constructor(
    private readonly database: Database,
    @Optional() @Inject(EXTRA_SCHEDULE) private readonly extra?: ExtraSchedule,
  ) {}

  async schedule(now = new Date()) {
    const at = new Date(
      Math.floor(now.getTime() / 60_000) * 60_000,
    ).toISOString();
    const time = clock.format(now);
    const kinds = this.extra?.(now, time) ?? [];
    if (now.getUTCMinutes() % 15 === 0) kinds.push("ops.seal-audit");
    if (time === "02:00") kinds.push("ops.verify-audit");
    if (time === "03:00") kinds.push("identity.cleanup");
    if (!kinds.length) return;

    await this.database.run({ mode: "worker" }, async () => {
      for (const kind of kinds) {
        await this.database.tx().execute(sql`
          insert into ops.internal_jobs(kind, run_at, unique_key)
          values (${kind}, ${at}::timestamptz, ${kind + ":" + at})
          on conflict (unique_key) do nothing
        `);
      }
    });
  }
}
