import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import type {
  auditQuery,
  incidentBody,
  incidentPatch,
  incidentQuery,
  queueQuery,
} from "@repo/contracts/ops/operations";
import { uuidSchema } from "@repo/contracts/common/ids";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import { ResourceNotFound } from "../../../platform/http/not-found.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  activeOrganization,
  assertVersion,
  SequenceService,
} from "../../identity/index.js";

const incidentFields = sql`id,code,kind,severity,summary,status,corrective_action as "correctiveAction",owner_id as "ownerId",row_version as "rowVersion"`;
const fromCursor = (cursor?: string) => {
  if (!cursor) return null;
  const id = uuidSchema.safeParse(
    Buffer.from(cursor, "base64url").toString("ascii"),
  );
  if (!id.success) throw new AppError(400, "VALIDATION");
  return id.data;
};
function page<T extends { id: string }>(rows: T[], limit: number) {
  return {
    items: rows.slice(0, limit),
    nextCursor:
      rows.length > limit
        ? Buffer.from(rows[limit - 1]!.id).toString("base64url")
        : null,
  };
}
type Queue = "events" | "jobs";

@Injectable()
export class OperationsService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditWriter,
    private readonly sequence: SequenceService,
    private readonly outbox: Outbox,
  ) {}

  auditEvents(ctx: SessionContext, query: z.output<typeof auditQuery>) {
    activeOrganization(ctx);
    const after = fromCursor(query.cursor);
    const limit = query.format === "csv" ? 10_000 : query.limit + 1;
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      if (query.format === "csv")
        await this.audit.record(ctx, {
          action: "audit.export",
          entityType: "audit_event",
          result: "ok",
        });
      const { rows } = await tx.execute<{
        id: string;
        occurredAt: string;
        userId: string | null;
        action: string;
        entityType: string;
        entityId: string | null;
        result: string;
        traceId: string;
      }>(sql`
        select a.id,to_char(a.occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "occurredAt",a.user_id as "userId",a.action,a.entity_type as "entityType",
          a.entity_id as "entityId",a.result,a.trace_id as "traceId",a.reason,a.changes
        from ops.audit_events a
        where (${query.entityType ?? null}::text is null or a.entity_type=${query.entityType ?? null})
          and (${query.entityId ?? null}::uuid is null or a.entity_id=${query.entityId ?? null})
          and (${query.userId ?? null}::uuid is null or a.user_id=${query.userId ?? null})
          and (${query.action ?? null}::text is null or a.action=${query.action ?? null})
          and (${query.from ?? null}::timestamptz is null or a.occurred_at>=${query.from ?? null}::timestamptz)
          and (${query.to ?? null}::timestamptz is null or a.occurred_at<=${query.to ?? null}::timestamptz)
          and (${after}::uuid is null or (a.occurred_at,a.id) <
            (select t.occurred_at,t.id from ops.audit_events t where t.id=${after}::uuid))
        order by a.occurred_at desc,a.id desc limit ${limit}
      `);
      return query.format === "csv" ? this.csv(rows) : page(rows, query.limit);
    });
  }

  notifications(
    ctx: SessionContext,
    cursor: string | undefined,
    limit: number,
  ) {
    const after = fromCursor(cursor);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        select id,title,body,severity,entity_type as "entityType",entity_id as "entityId",
          to_char(read_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "readAt",
          to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt"
        from ops.notifications where user_id=${ctx.userId}
          and (organization_id is null or organization_id=${ctx.orgId ?? null})
          and (${after}::uuid is null or id<${after}::uuid) order by id desc limit ${limit + 1}
      `);
      return page(rows, limit);
    });
  }

  async markRead(ctx: SessionContext, id: string) {
    await this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        update ops.notifications set read_at=coalesce(read_at,clock_timestamp())
        where id=${id} and user_id=${ctx.userId} and (organization_id is null or organization_id=${ctx.orgId ?? null}) returning id
      `);
      if (!result.rowCount) throw new AppError(404, "NOT_FOUND");
    });
  }

  incidents(ctx: SessionContext, query: z.output<typeof incidentQuery>) {
    activeOrganization(ctx);
    const after = fromCursor(query.cursor);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        select ${incidentFields} from ops.incident_reports
        where (${after}::uuid is null or id<${after}::uuid) and (${query.status ?? null}::text is null or status=${query.status ?? null})
        order by id desc limit ${query.limit + 1}
      `);
      return page(rows, query.limit);
    });
  }

  createIncident(ctx: SessionContext, input: z.output<typeof incidentBody>) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const code = await this.sequence.nextCode(org, "INC");
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        insert into ops.incident_reports(organization_id,code,kind,severity,summary,created_by)
        values(${org},${code},${input.kind},${input.severity},${input.summary},${ctx.userId}) returning ${incidentFields}
      `);
      const incident = rows[0];
      if (!incident) throw new Error("INCIDENT_NOT_CREATED");
      await this.audit.record(ctx, {
        action: "incident.create",
        entityType: "incident",
        entityId: incident.id,
        result: "ok",
      });
      if (input.severity === "critica")
        await this.outbox.emit({
          name: "ops.incident.critical",
          version: 1,
          organizationId: org,
          aggregateType: "incident",
          aggregateId: incident.id,
          payload: { incidentId: incident.id },
        });
      return incident;
    });
  }

  updateIncident(
    ctx: SessionContext,
    id: string,
    expected: number,
    input: z.output<typeof incidentPatch>,
  ) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const current = (
        await tx.execute<{ rowVersion: number; owner_id: string | null }>(sql`
        select row_version as "rowVersion",owner_id from ops.incident_reports where id=${id} and organization_id=${org} for update
      `)
      ).rows[0];
      if (!current) throw new ResourceNotFound("incident", id);
      assertVersion(current, expected);
      if (
        input.ownerId &&
        !(
          await tx.execute(sql`select id from core.memberships where user_id=${input.ownerId}
        and organization_id=${org} and status='activa' and (valid_until is null or valid_until>clock_timestamp())`)
        ).rowCount
      )
        throw new AppError(404, "NOT_FOUND");
      const result =
        await tx.execute(sql`update ops.incident_reports set status=${input.status},
        corrective_action=coalesce(${input.correctiveAction ?? null},corrective_action),
        owner_id=${input.ownerId === undefined ? current.owner_id : input.ownerId},
        row_version=row_version+1,updated_at=clock_timestamp() where id=${id} returning ${incidentFields}`);
      await this.audit.record(ctx, {
        action: "incident.update",
        entityType: "incident",
        entityId: id,
        result: "ok",
      });
      return result.rows[0];
    });
  }

  queue(ctx: SessionContext, kind: Queue, query: z.output<typeof queueQuery>) {
    const table =
      kind === "events" ? sql`ops.outbox_events` : sql`ops.internal_jobs`;
    const name = kind === "events" ? sql`name` : sql`kind as name`;
    const after = fromCursor(query.cursor);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        select id,${name},status,attempts,last_error as "lastError",
          to_char(created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt"
        from ${table} where status=${query.status} and (${after}::uuid is null or id<${after}::uuid)
        order by id desc limit ${query.limit + 1}
      `);
      return page(rows, query.limit);
    });
  }

  async retry(ctx: SessionContext, kind: Queue, id: string) {
    const table =
      kind === "events" ? sql`ops.outbox_events` : sql`ops.internal_jobs`;
    const schedule =
      kind === "events"
        ? sql`next_attempt_at=clock_timestamp()`
        : sql`run_at=clock_timestamp(),locked_until=null`;
    await this.db.run(ctx, async () => {
      const changed = await this.db.tx()
        .execute(sql`update ${table} set status='pendiente',attempts=0,last_error=null,${schedule}
        where id=${id} and status='fallido' returning id`);
      if (!changed.rowCount) throw new AppError(404, "NOT_FOUND");
      await this.audit.record(ctx, {
        action: kind + ".retry",
        entityType: kind,
        entityId: id,
        result: "ok",
      });
    });
  }

  seals(ctx: SessionContext) {
    return this.db.run(
      ctx,
      async () =>
        (
          await this.db.tx().execute(sql`
      select s.seq::text,to_char(s.from_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "fromAt",
        to_char(s.to_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "toAt",s.row_count::text as "rowCount",s.digest,
        not exists(select 1 from ops.broken_audit_seals() as bad(seq) where bad.seq=s.seq) as intact
      from ops.audit_seals s order by s.seq desc limit 200
    `)
        ).rows,
    );
  }

  private csv(rows: Record<string, unknown>[]) {
    const attributes = [
      "occurredAt",
      "userId",
      "action",
      "entityType",
      "entityId",
      "result",
      "traceId",
      "reason",
    ];
    function cell(value: unknown) {
      let text = String(value ?? "");
      if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))
        text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    }
    return [
      attributes.join(","),
      ...rows.map((row) => attributes.map((key) => cell(row[key])).join(",")),
    ].join("\r\n");
  }
}
