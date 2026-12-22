import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  type catalogs,
  newRate,
  rateResult,
} from "@repo/contracts/identity/catalogs";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion } from "./organization.service.js";

const visibleRate = sql`id,from_currency as "fromCurrency",to_currency as "toCurrency",rate,
  valid_on::text as "validOn",source,document_id as "documentId",approved_by as "approvedBy",row_version as "rowVersion"`;

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
  ) {}

  list(session: SessionContext, name: z.output<typeof catalogs>) {
    return this.db.run(session, async () => {
      const tx = this.db.tx();
      switch (name) {
        case "uom":
          return (
            await tx.execute(
              sql`select code,name,dimension,factor_to_base as "factorToBase" from core.uom order by code`,
            )
          ).rows;
        case "currencies":
          return (
            await tx.execute(
              sql`select code,name,decimals from core.currencies order by code`,
            )
          ).rows;
        case "holidays":
          return (
            await tx.execute(
              sql`select day::text,name from core.holidays order by day`,
            )
          ).rows;
        case "exchange-rates":
          return (
            await tx.execute(
              sql`select ${visibleRate} from core.exchange_rates where approved_by is not null or ${session.orgKind === "plataforma" && session.permissions.has("identity.catalog.manage")} order by valid_on desc,id`,
            )
          ).rows.map((r) => rateResult.parse(r));
      }
    });
  }

  create(session: SessionContext, body: z.output<typeof newRate>) {
    return this.db.run(session, async () => {
      const tx = this.db.tx();
      const result =
        await tx.execute(sql`insert into core.exchange_rates(from_currency,to_currency,rate,valid_on,source,document_id,created_by)
        values(${body.fromCurrency},${body.toCurrency},${body.rate},${body.validOn},${body.source},${body.documentId ?? null},${session.userId})
        returning ${visibleRate}`);
      const rate = rateResult.parse(result.rows[0]);
      await this.audit.record(session, {
        action: "exchange_rate.create",
        entityType: "exchange_rate",
        entityId: rate.id,
        result: "ok",
      });
      return rate;
    });
  }

  approve(session: SessionContext, id: string, version: number) {
    return this.db.run(session, async () => {
      const tx = this.db.tx();
      const current = (
        await tx.execute<{
          rowVersion: number;
          created_by: string | null;
          approved_by: string | null;
        }>(sql`
        select row_version as "rowVersion",created_by,approved_by from core.exchange_rates where id=${id} for update
      `)
      ).rows[0];
      if (!current) throw new AppError(404, "NOT_FOUND");
      assertVersion(current, version);
      if (!current.created_by || current.approved_by)
        throw new AppError(409, "INVALID_STATE");
      if (current.created_by === session.userId)
        throw new AppError(422, "SAME_PERSON");
      const result =
        await tx.execute(sql`update core.exchange_rates set approved_by=${session.userId},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id} and row_version=${version} returning ${visibleRate}`);
      await this.audit.record(session, {
        action: "exchange_rate.approve",
        entityType: "exchange_rate",
        entityId: id,
        result: "ok",
      });
      return rateResult.parse(result.rows[0]);
    });
  }

  pendingUsers(session: SessionContext) {
    return this.db.run(
      session,
      async () =>
        (
          await this.db.tx().execute(sql`
      select id,login,full_name as "fullName",status,row_version as "rowVersion" from core.users
      where status='pendiente' order by id
    `)
        ).rows,
    );
  }

  changeUserStatus(
    session: SessionContext,
    id: string,
    status: "activo" | "bloqueado",
    reason?: string,
  ) {
    return this.db.run(session, async () => {
      if (id === session.userId) throw new AppError(422, "SAME_PERSON");
      const tx = this.db.tx();
      const first = (
        await tx.execute<{ status: string }>(
          sql`select status from core.users where id=${id} for update`,
        )
      ).rows[0];
      if (!first) throw new AppError(404, "NOT_FOUND");
      if (first.status === status) return;
      if (status === "bloqueado" && !reason)
        throw new AppError(400, "VALIDATION");
      await tx.execute(
        sql`update core.users set status=${status},row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`,
      );
      await this.db.withMode("auth", "revocar_sesiones", async () => {
        await this.db.tx()
          .execute(sql`update core.sessions set revoked_at=clock_timestamp(),revoked_reason='user_status'
          where user_id=${id} and revoked_at is null`);
      });
      await this.audit.record(session, {
        action: status === "activo" ? "user.activate" : "user.block",
        entityType: "user",
        entityId: id,
        result: "ok",
        reason,
      });
    });
  }
}
