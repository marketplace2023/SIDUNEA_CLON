import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  agent,
  threadMessage,
  ticket,
  ticketDetail,
  type ticketDraft,
  type ticketQueue,
  type ticketReply,
  type ticketUpdate,
  type messageQuery,
} from "@repo/contracts/ops/support";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  assertVersion,
  OrganizationReviewService,
  SequenceService,
} from "../../identity/index.js";

type Ticket = z.output<typeof ticket>;
type StoredTicket = Ticket & {
  requesterId: string;
  organizationId: string;
  platformId: string | null;
};
const iso = (column: ReturnType<typeof sql>) =>
  sql`to_char(${column} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const fields = sql`id,code,subject,category,priority,status,assignee_id as "assigneeId",resolution,
  requester_id as "requesterId",organization_id as "organizationId",counterparty_org_id as "platformId",
  ${iso(sql`created_at`)} as "createdAt",${iso(sql`first_response_due`)} as "firstResponseDue",
  ${iso(sql`first_response_at`)} as "firstResponseAt",row_version as "rowVersion"`;
const agentDirectory = sql`
  from core.users u where u.status='activo'
    and exists(select 1 from core.memberships m join core.role_permissions p on p.role_id=m.role_id
      where m.organization_id=core.current_org() and m.user_id=u.id and m.status='activa'
        and m.recinto_id is null and (m.valid_until is null or m.valid_until>clock_timestamp())
        and p.permission_code='ops.ticket.manage')
`;

const transitions: Record<Ticket["status"], readonly Ticket["status"][]> = {
  abierto: ["asignado", "en_atencion", "resuelto", "cerrado"],
  asignado: ["abierto", "en_atencion", "en_espera", "resuelto", "cerrado"],
  en_atencion: ["asignado", "en_espera", "resuelto", "cerrado"],
  en_espera: ["asignado", "en_atencion", "resuelto", "cerrado"],
  resuelto: ["en_atencion", "cerrado"],
  cerrado: [],
};

@Injectable()
export class SupportService {
  constructor(
    private readonly db: Database,
    private readonly organizations: OrganizationReviewService,
    private readonly numbers: SequenceService,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  list(
    ctx: SessionContext,
    query: z.output<typeof ticketQueue>,
    queue = false,
  ) {
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute<StoredTicket>(sql`
        select ${fields} from ops.support_tickets
        where ${queue ? sql`counterparty_org_id=core.current_org()` : sql`requester_id=core.current_user_id()`}
          and (${query.cursor ?? null}::uuid is null or id<${query.cursor ?? null}::uuid)
          and (${query.status ?? null}::text is null or status=${query.status ?? null})
          and (${query.priority ?? null}::text is null or priority=${query.priority ?? null})
        order by id desc limit ${query.limit + 1}
      `);
      const items = result.rows
        .slice(0, query.limit)
        .map((row) => ticket.parse(row));
      return {
        items,
        nextCursor: result.rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  detail(
    ctx: SessionContext,
    id: string,
    query: z.output<typeof messageQuery>,
  ) {
    const scope = this.agentContext(ctx);
    return this.db.run(scope, async () =>
      this.thread(await this.find(id), query),
    );
  }

  agents(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const result = await this.db
        .tx()
        .execute(
          sql`select u.id,u.full_name as name ${agentDirectory} order by u.full_name,u.id limit 200`,
        );
      return result.rows.map((row) => agent.parse(row));
    });
  }

  create(ctx: SessionContext, body: z.output<typeof ticketDraft>) {
    return this.db.run(ctx, async () => {
      const platformId = await this.organizations.platformId();
      const org = ctx.orgId ?? platformId;
      const code = await this.db.withOrganization(
        platformId,
        "numerar_ticket",
        () => this.numbers.nextCode(platformId, "SOP"),
      );
      const result = await this.db.tx().execute<StoredTicket>(sql`
        with clock as (select clock_timestamp() as opened_at)
        insert into ops.support_tickets(organization_id,counterparty_org_id,code,subject,category,priority,
          requester_id,first_response_due,created_at,updated_at,created_by)
        select ${org},${platformId},${code},${body.subject},${body.category},p.priority,
          ${ctx.userId},ops.support_response_due(c.opened_at,p.first_response_minutes),c.opened_at,c.opened_at,${ctx.userId}
        from ops.sla_policies p cross join clock c where p.priority=${body.priority} returning ${fields}
      `);
      const saved = result.rows[0];
      if (!saved) throw new Error("SUPPORT_SLA_MISSING");
      await this.message(saved, ctx.userId, body.body, false);
      await this.record(ctx, saved, "ops.support.opened");
      await this.emit(saved, "ops.support.opened", platformId);
      return this.thread(saved, { limit: 50 });
    });
  }

  reply(ctx: SessionContext, id: string, body: z.output<typeof ticketReply>) {
    const scope = this.agentContext(ctx);
    return this.db.run(scope, async () => {
      const current = await this.find(id, true);
      const staff =
        scope.mode === "platform" && current.requesterId !== ctx.userId;
      if (body.internal && !staff) throw new AppError(403, "FORBIDDEN");
      if (current.status === "cerrado" || current.status === "resuelto")
        throw new AppError(
          409,
          "INVALID_STATE",
          "El ticket está resuelto o cerrado.",
        );
      await this.message(current, ctx.userId, body.body, body.internal);
      const status = body.internal
        ? current.status
        : (staff && ["abierto", "asignado"].includes(current.status)) ||
            (!staff && current.status === "en_espera")
          ? "en_atencion"
          : current.status;
      const saved = await this.db.tx().execute<StoredTicket>(sql`
        update ops.support_tickets set status=${status},row_version=row_version+1,updated_at=clock_timestamp(),
          first_response_at=case when ${staff && !body.internal} then coalesce(first_response_at,clock_timestamp()) else first_response_at end
        where id=${id} returning ${fields}
      `);
      await this.record(
        ctx,
        current,
        body.internal ? "ops.support.note" : "ops.support.message",
      );
      if (staff && !body.internal)
        await this.notifyRequester(current, "ops.support.replied");
      if (!staff && current.platformId)
        await this.emit(
          current,
          "ops.support.requester_replied",
          current.platformId,
        );
      return this.thread(saved.rows[0]!, { limit: 50 });
    });
  }

  update(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof ticketUpdate>,
  ) {
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const current = await this.find(id, true);
      if (current.platformId !== ctx.orgId)
        throw new AppError(404, "NOT_FOUND");
      assertVersion(current, expected);
      if (current.status === "cerrado")
        throw new AppError(409, "INVALID_STATE", "El ticket está cerrado.");
      if (body.assigneeId) {
        const valid = await tx.execute(
          sql`select u.id ${agentDirectory} and u.id=${body.assigneeId}`,
        );
        if (!valid.rowCount)
          throw new AppError(
            422,
            "VALIDATION",
            "Selecciona un agente activo de soporte.",
          );
      }
      const assigneeId =
        body.assigneeId === undefined ? current.assigneeId : body.assigneeId;
      const status =
        body.status ??
        (assigneeId && current.status === "abierto"
          ? "asignado"
          : !assigneeId && current.status === "asignado"
            ? "abierto"
            : current.status);
      if (
        status !== current.status &&
        !transitions[current.status].includes(status)
      )
        throw new AppError(
          409,
          "INVALID_STATE",
          "El cambio de estado no está disponible.",
        );
      if (status === "asignado" && !assigneeId)
        throw new AppError(
          422,
          "VALIDATION",
          "Selecciona un agente para asignar el ticket.",
        );
      const terminal = status === "resuelto" || status === "cerrado";
      const resolution = terminal
        ? (body.resolution ?? current.resolution)
        : null;
      if (terminal && !resolution)
        throw new AppError(
          422,
          "VALIDATION",
          "Escribe la resolución del ticket.",
        );
      if (body.resolution && !terminal)
        throw new AppError(
          422,
          "VALIDATION",
          "Registra la resolución al resolver o cerrar el ticket.",
        );
      const publicResolution =
        resolution !== null &&
        (resolution !== current.resolution || current.firstResponseAt === null);
      const saved = await tx.execute<StoredTicket>(sql`
        update ops.support_tickets set assignee_id=${assigneeId},status=${status},
          priority=${body.priority ?? current.priority},resolution=${resolution},
          first_response_due=case when first_response_at is null and priority<>${body.priority ?? current.priority}
            then ops.support_response_due(created_at,(select first_response_minutes from ops.sla_policies
              where priority=${body.priority ?? current.priority})) else first_response_due end,
          first_response_at=case when ${publicResolution && ctx.userId !== current.requesterId}
            then coalesce(first_response_at,clock_timestamp()) else first_response_at end,
          row_version=row_version+1,updated_at=clock_timestamp()
        where id=${id}
        returning ${fields}
      `);
      if (publicResolution)
        await this.message(current, ctx.userId, resolution!, false);
      await this.record(ctx, current, "ops.support.updated");
      if (status !== current.status || publicResolution)
        await this.notifyRequester(current, "ops.support.updated");
      return this.thread(saved.rows[0]!, { limit: 50 });
    });
  }

  private agentContext(ctx: SessionContext): SessionContext {
    return ctx.orgKind === "plataforma" &&
      ctx.permissions.has("ops.ticket.manage")
      ? { ...ctx, mode: "platform" }
      : ctx;
  }

  private async find(id: string, lock = false) {
    const result = await this.db.tx().execute<StoredTicket>(sql`
      select ${fields} from ops.support_tickets where id=${id} ${lock ? sql`for update` : sql``}
    `);
    const found = result.rows[0];
    if (!found) throw new AppError(404, "NOT_FOUND");
    return found;
  }

  private async thread(
    item: StoredTicket,
    query: z.output<typeof messageQuery>,
  ) {
    const result = await this.db.tx().execute<{ id: string }>(sql`
      select id,body,is_internal as internal,${iso(sql`created_at`)} as "createdAt",
        case when author_id=${item.requesterId} then 'solicitante' else 'soporte' end as author
      from ops.ticket_messages where ticket_id=${item.id}
        and (${query.cursor ?? null}::uuid is null or id<${query.cursor ?? null}::uuid)
      order by id desc limit ${query.limit + 1}
    `);
    const messages = result.rows
      .slice(0, query.limit)
      .reverse()
      .map((row) => threadMessage.parse(row));
    return ticketDetail.parse({
      ...item,
      messages,
      previousCursor: result.rows.length > query.limit ? messages[0]!.id : null,
    });
  }

  private async message(
    item: StoredTicket,
    authorId: string,
    body: string,
    internal: boolean,
  ) {
    await this.db.tx().execute(sql`
      insert into ops.ticket_messages(ticket_id,author_id,organization_id,counterparty_org_id,body,is_internal,created_by)
      values(${item.id},${authorId},${item.organizationId},${item.platformId},${body},${internal},${authorId})
    `);
  }

  private record(ctx: SessionContext, item: StoredTicket, action: string) {
    return this.audit.record(
      { ...ctx, orgId: item.organizationId },
      { action, entityType: "support_ticket", entityId: item.id, result: "ok" },
    );
  }

  private emit(
    item: StoredTicket,
    name: string,
    org: string,
    payload: Record<string, unknown> = {},
  ) {
    return this.outbox.emit({
      name,
      version: 1,
      organizationId: org,
      aggregateType: "support_ticket",
      aggregateId: item.id,
      payload,
    });
  }

  private notifyRequester(item: StoredTicket, name: string) {
    return this.emit(item, name, item.organizationId, {
      requesterId: item.requesterId,
      personal: item.organizationId === item.platformId,
    });
  }
}
