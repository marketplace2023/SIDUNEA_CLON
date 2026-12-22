import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  createOrganization,
  organizationResult,
  updateOrganization,
} from "@repo/contracts/identity/organizations";
import {
  createRecinto,
  recintoResult,
  updateRecinto,
} from "@repo/contracts/identity/recintos";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import { ResourceNotFound } from "../../../platform/http/not-found.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { SessionRepository } from "../infrastructure/session.repository.js";

const projectOrg = sql`id, legal_name as "legalName", trade_name as "tradeName",
  tax_id as "taxId", kind, status, row_version as "rowVersion"`;
const projectFacility = sql`id,code,name,address,kind,active,row_version as "rowVersion"`;

export function activeOrganization(context: SessionContext): string {
  if (!context.orgId)
    throw new AppError(403, "FORBIDDEN", "Selecciona una organización.");
  return context.orgId;
}

export function assertVersion(row: { rowVersion: number }, expected: number) {
  if (row.rowVersion !== expected) throw new AppError(409, "STALE_VERSION");
}

@Injectable()
export class OrganizationService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly sessions: SessionRepository,
  ) {}

  create(ctx: SessionContext, body: z.output<typeof createOrganization>) {
    return this.db.run({ mode: "auth", userId: ctx.userId }, async () => {
      await this.sessions.locked(ctx.sessionId, ctx.userId);
      const tx = this.db.tx();
      const inserted = await tx.execute(sql`
        insert into core.organizations(legal_name,trade_name,tax_id,kind)
        values(${body.legalName},${body.tradeName},${body.taxId},${body.kind}) returning ${projectOrg}
      `);
      const org = organizationResult.parse(inserted.rows[0]);
      const member = await tx.execute(sql`
        insert into core.memberships(user_id,organization_id,role_id)
        select ${ctx.userId},${org.id},id from core.roles where code='org_admin' returning id
      `);
      if (!member.rowCount) throw new Error("ORG_ADMIN_ROLE_MISSING");
      await tx.execute(
        sql`update core.sessions set active_org_id=${org.id},active_recinto_id=null where id=${ctx.sessionId}`,
      );
      const cookies = await this.sessions.rotate(ctx.sessionId);
      await this.audit.record(
        { ...ctx, orgId: org.id, recintoId: undefined },
        {
          action: "organization.create",
          entityType: "organization",
          entityId: org.id,
          result: "ok",
        },
      );
      return { org, cookies };
    });
  }

  current(ctx: SessionContext) {
    const id = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const row = (
        await this.db
          .tx()
          .execute(
            sql`select ${projectOrg} from core.organizations where id=${id}`,
          )
      ).rows[0];
      if (!row) throw new AppError(404, "NOT_FOUND");
      return organizationResult.parse(row);
    });
  }

  update(
    ctx: SessionContext,
    version: number,
    body: z.output<typeof updateOrganization>,
  ) {
    const id = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const result = await tx.execute(
        sql`select ${projectOrg} from core.organizations where id=${id} for update`,
      );
      if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
      const before = organizationResult.parse(result.rows[0]);
      assertVersion(before, version);
      if (
        before.status === "en_revision" &&
        ((body.taxId && body.taxId !== before.taxId) ||
          (body.legalName && body.legalName !== before.legalName))
      ) {
        throw new AppError(
          409,
          "INVALID_STATE",
          "Espera la decisión de la revisión antes de cambiar el RIF o la razón social.",
        );
      }
      const resets =
        before.status === "verificada" &&
        ((body.taxId !== undefined && body.taxId !== before.taxId) ||
          (body.legalName !== undefined &&
            body.legalName !== before.legalName));
      const next = await tx.execute(sql`
        update core.organizations set legal_name=${body.legalName ?? before.legalName},
          trade_name=${body.tradeName ?? before.tradeName}, tax_id=${body.taxId ?? before.taxId},
          status=${resets ? "borrador" : before.status},
          verified_by=case when ${resets} then null else verified_by end,
          verified_at=case when ${resets} then null else verified_at end,
          submitted_rif_version_id=case when ${resets} then null else submitted_rif_version_id end,
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id} and row_version=${version}
        returning ${projectOrg}
      `);
      const current = organizationResult.parse(next.rows[0]);
      await this.audit.record(ctx, {
        action: "organization.update",
        entityType: "organization",
        entityId: id,
        result: "ok",
        changes: body,
      });
      return current;
    });
  }

  listFacilities(ctx: SessionContext) {
    activeOrganization(ctx);
    return this.db.run(ctx, async () =>
      (
        await this.db.tx().execute(sql`
      select ${projectFacility} from core.recintos
      where ${ctx.recintoId ?? null}::uuid is null or id=${ctx.recintoId ?? null}::uuid order by code
    `)
      ).rows.map((row) => recintoResult.parse(row)),
    );
  }

  facility(ctx: SessionContext, id: string) {
    activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      if (ctx.recintoId && ctx.recintoId !== id)
        throw new AppError(404, "NOT_FOUND");
      const result = await this.db
        .tx()
        .execute(
          sql`select ${projectFacility} from core.recintos where id=${id}`,
        );
      if (!result.rows[0]) throw new ResourceNotFound("recinto", id);
      return recintoResult.parse(result.rows[0]);
    });
  }

  createFacility(ctx: SessionContext, body: z.output<typeof createRecinto>) {
    const org = activeOrganization(ctx);
    if (ctx.recintoId)
      throw new AppError(
        403,
        "FORBIDDEN",
        "Cambia al contexto general de la empresa.",
      );
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        insert into core.recintos(organization_id,code,name,address,kind,created_by)
        values(${org},${body.code},${body.name},${body.address},${body.kind},${ctx.userId}) returning ${projectFacility}
      `);
      const created = recintoResult.parse(result.rows[0]);
      await this.audit.record(ctx, {
        action: "recinto.create",
        entityType: "recinto",
        entityId: created.id,
        result: "ok",
      });
      return created;
    });
  }

  updateFacility(
    ctx: SessionContext,
    id: string,
    version: number,
    body: z.output<typeof updateRecinto>,
  ) {
    activeOrganization(ctx);
    if (ctx.recintoId && ctx.recintoId !== id)
      throw new AppError(404, "NOT_FOUND");
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const selected = await tx.execute(
        sql`select ${projectFacility} from core.recintos where id=${id} for update`,
      );
      if (!selected.rows[0]) throw new ResourceNotFound("recinto", id);
      const prior = recintoResult.parse(selected.rows[0]);
      assertVersion(prior, version);
      const result =
        await tx.execute(sql`update core.recintos set code=${body.code ?? prior.code},
        name=${body.name ?? prior.name},address=${body.address ?? prior.address},kind=${body.kind ?? prior.kind},
        active=${body.active ?? prior.active},row_version=row_version+1,updated_at=clock_timestamp()
        where id=${id} and row_version=${version} returning ${projectFacility}`);
      await this.audit.record(ctx, {
        action: "recinto.update",
        entityType: "recinto",
        entityId: id,
        result: "ok",
        changes: body,
      });
      return recintoResult.parse(result.rows[0]);
    });
  }
}
