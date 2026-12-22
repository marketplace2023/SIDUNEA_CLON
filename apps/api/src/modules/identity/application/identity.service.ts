import { roleHome } from "@repo/contracts/identity/role-homes";
import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  contextBody,
  loginBody,
  meResult,
  passwordBody,
  registerBody,
  sessionList,
  verifyBody,
  type NextStep,
} from "@repo/contracts/identity/auth";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import type { SessionReader } from "../../../platform/http/session-reader.js";
import { activeMemberships } from "../domain/effective-permissions.js";
import {
  checkNewPassword,
  createPasswordHash,
  matchesPassword,
} from "../domain/password-policy.js";
import { sessionNext } from "../domain/session-policy.js";
import { LoginAttemptRepository } from "../infrastructure/login-attempt.repository.js";
import { MfaRepository } from "../infrastructure/mfa.repository.js";
import {
  SessionRepository,
  type SessionRecord,
  tokenDigest,
} from "../infrastructure/session.repository.js";
import { UserRepository } from "../infrastructure/user.repository.js";

export const MFA_KEY = Symbol("mfa-key");
const auth = { mode: "auth" } as const;

function asDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

@Injectable()
export class IdentityService implements SessionReader {
  constructor(
    private readonly db: Database,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly attempts: LoginAttemptRepository,
    private readonly mfa: MfaRepository,
    private readonly audit: AuditWriter,
    @Inject(MFA_KEY) private readonly mfaKey: Buffer,
  ) {}

  register(input: z.input<typeof registerBody>, ip: string, traceId: string) {
    checkNewPassword(input.login, input.password);
    return this.db.run(auth, async () => {
      const tx = this.db.tx();
      let invitation:
        | {
            id: string;
            organization_id: string;
            role_id: string;
            recinto_id: string | null;
            membership_valid_until: Date | null;
          }
        | undefined;
      if (input.invitationCode) {
        const rows = await tx.execute<NonNullable<typeof invitation>>(sql`
          select id,organization_id,role_id,recinto_id,membership_valid_until from core.invitations where
            code_hash=${tokenDigest(input.invitationCode)} and login=${input.login}
            and accepted_at is null and revoked_at is null and expires_at>clock_timestamp()
            and (membership_valid_until is null or membership_valid_until>clock_timestamp())
          for update
        `);
        invitation = rows.rows[0];
        if (!invitation) throw new AppError(422, "INVALID_CODE");
      }
      const stored = await createPasswordHash(input.password);
      const user = (
        await tx.execute<{ id: string }>(sql`
        insert into core.users(login,full_name,password_hash,status)
        values(${input.login},${input.fullName},${stored},${invitation ? "activo" : "pendiente"})
        on conflict(lower(login)) do nothing returning id
      `)
      ).rows[0];
      if (!user) return;
      if (invitation) {
        await tx.execute(sql`
          insert into core.memberships(user_id,organization_id,role_id,recinto_id,valid_until)
          values(${user.id},${invitation.organization_id},${invitation.role_id},${invitation.recinto_id},${invitation.membership_valid_until})
        `);
        await tx.execute(sql`
          update core.invitations set accepted_at=clock_timestamp(),accepted_by=${user.id} where id=${invitation.id}
        `);
      }
      await this.audit.record(
        {
          ...auth,
          userId: user.id,
          orgId: invitation?.organization_id,
          ip,
          traceId,
        },
        {
          action: "register",
          entityType: "user",
          entityId: user.id,
          result: "ok",
        },
      );
    });
  }

  async login(
    input: z.input<typeof loginBody>,
    ip: string,
    userAgent: string | undefined,
    traceId: string,
  ) {
    const result = await this.db.run(auth, async () => {
      const record = await this.users.byLogin(input.login);
      if (await this.attempts.limit(input.login, ip))
        return { failure: "TOO_MANY_ATTEMPTS" } as const;
      const valid = await matchesPassword(
        record?.password_hash,
        input.password,
      );
      if (!record || record.status !== "activo" || !valid) {
        await this.attempts.record(input.login, ip, false);
        await this.audit.record(
          { ...auth, ip, traceId },
          {
            action: "login",
            entityType: "session",
            result: "denegado",
            reason: "INVALID_CREDENTIALS",
          },
        );
        return { failure: "INVALID_CREDENTIALS" } as const;
      }
      const list = await this.users.memberships(record.id);
      const previous = (
        await this.db.tx().execute<{
          active_org_id: string;
          active_recinto_id: string | null;
        }>(sql`
        select active_org_id,active_recinto_id from core.sessions where user_id=${record.id} and active_org_id is not null
        order by last_seen_at desc,id desc limit 1
      `)
      ).rows[0];
      const old =
        previous &&
        activeMemberships(
          list,
          previous.active_org_id,
          previous.active_recinto_id,
        ).length
          ? previous
          : undefined;
      const orgId = old?.active_org_id ?? list[0]?.organization_id ?? null;
      const facility = old
        ? old.active_recinto_id
        : (list[0]?.recinto_id ?? null);
      const session = await this.sessions.create(
        record.id,
        orgId,
        facility,
        ip,
        userAgent,
      );
      const state = await this.sessions.locked(session.id, record.id);
      await this.attempts.record(input.login, ip, true);
      await this.audit.record(
        {
          ...auth,
          userId: record.id,
          orgId: orgId ?? undefined,
          sessionId: session.id,
          ip,
          traceId,
        },
        {
          action: "login",
          entityType: "session",
          entityId: session.id,
          result: "ok",
        },
      );
      return { cookies: session.cookies, next: await this.next(state) };
    });
    if ("failure" in result) {
      throw new AppError(
        result.failure === "TOO_MANY_ATTEMPTS" ? 429 : 401,
        result.failure ?? "INVALID_CREDENTIALS",
      );
    }
    return result;
  }

  readSession(
    rawToken: string,
    traceId: string,
    ip: string,
  ): Promise<SessionContext | undefined> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(rawToken))
      return Promise.resolve(undefined);
    return this.db.run(auth, async () => {
      const row = await this.sessions.fromToken(rawToken);
      if (!row) return;
      const active = activeMemberships(
        row.memberships,
        row.active_org_id,
        row.active_recinto_id,
      );
      if (row.active_org_id && !active.length) return;
      const current = active[0];
      return {
        mode: "tenant",
        userId: row.id,
        sessionId: row.session_id,
        csrfHash: row.csrf_hash,
        traceId,
        ip,
        orgId: row.active_org_id ?? undefined,
        recintoId: row.active_recinto_id ?? undefined,
        orgKind: current?.kind,
        suspended: current?.org_status === "suspendida",
        mfaVerifiedAt: row.mfa_verified_at ? asDate(row.mfa_verified_at) : null,
        next: await this.next(
          row,
          active.some((member) => member.requires_mfa),
        ),
        permissions: new Set(row.permissions),
      };
    });
  }

  me(context: SessionContext) {
    return this.db.run(auth, async () =>
      this.profile(
        await this.sessions.locked(context.sessionId, context.userId),
      ),
    );
  }

  switchContext(context: SessionContext, input: z.input<typeof contextBody>) {
    return this.db.run(auth, async () => {
      const row = await this.sessions.locked(context.sessionId, context.userId);
      const choices = (await this.users.memberships(row.id)).filter(
        (membership) => membership.organization_id === input.organizationId,
      );
      const facility =
        input.recintoId ??
        (choices.some((member) => !member.recinto_id)
          ? null
          : (choices[0]?.recinto_id ?? null));
      if (!activeMemberships(choices, input.organizationId, facility).length)
        throw new AppError(404, "NOT_FOUND");
      if (facility) {
        const recinto = await this.db.withOrganization(
          input.organizationId,
          "login",
          async () =>
            await this.db
              .tx()
              .execute(
                sql`select id from core.recintos where id=${facility} and active`,
              ),
        );
        if (!recinto.rowCount) throw new AppError(404, "NOT_FOUND");
      }
      await this.db.tx()
        .execute(sql`update core.sessions set active_org_id=${input.organizationId},
         active_recinto_id=${facility} where id=${row.session_id}`);
      const cookies = await this.sessions.rotate(row.session_id);
      const output = await this.profile({
        ...row,
        active_org_id: input.organizationId,
        active_recinto_id: facility,
      });
      await this.audit.record(
        {
          ...context,
          orgId: input.organizationId,
          recintoId: facility ?? undefined,
        },
        {
          action: "switch_context",
          entityType: "session",
          entityId: row.session_id,
          result: "ok",
        },
      );
      return { output, cookies };
    });
  }

  changePassword(context: SessionContext, input: z.input<typeof passwordBody>) {
    return this.db.run(auth, async () => {
      const row = await this.sessions.locked(context.sessionId, context.userId);
      if (context.next === "mfa_setup" || context.next === "mfa_verify")
        throw new AppError(403, "MFA_REQUIRED");
      if (!(await matchesPassword(row.password_hash, input.currentPassword)))
        throw new AppError(401, "INVALID_CREDENTIALS");
      checkNewPassword(row.login, input.newPassword);
      const newHash = await createPasswordHash(input.newPassword);
      const tx = this.db.tx();
      await tx.execute(sql`update core.users set password_hash=${newHash}, must_change_password=false,
        row_version=row_version+1,updated_at=clock_timestamp() where id=${row.id}`);
      await tx.execute(sql`update core.sessions set revoked_at=clock_timestamp(),revoked_reason='password_changed'
        where user_id=${row.id} and id<>${row.session_id} and revoked_at is null`);
      await this.audit.record(context, {
        action: "change_password",
        entityType: "user",
        entityId: row.id,
        result: "ok",
      });
      return this.sessions.rotate(row.session_id);
    });
  }

  listSessions(context: SessionContext) {
    return this.db.run(
      { mode: "tenant", userId: context.userId, orgId: context.orgId },
      async () => {
        const rows = await this.db.tx().execute<{
          id: string;
          created_at: Date | string;
          last_seen_at: Date | string;
          ip: string | null;
          user_agent: string | null;
        }>(sql`
        select id,created_at,last_seen_at,host(ip) as ip,user_agent from core.sessions
        where user_id=${context.userId} and revoked_at is null and expires_at>clock_timestamp()
          and last_seen_at>clock_timestamp()-interval '30 minutes'
        order by last_seen_at desc,id desc
      `);
        return sessionList.parse(
          rows.rows.map((row) => ({
            id: row.id,
            createdAt: asDate(row.created_at).toISOString(),
            lastSeenAt: asDate(row.last_seen_at).toISOString(),
            ip: row.ip,
            userAgent: row.user_agent,
            current: row.id === context.sessionId,
          })),
        );
      },
    );
  }

  revokeSession(context: SessionContext, id: string) {
    return this.db.run(
      { mode: "tenant", userId: context.userId, orgId: context.orgId },
      async () => {
        const result = await this.db.tx()
          .execute(sql`update core.sessions set revoked_at=clock_timestamp(),
        revoked_reason='logout' where id=${id} and user_id=${context.userId} and revoked_at is null returning id`);
        if (!result.rowCount) throw new AppError(404, "NOT_FOUND");
        await this.audit.record(context, {
          action: "revoke_session",
          entityType: "session",
          entityId: id,
          result: "ok",
        });
      },
    );
  }

  setupMfa(context: SessionContext, password: string) {
    return this.db.run(auth, async () => {
      const row = await this.sessions.locked(context.sessionId, context.userId);
      if (row.must_change_password)
        throw new AppError(403, "PASSWORD_CHANGE_REQUIRED");
      if (!(await matchesPassword(row.password_hash, password)))
        throw new AppError(401, "INVALID_CREDENTIALS");
      return this.mfa.setup(row.id, row.login, this.mfaKey);
    });
  }

  async verifyMfa(
    context: SessionContext,
    credential: z.input<typeof verifyBody>,
    confirm: boolean,
  ) {
    const result = await this.db.run(auth, async () => {
      const row = await this.sessions.locked(context.sessionId, context.userId);
      if (row.must_change_password)
        throw new AppError(403, "PASSWORD_CHANGE_REQUIRED");
      const valid =
        "code" in credential
          ? await this.mfa.validate(
              row.id,
              row.login,
              credential.code,
              confirm,
              this.mfaKey,
            )
          : row.has_factor &&
            (await this.mfa.consumeRecoveryCode(
              row.id,
              credential.recoveryCode,
            ));
      if (!valid) {
        const failed = await this.sessions.mfaFailed(row.session_id);
        await this.audit.record(context, {
          action: "verify_mfa",
          entityType: "session",
          entityId: row.session_id,
          result: "denegado",
          reason: "INVALID_CODE",
        });
        return { failed };
      }
      const recoveryCodes = confirm
        ? await this.mfa.generateRecoveryCodes(row.id)
        : undefined;
      const cookies = await this.sessions.rotate(row.session_id, true);
      await this.audit.record(context, {
        action: "verify_mfa",
        entityType: "session",
        entityId: row.session_id,
        result: "ok",
      });
      return { cookies, recoveryCodes };
    });
    if ("failed" in result)
      throw new AppError(
        (result.failed ?? 0) >= 5 ? 429 : 422,
        (result.failed ?? 0) >= 5 ? "TOO_MANY_ATTEMPTS" : "INVALID_CODE",
      );
    return result;
  }

  private async next(
    row: SessionRecord,
    requires?: boolean,
  ): Promise<NextStep> {
    const needsMfa =
      requires ??
      activeMemberships(
        await this.users.memberships(row.id),
        row.active_org_id,
        row.active_recinto_id,
      ).some((member) => member.requires_mfa);
    return sessionNext({
      mustChange: row.must_change_password,
      needsMfa: needsMfa || row.has_factor,
      configured: row.has_factor,
      verifiedAt: row.mfa_verified_at ? asDate(row.mfa_verified_at) : null,
    });
  }

  private async profile(row: SessionRecord) {
    const memberships = await this.users.memberships(row.id);
    const active = activeMemberships(
      memberships,
      row.active_org_id,
      row.active_recinto_id,
    );
    const roles = new Set(active.map((member) => member.role_code));
    const permissions = await this.users.permissions(
      row.id,
      row.active_org_id,
      row.active_recinto_id,
    );
    const homePath = roleHome(roles, !!row.active_org_id);
    return meResult.parse({
      user: { id: row.id, login: row.login, fullName: row.full_name },
      active: row.active_org_id
        ? {
            organizationId: row.active_org_id,
            recintoId: row.active_recinto_id,
          }
        : null,
      memberships: memberships.map((member) => ({
        id: member.id,
        organizationId: member.organization_id,
        organizationName: member.trade_name,
        kind: member.kind,
        recintoId: member.recinto_id,
        roleCode: member.role_code,
        validUntil: member.valid_until
          ? asDate(member.valid_until).toISOString()
          : null,
      })),
      permissions,
      homePath,
      mfaConfigured: row.has_factor,
      next: await this.next(
        row,
        active.some((member) => member.requires_mfa),
      ),
    });
  }
}
