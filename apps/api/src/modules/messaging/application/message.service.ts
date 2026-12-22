import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import * as schema from "@repo/contracts/ops/messages";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { stamp, type Envelope } from "../../../platform/edi/envelope.js";
import { edifact, readEdifact } from "../../../platform/edi/edifact.js";
import { groups, readX12, x12, type SetCode } from "../../../platform/edi/x12.js"; // prettier-ignore
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

export interface Outgoing {
  receiver: string;
  standard: "edifact" | "x12";
  type: schema.MessageType;
  /** Asunto. Un nuevo envío del mismo asunto sustituye al anterior. */
  thread: string;
  subject: { type: string; id: string | null };
  title: string;
  data: Record<string, unknown>;
  build: (envelope: Envelope) => string;
}
export type Stored = {
  id: string;
  owner: string;
  receiver: string;
  type: schema.MessageType;
  status: string;
  thread: string;
  reference: string;
  data: Record<string, unknown>;
};
type Party = { id: string; tax: string };
const summary = sql`m.id,m.standard,m.type,m.reference,m.function='sustitucion' as replaces,m.title,m.status,m.organization_id=core.current_org() as mine,
coalesce(d.trade_name,'Empresa') as partner,to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "sentAt",
to_char(m.answered_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "answeredAt",m.reason`;
const source = sql`ops.messages m left join core.organization_directory d on d.id=case when m.organization_id=core.current_org() then m.counterparty_org_id else m.organization_id end`;

@Injectable()
export class MessageService extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }
  list(ctx: SessionContext, q: z.output<typeof schema.messageQuery>) {
    return this.db.run(ctx, async () => {
      const mine = q.box === "enviados";
      const rows = await this.rows<{ id: string }>(
        sql`select ${summary} from ${source} where (${mine} and m.organization_id=core.current_org() or not ${mine} and m.counterparty_org_id=core.current_org())
and (${q.type ?? null}::text is null or m.type=${q.type ?? null}) and (${q.cursor ?? null}::uuid is null or m.id<${q.cursor ?? null}::uuid) order by m.id desc limit ${q.limit + 1}`,
      );
      const items = rows.slice(0, q.limit);
      return schema.messagePage.parse({
        items,
        nextCursor: rows.length > q.limit ? items.at(-1)!.id : null,
      });
    });
  }
  get(ctx: SessionContext, id: string) {
    return this.db.run(ctx, async () => {
      const row = await this.found(id);
      return schema.messageDetail.parse({ ...row, receipt: receipt(row) });
    });
  }
  private async found(id: string) {
    const [row] = await this.rows<
      Record<string, unknown> & {
        id: string;
        standard: string;
        body: string;
        status: string;
        reference: string;
        sentAt: string;
      }
    >(sql`select ${summary},m.body,m.data from ${source} where m.id=${id}`);
    if (!row) throw new AppError(404, "NOT_FOUND");
    return row;
  }
  /** El receptor contesta los avisos informativos. CALINF y COPRAR se contestan desde la planificación de la terminal. */
  answer(
    ctx: SessionContext,
    id: string,
    b: z.output<typeof schema.answerInput>,
  ) {
    return this.db.run(ctx, async () => {
      const message = await this.incoming(id);
      if (schema.actionTypes.includes(message.type) && b.accept)
        throw new AppError(
          422,
          "INVALID_STATE",
          "Este mensaje se acepta desde la planificación de la terminal.",
        );
      return this.reply(ctx, message, b.accept, b.reason);
    });
  }
  /** Mensaje recibido por la empresa activa y todavía vivo, bloqueado hasta el final de la transacción. */
  async incoming(id: string, type?: schema.MessageType): Promise<Stored> {
    const [found] = await this.rows<{ owner: string; receiver: string }>(
      sql`select organization_id as owner,counterparty_org_id as receiver from ops.messages where id=${id} and counterparty_org_id=core.current_org() and (${type ?? null}::text is null or type=${type ?? null})`,
    );
    if (!found) throw new AppError(404, "NOT_FOUND");
    const message = await this.asSender(found.owner, () =>
      this.one<Stored>(
        sql`select id,organization_id as owner,counterparty_org_id as receiver,type,status,thread,reference,data from ops.messages where id=${id} for update`,
      ),
    );
    if (message.status !== "entregado")
      throw new AppError(
        409,
        "INVALID_STATE",
        message.status === "sustituido"
          ? "El emisor envió una versión nueva. Actualiza la bandeja."
          : "El mensaje ya fue contestado.",
      );
    return message;
  }
  async reply(
    ctx: SessionContext,
    message: Stored,
    accept: boolean,
    reason?: string,
  ) {
    const status = accept ? "aceptado" : "rechazado";
    await this.asSender(message.owner, async () => {
      await this.one(
        sql`update ops.messages set status=${status},answered_at=now(),answered_by=${ctx.userId},reason=${reason ?? null},updated_at=now() where id=${message.id} returning id`,
      );
      if (!accept) await this.emit(message.owner, message.id, "rejected");
    });
    await this.audit.record(ctx, {
      action: "ops.message." + status,
      entityType: "message",
      entityId: message.id,
      result: "ok",
      reason,
    });
    return { id: message.id };
  }
  /**
   * Entrega un mensaje de la empresa activa dentro de la transacción en curso.
   * Si el mismo asunto ya tiene un mensaje vivo, lo sustituye; si nada cambió, no envía otro.
   */
  async send(message: Outgoing, user: string | null) {
    const sender = await this.one<Party>(
      sql`select id,tax_id as tax from core.organizations where id=core.current_org()`,
    );
    const receiver = await this.asSender(message.receiver, () =>
      this.one<Party>(
        sql`select id,tax_id as tax from core.organizations where id=core.current_org()`,
      ),
    );
    await this.rows(
      sql`select pg_advisory_xact_lock(hashtextextended(${sender.id + message.type + message.thread},49))`,
    );
    const [live] = await this.rows<{ id: string; same: boolean }>(
      sql`select id,data=${JSON.stringify(message.data)}::jsonb as same from ops.messages where organization_id=${sender.id} and counterparty_org_id=${receiver.id} and type=${message.type} and thread=${message.thread} and status in ('entregado','aceptado') for update`,
    );
    if (live?.same) return { id: live.id, sent: false };
    const { id, now } = await this.one<{ id: string; now: string }>(
      sql`select uuidv7() as id,clock_timestamp()::text as now`,
    );
    const envelope: Envelope = {
      reference: id.replaceAll("-", "").toUpperCase(),
      from: sender.tax,
      to: receiver.tax,
      at: stamp(now),
      replaces: !!live,
    };
    const body = message.build(envelope);
    // Lo que sale debe poder leerse con las mismas reglas con las que se recibe.
    if (message.standard === "edifact") readEdifact(body);
    else readX12(body);
    if (live)
      await this.rows(
        sql`update ops.messages set status='sustituido',updated_at=now() where id=${live.id}`,
      );
    await this.rows(
      sql`insert into ops.messages(id,organization_id,counterparty_org_id,standard,type,reference,function,thread,replaces_id,subject_type,subject_id,title,body,data,created_by)
values(${id},${sender.id},${receiver.id},${message.standard},${message.type},${envelope.reference},${live ? "sustitucion" : "original"},${message.thread},${live?.id ?? null},${message.subject.type},${message.subject.id},${message.title},${body},${JSON.stringify(message.data)}::jsonb,${user})`,
    );
    await this.emit(receiver.id, id, "received");
    return { id, sent: true };
  }
  /** Guarda un archivo que la empresa activa sube para otra. Queda aceptado: su contenido ya produjo el documento. */
  async import(
    receiver: string,
    type: "940" | "943",
    file: { reference: string; body: string },
    title: string,
    subject: { type: string; id: string },
    data: Record<string, unknown>,
    user: string,
  ) {
    return this.one(
      sql`insert into ops.messages(organization_id,counterparty_org_id,standard,type,reference,thread,subject_type,subject_id,title,body,data,status,answered_at,answered_by,created_by)
values(core.current_org(),${receiver},'x12',${type},${file.reference},${file.reference},${subject.type},${subject.id},${title},${file.body},${JSON.stringify(data)}::jsonb,'aceptado',now(),${user},${user}) on conflict(organization_id,type,reference) do nothing returning id`,
      "Ya enviaste un archivo con ese número de orden.",
    );
  }
  private asSender<T>(owner: string, work: () => Promise<T>) {
    return this.db.withOrganization(owner, "mensaje_electronico", work);
  }
  private emit(organizationId: string, id: string, name: string) {
    return this.events.emit({
      organizationId,
      name: "ops.message." + name,
      version: 1,
      aggregateType: "message",
      aggregateId: id,
      payload: { id },
    });
  }
}

/** CONTRL o 997: dice si el mensaje llegó y se pudo leer. No equivale a que el receptor esté de acuerdo. */
function receipt(row: {
  standard: string;
  body: string;
  reference: string;
  sentAt: string;
}) {
  const envelope = {
    reference: row.reference
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase()
      .padStart(14, "0"),
    at: stamp(row.sentAt),
    replaces: false,
  };
  if (row.standard === "x12") {
    const original = readX12(row.body);
    return x12(
      {
        ...envelope,
        reference: envelope.reference.replace(/[^A-F0-9]/g, "0"),
        from: original.to,
        to: original.from,
      },
      "997",
      [
        ["AK1", groups[original.set as SetCode], original.group],
        ["AK2", original.set, original.control],
        ["AK5", "A"],
        ["AK9", "A", 1, 1, 1],
      ],
    );
  }
  const [, , from, to, , control] = row.body.split("'")[0]!.split("+");
  return edifact({ ...envelope, from: to!, to: from! }, "CONTRL", "3", [
    ["UCI", control!, from!, to!, 7],
  ]);
}
