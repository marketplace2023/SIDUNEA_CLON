import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  invitationRequest,
  invitationResult,
  memberResult,
} from "@repo/contracts/identity/members";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { randomToken } from "../../../platform/crypto.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { tokenDigest } from "../infrastructure/session.repository.js";
import { activeOrganization, assertVersion } from "./organization.service.js";

type Role = {
  id: string;
  code: string;
  scope: string;
  name: string;
  requiresMfa: boolean;
};
type Invitation = {
  id: string;
  login: string;
  roleCode: string;
  recintoId: string | null;
  expiresAt: Date | string;
  membershipValidUntil: Date | string | null;
};
const serialize = (value: Date | string) =>
  (value instanceof Date ? value : new Date(value)).toISOString();
function inviteResponse(row: Invitation) {
  return invitationResult.parse({
    ...row,
    expiresAt: serialize(row.expiresAt),
    membershipValidUntil: row.membershipValidUntil
      ? serialize(row.membershipValidUntil)
      : null,
  });
}
const inviteFields = sql`i.id,i.login,r.code as "roleCode",i.recinto_id as "recintoId",
  i.expires_at as "expiresAt",i.membership_valid_until as "membershipValidUntil"`;

@Injectable()
export class MembershipService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  list(ctx: SessionContext) {
    const organizationId = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const rows = await this.db.tx().execute<{
        id: string;
        userId: string;
        login: string;
        name: string;
        roleCode: string;
        recintoId: string | null;
        status: string;
        rowVersion: number;
      }>(sql`
        select m.id,m.user_id as "userId",u.login,u.full_name as name,r.code as "roleCode",
          m.recinto_id as "recintoId",m.status,m.row_version as "rowVersion"
        from core.memberships m join core.users u on u.id=m.user_id join core.roles r on r.id=m.role_id
        where m.organization_id=${organizationId} and (${ctx.recintoId ?? null}::uuid is null or m.recinto_id=${ctx.recintoId ?? null}::uuid)
        order by u.login,m.id
      `);
      if (!rows.rows.length) return [];
      const ids = rows.rows.map((row) => row.userId);
      const factors = await this.db.withMode("auth", "trabajo_programado", () =>
        this.db.tx().execute<{ user_id: string }>(sql`
        select user_id from core.mfa_factors where user_id in (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`,`,
        )}) and confirmed_at is not null
      `),
      );
      const authorized = new Set(factors.rows.map((row) => row.user_id));
      return rows.rows.map((row) =>
        memberResult.parse({ ...row, mfa: authorized.has(row.userId) }),
      );
    });
  }

  roles(ctx: SessionContext) {
    activeOrganization(ctx);
    return this.db.run(
      ctx,
      async () =>
        (
          await this.db.tx().execute<Role>(sql`
      select id,code,name,scope,requires_mfa as "requiresMfa"
      from core.roles where ${ctx.orgKind ?? ""}=any(org_kinds) order by name,code
    `)
        ).rows,
    );
  }

  createInvitation(
    ctx: SessionContext,
    body: z.output<typeof invitationRequest>,
  ) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const role = (
        await tx.execute<Role>(sql`
        select id,code,scope,name,requires_mfa as "requiresMfa" from core.roles where code=${body.roleCode}
          and ${ctx.orgKind ?? ""}=any(org_kinds)
      `)
      ).rows[0];
      if (
        !role ||
        role.scope === "plataforma" ||
        (role.scope === "recinto" && !body.recintoId) ||
        (role.scope !== "recinto" && body.recintoId) ||
        (ctx.recintoId && ctx.recintoId !== body.recintoId)
      ) {
        throw new AppError(422, "ROLE_NOT_ALLOWED");
      }
      if (
        body.membershipValidUntil &&
        Date.parse(body.membershipValidUntil) <= Date.now()
      )
        throw new AppError(422, "VALIDITY_REQUIRED");
      if (
        body.recintoId &&
        !(
          await tx.execute(
            sql`select id from core.recintos where id=${body.recintoId} and active`,
          )
        ).rowCount
      )
        throw new AppError(404, "NOT_FOUND");
      const existing = (
        await tx.execute<{ id: string }>(
          sql`select id from core.users where login=${body.login}`,
        )
      ).rows[0];
      if (existing) await this.assertNoConflict(existing.id, org, role.id);
      const code = randomToken();
      const inserted = (
        await tx.execute<{ id: string }>(sql`
        insert into core.invitations(organization_id,login,role_id,recinto_id,code_hash,expires_at,membership_valid_until,created_by)
        values(${org},${body.login},${role.id},${body.recintoId ?? null},${tokenDigest(code)},
          clock_timestamp()+interval '72 hours',${body.membershipValidUntil ?? null},${ctx.userId}) returning id
      `)
      ).rows[0];
      if (!inserted) throw new Error("INVITATION_NOT_CREATED");
      const row = (
        await tx.execute<Invitation>(
          sql`select ${inviteFields} from core.invitations i join core.roles r on r.id=i.role_id where i.id=${inserted.id}`,
        )
      ).rows[0];
      if (!row) throw new Error("INVITATION_NOT_CREATED");
      await this.audit.record(ctx, {
        action: "invitation.create",
        entityType: "invitation",
        entityId: row.id,
        result: "ok",
      });
      return { ...inviteResponse(row), code };
    });
  }

  invitations(ctx: SessionContext) {
    activeOrganization(ctx);
    return this.db.run(ctx, async () =>
      (
        await this.db.tx().execute<Invitation>(sql`
      select ${inviteFields} from core.invitations i join core.roles r on r.id=i.role_id
      where i.accepted_at is null and i.revoked_at is null and i.expires_at>clock_timestamp()
       and (${ctx.recintoId ?? null}::uuid is null or i.recinto_id=${ctx.recintoId ?? null}::uuid) order by i.expires_at,i.id
    `)
      ).rows.map(inviteResponse),
    );
  }

  revokeInvitation(ctx: SessionContext, id: string) {
    activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        update core.invitations set revoked_at=clock_timestamp() where id=${id} and accepted_at is null and revoked_at is null
          and (${ctx.recintoId ?? null}::uuid is null or recinto_id=${ctx.recintoId ?? null}::uuid) returning id
      `);
      if (!result.rowCount) throw new AppError(404, "NOT_FOUND");
      await this.audit.record(ctx, {
        action: "invitation.revoke",
        entityType: "invitation",
        entityId: id,
        result: "ok",
      });
    });
  }

  accept(ctx: SessionContext, code: string) {
    return this.db.run({ mode: "auth", userId: ctx.userId }, async () => {
      const tx = this.db.tx();
      await tx.execute(
        sql`select id from core.users where id=${ctx.userId} for update`,
      );
      const invitation = (
        await tx.execute<{
          id: string;
          organization_id: string;
          role_id: string;
          recinto_id: string | null;
          membership_valid_until: Date | string | null;
        }>(sql`
        select i.id,i.organization_id,i.role_id,i.recinto_id,i.membership_valid_until from core.invitations i
        join core.users u on u.login=i.login where i.code_hash=${tokenDigest(code)} and u.id=${ctx.userId}
          and i.accepted_at is null and i.revoked_at is null and i.expires_at>clock_timestamp()
          and (i.membership_valid_until is null or i.membership_valid_until>clock_timestamp()) for update of i
      `)
      ).rows[0];
      if (!invitation) throw new AppError(422, "INVALID_CODE");
      await this.assertNoConflict(
        ctx.userId,
        invitation.organization_id,
        invitation.role_id,
      );
      await tx.execute(sql`
        insert into core.memberships(user_id,organization_id,role_id,recinto_id,valid_until)
        values(${ctx.userId},${invitation.organization_id},${invitation.role_id},${invitation.recinto_id},${invitation.membership_valid_until})
        on conflict(user_id,organization_id,role_id,recinto_id) do update set status='activa',valid_until=excluded.valid_until,
           revoked_by=null,revoked_reason=null,row_version=core.memberships.row_version+1,updated_at=clock_timestamp()
        where core.memberships.status='revocada'
      `);
      await tx.execute(
        sql`update core.invitations set accepted_at=clock_timestamp(),accepted_by=${ctx.userId} where id=${invitation.id}`,
      );
      await this.audit.record(
        { ...ctx, orgId: invitation.organization_id },
        {
          action: "invitation.accept",
          entityType: "invitation",
          entityId: invitation.id,
          result: "ok",
        },
      );
    });
  }

  revoke(ctx: SessionContext, id: string, version: number, reason: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const admins = await tx.execute<{ id: string }>(sql`
        select m.id from core.memberships m join core.roles r on r.id=m.role_id where r.code='org_admin'
          and m.organization_id=${org} and m.status='activa' and (m.valid_until is null or m.valid_until>clock_timestamp())
          order by m.id for update of m
      `);
      const row = (
        await tx.execute<{ user_id: string; rowVersion: number }>(sql`
        select user_id,row_version as "rowVersion" from core.memberships where id=${id}
          and organization_id=${org} and status='activa'
          and (${ctx.recintoId ?? null}::uuid is null or recinto_id=${ctx.recintoId ?? null}::uuid)
        for update
      `)
      ).rows[0];
      if (!row) throw new AppError(404, "NOT_FOUND");
      assertVersion(row, version);
      if (admins.rows.length === 1 && admins.rows[0]?.id === id)
        throw new AppError(422, "LAST_ADMIN");
      await tx.execute(sql`update core.memberships set status='revocada',revoked_by=${ctx.userId},revoked_reason=${reason},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id} and row_version=${version}`);
      await this.db.withMode("auth", "revocar_sesiones", async () => {
        await this.db.tx()
          .execute(sql`update core.sessions set revoked_at=clock_timestamp(),revoked_reason='membership_revoked'
          where user_id=${row.user_id} and active_org_id=${org} and revoked_at is null`);
      });
      await this.audit.record(ctx, {
        action: "membership.revoke",
        entityType: "membership",
        entityId: id,
        result: "ok",
        reason,
      });
    });
  }

  private async assertNoConflict(userId: string, org: string, roleId: string) {
    const conflicts = await this.db.tx().execute(sql`
      select 1 from core.memberships m join core.role_conflicts c on
        c.role_a=least(m.role_id,${roleId}::uuid) and c.role_b=greatest(m.role_id,${roleId}::uuid)
      where m.user_id=${userId} and m.organization_id=${org} and m.status='activa'
        and (m.valid_until is null or m.valid_until>clock_timestamp()) limit 1
    `);
    if (conflicts.rowCount) throw new AppError(422, "ROLE_CONFLICT");
  }
}
