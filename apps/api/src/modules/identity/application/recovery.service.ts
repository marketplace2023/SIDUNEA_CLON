import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  completeRecovery,
  recoveryRequestRow,
} from "@repo/contracts/identity/recovery";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { randomToken } from "../../../platform/crypto.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  checkNewPassword,
  createPasswordHash,
} from "../domain/password-policy.js";
import { tokenDigest } from "../infrastructure/session.repository.js";
import { OrganizationReviewService } from "./organization-review.service.js";

@Injectable()
export class RecoveryService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly organizationReview: OrganizationReviewService,
    private readonly events: Outbox,
  ) {}

  request(login: string, reason: string, ip: string, traceId: string) {
    return this.db.run({ mode: "auth" }, async () => {
      const tx = this.db.tx();
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${ip}, 9347))`,
      );
      const rate =
        (
          await tx.execute<{ n: number }>(sql`
        select count(*)::int n from core.recovery_attempts where ip=${ip}::inet
          and attempted_at>=clock_timestamp()-interval '1 hour'
      `)
        ).rows[0]?.n ?? 0;
      if (rate >= 3) return;
      await tx.execute(
        sql`insert into core.recovery_attempts(ip) values(${ip}::inet)`,
      );
      const user = (
        await tx.execute<{ id: string }>(
          sql`select id from core.users where login=${login} and status='activo' for update`,
        )
      ).rows[0];
      if (!user) return;
      const existing =
        await tx.execute(sql`select id from core.recovery_requests where user_id=${user.id}
        and ((status='pendiente' and created_at>=clock_timestamp()-interval '30 days')
          or (status='aprobada' and expires_at>clock_timestamp())) limit 1`);
      if (existing.rowCount) return;
      const row = (
        await tx.execute<{ id: string }>(sql`
        insert into core.recovery_requests(user_id,reason,ip) values(${user.id},${reason},${ip}::inet) returning id
      `)
      ).rows[0];
      if (!row) throw new Error("RECOVERY_REQUEST_NOT_CREATED");
      const platformId = await this.organizationReview.platformId();
      await this.events.emit({
        name: "identity.recovery.requested",
        version: 1,
        organizationId: platformId,
        aggregateType: "recovery_request",
        aggregateId: row.id,
        payload: { requestId: row.id },
      });
      await this.audit.record(
        { mode: "auth", orgId: platformId, traceId },
        {
          action: "recovery.request",
          entityType: "recovery_request",
          entityId: row.id,
          result: "ok",
        },
      );
    });
  }

  pending(ctx: SessionContext) {
    return this.db.run(ctx, async () =>
      (
        await this.db.tx().execute(sql`
      select r.id,r.user_id as "userId",u.login,r.reason,r.created_at as "createdAt"
      from core.recovery_requests r join core.users u on u.id=r.user_id where r.status='pendiente'
      and r.created_at>=clock_timestamp()-interval '30 days' order by r.created_at,r.id limit 200
    `)
      ).rows.map((row) =>
        recoveryRequestRow.parse({
          ...row,
          createdAt: new Date(String(row.createdAt)).toISOString(),
        }),
      ),
    );
  }

  decide(
    ctx: SessionContext,
    id: string,
    approve: boolean,
    reset: boolean,
    reason?: string,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const known = (
        await tx.execute<{ user_id: string; status: string }>(sql`
        select user_id,status from core.recovery_requests where id=${id}
      `)
      ).rows[0];
      if (!known) throw new AppError(404, "NOT_FOUND");
      if (known.user_id === ctx.userId) throw new AppError(422, "SAME_PERSON");
      await tx.execute(
        sql`select id from core.users where id=${known.user_id} for update`,
      );
      const code = approve ? randomToken() : undefined;
      const expiresAt = approve
        ? new Date(Date.now() + 30 * 60_000).toISOString()
        : undefined;
      const decision = await tx.execute(sql`
        update core.recovery_requests set status=${approve ? "aprobada" : "rechazada"},reviewed_by=${ctx.userId},
          temp_code_hash=${code ? tokenDigest(code) : null},expires_at=${expiresAt ?? null},reset_mfa=${approve && reset},
          review_reason=${reason ?? null},row_version=row_version+1,updated_at=clock_timestamp()
        where id=${id} and status='pendiente' and created_at>=clock_timestamp()-interval '30 days' returning id
      `);
      if (!decision.rowCount) throw new AppError(409, "INVALID_STATE");
      await this.audit.record(ctx, {
        action: approve ? "recovery.approve" : "recovery.reject",
        entityType: "recovery_request",
        entityId: id,
        result: "ok",
        reason,
      });
      return code && expiresAt ? { code, expiresAt } : undefined;
    });
  }

  complete(input: z.output<typeof completeRecovery>, traceId: string) {
    return this.db.run({ mode: "auth" }, async () => {
      const tx = this.db.tx();
      const user = (
        await tx.execute<{ id: string }>(sql`
        select id from core.users where login=${input.login} and status='activo' for update
      `)
      ).rows[0];
      if (!user) throw new AppError(422, "INVALID_CODE");
      const used = (
        await tx.execute<{ id: string; reset_mfa: boolean }>(sql`
        update core.recovery_requests set status='usada',temp_code_hash=null,row_version=row_version+1,updated_at=clock_timestamp()
        where user_id=${user.id} and status='aprobada' and temp_code_hash=${tokenDigest(input.code)}
          and expires_at>clock_timestamp() returning id,reset_mfa
      `)
      ).rows[0];
      if (!used) throw new AppError(422, "INVALID_CODE");
      checkNewPassword(input.login, input.newPassword);
      const digest = await createPasswordHash(input.newPassword);
      await tx.execute(sql`update core.users set password_hash=${digest},must_change_password=false,row_version=row_version+1,
        updated_at=clock_timestamp() where id=${user.id}`);
      await tx.execute(sql`update core.sessions set revoked_at=clock_timestamp(),revoked_reason='account_recovered'
        where user_id=${user.id} and revoked_at is null`);
      if (used.reset_mfa) {
        await tx.execute(
          sql`delete from core.mfa_factors where user_id=${user.id}`,
        );
        await tx.execute(
          sql`delete from core.recovery_codes where user_id=${user.id}`,
        );
      }
      await this.audit.record(
        { mode: "auth", userId: user.id, traceId },
        {
          action: "recovery.complete",
          entityType: "recovery_request",
          entityId: used.id,
          result: "ok",
        },
      );
    });
  }
}
