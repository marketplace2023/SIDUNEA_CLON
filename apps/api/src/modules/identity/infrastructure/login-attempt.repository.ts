import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { limitReached } from "../domain/login-policy.js";

@Injectable()
export class LoginAttemptRepository {
  constructor(private readonly db: Database) {}

  async limit(login: string, ip: string) {
    const tx = this.db.tx();
    // Serialize shared counters for a login and a source without serializing unrelated callers.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${"agd-login:" + login},1))`,
    );
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${"agd-ip:" + ip},2))`,
    );
    const counts = (
      await tx.execute<{
        login_and_ip: number;
        login_only: number;
        ip_only: number;
      }>(sql`
      select count(*) filter(where login=${login} and ip=${ip}::inet)::int as login_and_ip,
        count(*) filter(where login=${login})::int as login_only,
        count(*) filter(where ip=${ip}::inet)::int as ip_only
      from core.login_attempts where not succeeded and attempted_at >= clock_timestamp()-interval '15 minutes'
        and (login=${login} or ip=${ip}::inet)
    `)
    ).rows[0];
    return counts ? limitReached(counts) : false;
  }

  async record(login: string, ip: string, succeeded: boolean) {
    await this.db.tx().execute(sql`
      insert into core.login_attempts(login,ip,succeeded) values(${login},${ip}::inet,${succeeded})
    `);
  }
}
