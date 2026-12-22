import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { randomToken, sha256 } from "../../../platform/crypto.js";
import {
  membershipsOf,
  permissionsOf,
  type UserRecord,
} from "./user.repository.js";
import type { Membership } from "../domain/effective-permissions.js";
import { AppError } from "../../../platform/http/app-error.js";

export const tokenDigest = (token: string) => Buffer.from(sha256(token), "hex");
export const sessionCookies = () => ({
  session: randomToken(),
  csrf: randomToken(),
});
export type SessionCookies = ReturnType<typeof sessionCookies>;
export type SessionRecord = UserRecord & {
  session_id: string;
  active_org_id: string | null;
  active_recinto_id: string | null;
  csrf_hash: Buffer;
  mfa_verified_at: Date | string | null;
  has_factor: boolean;
  idle: boolean;
};

const validSession = sql`s.revoked_at is null and s.expires_at>clock_timestamp()
  and s.last_seen_at>clock_timestamp()-interval '30 minutes' and u.status='activo'`;
const sessionFields = sql`u.id,u.login,u.full_name,u.password_hash,u.status,u.must_change_password,
    s.id as session_id,s.active_org_id,s.active_recinto_id,s.csrf_hash,s.mfa_verified_at,
    s.last_seen_at<clock_timestamp()-interval '1 minute' as idle,
    exists(select 1 from core.mfa_factors f where f.user_id=u.id and f.confirmed_at is not null) as has_factor`;
const source = sql`from core.sessions s join core.users u on u.id=s.user_id`;
const sessionQuery = sql`select ${sessionFields} ${source}`;

@Injectable()
export class SessionRepository {
  constructor(private readonly db: Database) {}

  // Every request reads this, so access data comes in the same round trip.
  async fromToken(token: string) {
    const match = (
      await this.db.tx().execute<
        SessionRecord & {
          memberships: Membership[];
          permissions: string[];
        }
      >(sql`
      select ${sessionFields},
        coalesce((select json_agg(a order by a.id) from (${membershipsOf(sql`u.id`)}) a),'[]') as memberships,
        array(select a.code from (${permissionsOf(sql`u.id`, sql`s.active_org_id`, sql`s.active_recinto_id`)}) a) as permissions
      ${source} where s.token_hash=${tokenDigest(token)} and ${validSession}
    `)
    ).rows[0];
    if (match?.idle)
      await this.db.tx().execute(sql`
      update core.sessions set last_seen_at=clock_timestamp()
      where id=${match.session_id} and token_hash=${tokenDigest(token)} and revoked_at is null
        and last_seen_at<clock_timestamp()-interval '1 minute'
    `);
    return match;
  }

  async locked(id: string, userId: string) {
    const session = (
      await this.db.tx().execute<SessionRecord>(sql`
      ${sessionQuery} where s.id=${id} and s.user_id=${userId} and ${validSession} for update of u,s
    `)
    ).rows[0];
    if (!session) throw new AppError(401, "UNAUTHENTICATED");
    return session;
  }

  async create(
    userId: string,
    orgId: string | null,
    recintoId: string | null,
    ip: string,
    userAgent: string | undefined,
  ) {
    const cookies = sessionCookies();
    const result = await this.db.tx().execute<{ id: string }>(sql`
      insert into core.sessions(user_id,token_hash,csrf_hash,active_org_id,active_recinto_id,ip,user_agent,expires_at)
      values (${userId},${tokenDigest(cookies.session)},${tokenDigest(cookies.csrf)},${orgId},${recintoId},
        ${ip}::inet,${userAgent ?? null},clock_timestamp()+interval '12 hours')
      returning id
    `);
    const id = result.rows[0]?.id;
    if (!id) throw new Error("SESSION_NOT_CREATED");
    return { id, cookies };
  }

  async rotate(sessionId: string, verified = false) {
    const cookies = sessionCookies();
    await this.db.tx().execute(sql`
      update core.sessions set token_hash=${tokenDigest(cookies.session)},csrf_hash=${tokenDigest(cookies.csrf)},
        mfa_verified_at=case when ${verified} then clock_timestamp() else mfa_verified_at end,
        mfa_failed_attempts=case when ${verified} then 0 else mfa_failed_attempts end,
        mfa_failure_window_at=case when ${verified} then null else mfa_failure_window_at end
      where id=${sessionId}
    `);
    return cookies;
  }

  async mfaFailed(sessionId: string) {
    const count =
      (
        await this.db.tx().execute<{ mfa_failed_attempts: number }>(sql`
      update core.sessions set
        mfa_failed_attempts=case when mfa_failure_window_at>clock_timestamp()-interval '15 minutes'
          then mfa_failed_attempts+1 else 1 end,
        mfa_failure_window_at=case when mfa_failure_window_at>clock_timestamp()-interval '15 minutes'
          then mfa_failure_window_at else clock_timestamp() end
      where id=${sessionId} returning mfa_failed_attempts
    `)
      ).rows[0]?.mfa_failed_attempts ?? 0;
    if (count >= 5)
      await this.db.tx().execute(sql`
      update core.sessions set revoked_at=clock_timestamp(), revoked_reason='mfa_attempts' where id=${sessionId}
    `);
    return count;
  }
}
