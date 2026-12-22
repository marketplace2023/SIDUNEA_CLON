import { Controller, Get, Post, Header, Param, Body } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  explanation,
  reconciliations,
  explained,
} from "@repo/contracts/ops/reconciliation";
import { sessionParams } from "@repo/contracts/identity/auth";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Requires } from "../../../platform/http/access.js";
import { AppError } from "../../../platform/http/app-error.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
function scope(ctx: SessionContext) {
  if (!ctx.orgId) throw new AppError(403, "FORBIDDEN");
  return sql`x.organization_id=core.current_org() and (${ctx.recintoId ?? null}::uuid is null or x.recinto_id=${ctx.recintoId ?? null})`;
}
@Controller("reconciliation-items")
export class ReconciliationController extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
  ) {
    super(db);
  }
  @Get()
  @Requires("ops.reconcile.manage")
  @Header("Cache-Control", "private, no-store")
  list(@CurrentSession() ctx: SessionContext) {
    return this.db.run(
      ctx,
      async () =>
        reconciliations.parse({
          checks: await this.rows(
            sql`select kind,checked_at::text "checkedAt" from ops.reconciliation_checks where organization_id=core.current_org() order by kind`,
          ),
          items: await this
            .rows(sql`select x.id,x.kind,x.entity_id "entityId",x.reference,x.expected,x.found,x.detected_at::text "detectedAt",x.last_seen::text "lastSeen",x.status,x.explanation,coalesce(u.full_name,x.resolved_by::text) author,x.explained_at::text "explainedAt",x.corrected_at::text "correctedAt"
from ops.reconciliation_items x left join core.users u on u.id=x.resolved_by where ${scope(ctx)} and (x.status<>'corregida' or x.corrected_at>=now()-interval '30 days') order by x.detected_at desc,x.id`),
        }),
      true,
    );
  }
  @Post(":id/explain")
  @Requires("ops.reconcile.manage")
  explain(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(sessionParams)) { id }: z.output<typeof sessionParams>,
    @Body(new ZodPipe(explanation)) body: z.output<typeof explanation>,
  ) {
    return this.db.run(ctx, async () => {
      const item = await this.one(
        sql`select id,status from ops.reconciliation_items x where x.id=${id} and ${scope(ctx)} for update`,
      );
      if (item.status !== "abierta")
        throw new AppError(
          409,
          "CONFLICT",
          "La diferencia ya fue atendida. Actualiza la lista.",
        );
      const row = await this.one(
        sql`update ops.reconciliation_items set status='explicada',explanation=${body.explanation},resolved_by=core.current_user_id(),explained_at=clock_timestamp(),updated_at=clock_timestamp(),row_version=row_version+1 where id=${id} returning id,status`,
      );
      await this.audit.record(ctx, {
        action: "ops.reconciliation.explained",
        entityType: "reconciliation_item",
        entityId: id,
        result: "ok",
        reason: body.explanation,
      });
      return explained.parse(row);
    });
  }
}
