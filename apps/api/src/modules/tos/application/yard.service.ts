import { assertCompetency } from "../../lms/index.js";
import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { yard, type Command } from "@repo/contracts/tos/yard";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { scope } from "./plan.service.js";
import { coarri, MessageService, type ListedUnit, type MovedUnit, type Operation } from "../../messaging/index.js"; // prettier-ignore
const occupied = sql`select coalesce(sum(k.teu),0) from tos.container_visits v join tos.containers k on k.id=v.container_id where v.terminal_id=t.id and v.status='en_patio'`;
function reject(detail: string): never {
  throw new AppError(422, "INVALID_STATE", detail);
}
@Injectable()
export class YardService extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
    private readonly messages: MessageService,
  ) {
    super(db);
  }
  read(ctx: SessionContext, admin: boolean) {
    const filter = scope(ctx, admin);
    return this.db.run(ctx, async () => {
      const sites = sql`select t.id from tos.terminals t join core.recintos r on t.recinto_id=r.id where ${filter}`;
      const totals = await this.one<{ capacity: number; occupied: number }>(
        sql`select coalesce(sum(t.teu_capacity),0)::int capacity,coalesce(sum((${occupied})),0)::float8 occupied from tos.terminals t where t.id in (${sites})`,
      );
      return yard.parse({
        ...totals,
        lists: admin
          ? []
          : await this.rows(
              sql`select m.id,m.title||case when m.function='sustitucion' then ' · cambio' else '' end as title,d.trade_name as detail,m.status,c.id parent from ops.messages m join core.organization_directory d on d.id=m.organization_id
left join ops.messages a on a.type='CALINF' and a.organization_id=m.organization_id and a.thread=m.data->>'call' left join tos.vessel_calls c on c.announcement_id=a.id
where m.counterparty_org_id=core.current_org() and m.type='COPRAR' and m.status='entregado' and (a.id is null or a.status<>'sustituido') order by m.id`,
            ),
        calls: await this.rows(
          sql`select c.id,t.name||' · '||c.code||' · '||v.name title,c.status from tos.vessel_calls c join tos.vessels v on v.id=c.vessel_id join tos.terminals t on t.id=c.terminal_id where t.id in (${sites}) order by c.eta`,
        ),
        plans: await this.rows(
          sql`select p.id,p.vessel_call_id parent,'Estiba v'||p.version_no title,p.positions,case when p.approved_by is not null then 'aprobada' when exists(select from tos.stowage_plans x where x.vessel_call_id=c.id and x.version_no>p.version_no) then 'sustituida' else 'propuesta' end status from tos.stowage_plans p join tos.vessel_calls c on c.id=p.vessel_call_id where c.terminal_id in (${sites}) order by p.version_no desc`,
        ),
        blocks: admin
          ? []
          : await this.rows(
              sql`select id,code title,allowed_cargo_classes[1] detail from tos.yard_blocks where terminal_id in (${sites}) order by code`,
            ),
        slots: admin
          ? []
          : await this.rows(
              sql`select s.id,b.code||' / '||s.bay||'-'||s.row_no||'-'||s.tier title,s.block_id parent,s.bay,s.row_no "row",s.tier,s.max_teu::float8 teu,p.visit_id visit,k.number detail,case when p.id is not null then 'ocupada' when s.blocked_reason is not null then 'bloqueada' else 'libre' end status from tos.yard_slots s join tos.yard_blocks b on b.id=s.block_id left join tos.yard_placements p on p.slot_id=s.id and p.period @> now() left join tos.container_visits v on v.id=p.visit_id left join tos.containers k on k.id=v.container_id where b.terminal_id in (${sites}) order by s.bay,s.row_no,s.tier desc`,
            ),
        visits: admin
          ? []
          : await this.rows(
              sql`select v.id,k.number title,v.status,k.teu::float8 teu,v.inbound_call_id parent,v.cargo_class||' · BL '||v.bl_number||' · Precinto '||v.seal_number detail from tos.container_visits v join tos.containers k on k.id=v.container_id where v.terminal_id in (${sites}) and v.left_at is null and v.status<>'anunciado' order by k.number`,
            ),
        jobs: admin
          ? []
          : await this.rows(
              sql`select j.id,c.code||' · '||e.code||' · '||j.kind title,j.status,c.id parent from tos.equipment_jobs j join tos.equipment e on e.id=j.equipment_id join tos.vessel_calls c on c.id=j.vessel_call_id where e.terminal_id in (${sites}) and j.operator_id=${ctx.userId} and j.status in ('programado','en_curso') and c.status in ('atracada','operando') and (j.period @> now() or j.status='en_curso')`,
            ),
        moves: admin
          ? []
          : await this.rows(
              sql`select o.id,k.number||' · '||o.kind title,o.remarks detail,to_char(o.performed_at at time zone 'America/Caracas','DD/MM/YYYY HH24:MI') status from tos.cargo_operations o join tos.container_visits v on v.id=o.visit_id join tos.containers k on k.id=v.container_id where v.terminal_id in (${sites}) order by o.performed_at desc limit 100`,
            ),
      });
    });
  }
  async run(ctx: SessionContext, cmd: Command) {
    const filter = scope(ctx, cmd.kind === "approve");
    try {
      return await this.db.run(ctx, async () => {
        // Lock the terminal before checking stack support and aggregate capacity.
        const t = await this.one(
          sql`select t.id from tos.terminals t join core.recintos r on r.id=t.recinto_id where ${filter} and (${cmd.kind !== "approve"} or exists(select from tos.stowage_plans p join tos.vessel_calls c on c.id=p.vessel_call_id where p.id=${cmd.id || null} and c.terminal_id=t.id)) for update of t`,
          "Selecciona una terminal habilitada.",
        );
        if (cmd.kind === "place")
          await assertCompetency(this, ctx.userId, "tos.yard.operate");
        if (
          cmd.kind === "load" ||
          cmd.kind === "discharge" ||
          cmd.kind === "finish"
        ) {
          await assertCompetency(this, ctx.userId, "tos.job.manage");
          await assertCompetency(this, ctx.userId, "tos.cargo.operate");
        }
        const result = await this.execute(ctx, t.id, cmd);
        await this.audit.record(ctx, {
          action: "tos." + cmd.kind,
          entityType: "tos_yard",
          entityId: result.id,
          result: "ok",
        });
        return result;
      });
    } catch (e) {
      const code = (e as { cause?: { code?: string } })?.cause?.code;
      if (code === "23505" || code === "23P01")
        throw new AppError(
          409,
          "CONFLICT",
          "Bloque, visita o posición en uso.",
        );
      throw e;
    }
  }
  private async execute(ctx: SessionContext, t: string, cmd: Command) {
    const { kind, body: b, id } = cmd;
    const user = ctx.userId;
    switch (kind) {
      case "block": {
        const block = await this.one(
          sql`insert into tos.yard_blocks(organization_id,terminal_id,code,allowed_cargo_classes,created_by) values(core.current_org(),${t},${b.code},array[${b.cargoClass}::text],${user}) returning id,'creado' status`,
        );
        await this.rows(
          sql`insert into tos.yard_slots(organization_id,block_id,bay,row_no,tier,max_teu,created_by) select core.current_org(),${block.id},x,y,z,${b.maxTeu},${user} from generate_series(1,${b.bays}::int)x,generate_series(1,${b.rows}::int)y,generate_series(1,${b.tiers}::int)z`,
        );
        return block;
      }
      case "list":
        return this.list(ctx, t, id);
      case "approve":
        return this.one(
          sql`update tos.stowage_plans p set approved_by=${user},approved_at=now() from tos.vessel_calls c where p.id=${id} and c.id=p.vessel_call_id and c.terminal_id=${t} and c.status='planificada' and p.created_by<>${user} and p.approved_by is null and not exists(select from tos.stowage_plans q where q.vessel_call_id=c.id and q.version_no>p.version_no) returning p.id,'aprobada' status`,
          "Otra persona debe aprobar la última versión antes del atraque.",
        );
      case "dock": {
        const [waiting] = await this.rows(
          sql`select m.id,m.status from tos.vessel_calls c join ops.messages a on a.id=c.announcement_id join ops.messages m on m.organization_id=c.carrier_org_id and m.counterparty_org_id=core.current_org() and m.status='entregado'
and (m.type='CALINF' and m.thread=a.thread or m.type='COPRAR' and m.data->>'call'=a.thread) where c.id=${id} limit 1`,
        );
        if (waiting)
          reject("Responde primero los mensajes pendientes de la naviera.");
        const call = await this.one(
          sql`update tos.vessel_calls c set status='atracada',ata=clock_timestamp() where c.id=${id} and c.terminal_id=${t} and c.status='planificada' and exists(select from tos.berth_plans p where p.vessel_call_id=c.id and p.status='aprobado' and p.period @> clock_timestamp()) returning id,status`,
          "El atraque requiere una ventana aprobada vigente.",
        );
        const plan = await this.one(
          sql`select id from tos.stowage_plans p where vessel_call_id=${id} and approved_by is not null and version_no=(select max(version_no) from tos.stowage_plans where vessel_call_id=${id})`,
          "Aprueba primero la última versión de estiba.",
        );
        const inbound = sql`select x.* from tos.stowage_plans p,jsonb_to_recordset(p.positions) x(number text,"isoType" text,"cargoClass" text,operation text,seal text,bl text) where p.id=${plan.id} and x.operation='descarga'`;
        await this.rows(
          sql`insert into tos.containers(organization_id,number,iso_type,teu,created_by) select core.current_org(),number,"isoType",case left("isoType",1) when '2' then 1 when '4' then 2 else 2.25 end,${user} from (${inbound}) x on conflict(organization_id,number) do nothing`,
        );
        const mismatch = await this.rows(
          sql`select k.id from (${inbound}) x join tos.containers k on k.number=x.number where k.iso_type<>x."isoType"`,
        );
        if (mismatch.length)
          reject("El tipo ISO difiere del contenedor registrado.");
        const visits = await this.rows<{
          id: string;
          status: string;
          organization_id: string;
        }>(
          sql`insert into tos.container_visits(organization_id,terminal_id,container_id,inbound_call_id,cargo_class,seal_number,bl_number,status,created_by) select core.current_org(),${t},k.id,${id},x."cargoClass",x.seal,x.bl,'a_bordo',${user} from (${inbound}) x join tos.containers k on k.number=x.number returning id,status,organization_id`,
        );
        for (const visit of visits)
          await this.event(visit.organization_id, visit.id, visit.status);
        return call;
      }
      case "finish": {
        const job = await this.one<{
          id: string;
          status: string;
          call: string;
        }>(
          sql`update tos.equipment_jobs j set status='terminado' from tos.equipment e where e.id=j.equipment_id and e.terminal_id=${t} and j.id=${id} and j.operator_id=${user} and j.status='en_curso' returning j.id,j.status,j.vessel_call_id as call`,
        );
        await this.report(ctx, job.call);
        return { id: job.id, status: job.status };
      }
      default:
        return this.move(t, user, cmd);
    }
  }
  /** Convierte las listas COPRAR aceptadas de la escala en una nueva versión de la estiba. */
  private async list(ctx: SessionContext, t: string, id: string) {
    const message = await this.messages.incoming(id, "COPRAR");
    const thread = String(message.data.call);
    const call = await this.one(
      sql`select c.id,c.status from tos.vessel_calls c join ops.messages a on a.id=c.announcement_id where c.terminal_id=${t} and c.carrier_org_id=${message.owner} and a.thread=${thread} and c.status='planificada' for update of c`,
      "Acepta primero el aviso de escala y aprueba su muelle. Después del atraque la lista ya no cambia.",
    );
    await this.messages.reply(ctx, message, true);
    const lists = await this.rows<{
      operation: Operation;
      containers: ListedUnit[];
    }>(
      sql`select data->>'operation' as operation,data->'containers' as containers from ops.messages where organization_id=${message.owner} and counterparty_org_id=core.current_org() and type='COPRAR' and status='aceptado' and data->>'call'=${thread} order by data->>'operation' desc`,
    );
    const positions = lists.flatMap(({ operation, containers }) =>
      containers.map((item, index) => ({
        number: item.number,
        // La posición a bordo la fija el plan de bahías del buque; aquí solo se numera la lista.
        slot:
          (operation === "carga" ? "C-" : "D-") +
          String(index + 1).padStart(4, "0"),
        operation,
        isoType: item.isoType,
        cargoClass: item.cargoClass,
        seal: item.seal,
        bl: item.bl,
      })),
    );
    if (positions.some((item) => item.isoType[2] === "R"))
      reject("Los refrigerados están fuera del piloto. Rechaza la lista e indica el motivo."); // prettier-ignore
    return this.one(
      sql`insert into tos.stowage_plans(organization_id,vessel_call_id,version_no,positions,created_by) select core.current_org(),${call.id},1+coalesce(max(version_no),0),${JSON.stringify(positions)}::jsonb,${ctx.userId} from tos.stowage_plans where vessel_call_id=${call.id} returning id,'propuesta' status`,
    );
  }
  /** Informa a la naviera todo lo descargado y cargado en la escala. Cada turno que termina sustituye el reporte anterior. */
  private async report(ctx: SessionContext, id: string) {
    const [call] = await this.rows<{
      receiver: string;
      imo: string;
      name: string;
      voyage: string;
    }>(
      sql`select c.carrier_org_id as receiver,v.imo_number as imo,v.name,c.voyage from tos.vessel_calls c join tos.vessels v on v.id=c.vessel_id where c.id=${id} and c.carrier_org_id is not null`,
    );
    if (!call) return;
    for (const operation of ["descarga", "carga"] as const) {
      // En la carga la referencia es la reserva de la lista, no el conocimiento con el que llegó.
      const loading = operation === "carga";
      const units = await this.rows<MovedUnit & Record<string, unknown>>(
        sql`select k.number,k.iso_type as "isoType",v.seal_number as seal,${loading ? sql`coalesce((select x->>'bl' from (select positions from tos.stowage_plans where vessel_call_id=${id} and approved_by is not null order by version_no desc limit 1) p,jsonb_array_elements(p.positions) x where x->>'operation'='carga' and x->>'number'=k.number),v.bl_number)` : sql`v.bl_number`} as bl,to_char(o.performed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as at
from tos.cargo_operations o join tos.container_visits v on v.id=o.visit_id join tos.containers k on k.id=v.container_id
where o.kind=${operation} and ${loading ? sql`v.outbound_call_id` : sql`v.inbound_call_id`}=${id} order by o.performed_at,k.number`,
      );
      if (!units.length) continue;
      const pending = await this.rows<{ number: string }>(
        operation === "descarga"
          ? sql`select k.number from tos.container_visits v join tos.containers k on k.id=v.container_id where v.inbound_call_id=${id} and v.status='a_bordo' and v.entered_at is null order by k.number`
          : sql`select x.number from (select positions from tos.stowage_plans where vessel_call_id=${id} and approved_by is not null order by version_no desc limit 1) p,jsonb_to_recordset(p.positions) x(number text,operation text)
where x.operation='carga' and not exists(select from tos.container_visits v join tos.containers k on k.id=v.container_id where k.number=x.number and v.outbound_call_id=${id}) order by x.number`,
      );
      const sent = await this.messages.send(
        {
          receiver: call.receiver,
          standard: "edifact",
          type: "COARRI",
          thread: `${id}:${operation}`,
          subject: { type: "vessel_call", id },
          title: `${loading ? "Cargados" : "Descargados"} ${units.length} de ${units.length + pending.length} · ${call.name} · viaje ${call.voyage}`,
          data: {
            operation,
            voyage: call.voyage,
            containers: units,
            pending: pending.map((item) => item.number),
          },
          build: coarri(operation, call, units),
        },
        ctx.userId,
      );
      if (operation === "descarga")
        await this.rows(
          sql`update tos.container_visits set coarri_id=${sent.id} where inbound_call_id=${id} and entered_at is not null`,
        );
    }
  }
  private async event(organizationId: string, id: string, status: string) {
    await this.events.emit({
      organizationId,
      name: "tos.visit.changed",
      version: 1,
      aggregateType: "container_visit",
      aggregateId: id,
      payload: { id, status },
    });
  }

  private async move(
    t: string,
    user: string,
    cmd: Extract<Command, { kind: "load" | "discharge" | "place" }>,
  ) {
    const { id, kind, body: b } = cmd;
    const v = await this.one<{
      organization_id: string;
      status: string;
      teu: number;
      cargo_class: string;
      number: string;
      iso_type: string;
      inbound_call_id: string;
      seal_number: string;
      bl_number: string;
    }>(
      sql`select v.*,k.teu::float8,k.number,k.iso_type from tos.container_visits v join tos.containers k on k.id=v.container_id where v.id=${id} and v.terminal_id=${t} for update of v`,
    );
    if (kind !== "place") {
      const op = kind === "load" ? "carga" : "descarga";
      const [prior] = await this.rows(
        sql`select id,kind status from tos.cargo_operations where visit_id=${id} and kind=${op} and job_id=${b.jobId} and performed_by=${user}`,
      );
      if (prior) return prior;
      if (
        kind === "load" &&
        (
          await this.rows(
            sql`select id from tos.container_holds where visit_id=${id} and lifted_at is null union all select id from tos.gate_assignments where visit_id=${id} and completed_at is null`,
          )
        ).length
      )
        reject("Hay una retención o una asignación activa de puerta.");
      const job = await this.one<{ call: string }>(
        sql`select c.id "call" from tos.equipment_jobs j join tos.equipment e on e.id=j.equipment_id join tos.vessel_calls c on c.id=j.vessel_call_id join docs.release_versions q on q.id=j.credential_id join lateral(select * from tos.equipment_inspections where equipment_id=e.id order by inspected_at desc limit 1)i on true join docs.release_versions a on a.id=i.version_id
where j.id=${b.jobId} and j.operator_id=${user} and j.status in ('programado','en_curso') and j.period @> clock_timestamp() and c.terminal_id=${t} and c.status in ('atracada','operando') and e.terminal_id=${t} and e.status='operativo' and e.kind='grua_muelle' and i.result='apto' and i.valid_until>clock_timestamp() for update of j`,
        "Revisa el turno, la grúa de muelle, la inspección y la competencia del operador.",
      );
      if (kind === "discharge") {
        if (v.status !== "a_bordo" || job.call !== v.inbound_call_id)
          reject("La visita no está a bordo de esta escala.");
        await this.one(
          sql`select t.id from tos.terminals t where t.id=${t} and (${occupied})+${v.teu}<=t.teu_capacity`,
          "La descarga excedería la capacidad de la terminal.",
        );
        await this.rows(
          sql`update tos.container_visits set status='en_patio',entered_at=clock_timestamp() where id=${id}`,
        );
        await this.event(v.organization_id, id, "en_patio");
      } else {
        if (v.status !== "en_patio")
          reject("El contenedor debe estar en patio.");
        await this.one(
          sql`select p.id from (select * from tos.stowage_plans where vessel_call_id=${job.call} order by version_no desc limit 1)p where p.approved_by is not null and p.positions @> ${JSON.stringify([{ operation: "carga", number: v.number, isoType: v.iso_type, cargoClass: v.cargo_class, seal: v.seal_number }])}::jsonb`,
          "La carga no coincide con la estiba aprobada de la escala.",
        );
        if (!(await this.release(id)))
          reject("Primero ubica el contenedor en el patio.");
        await this.rows(
          sql`update tos.container_visits set status='a_bordo',outbound_call_id=${job.call},left_at=clock_timestamp() where id=${id}`,
        );
        await this.event(v.organization_id, id, "a_bordo");
      }
      await this.rows(
        sql`update tos.equipment_jobs set status='en_curso' where id=${b.jobId}`,
      );
      await this.rows(
        sql`update tos.vessel_calls set status='operando' where id=${job.call}`,
      );
      return this.one(
        sql`insert into tos.cargo_operations(organization_id,visit_id,job_id,kind,performed_by,performed_at,created_by) values(core.current_org(),${id},${b.jobId},${op},${user},clock_timestamp(),${user}) returning id,kind status`,
      );
    }
    if (v.status !== "en_patio")
      reject("Descarga el contenedor antes de ubicarlo.");
    const previous = await this.release(id);
    if (previous?.id === b.slotId) reject("Elige otra posición.");
    const target = await this.one<{ title: string }>(
      sql`select b.code||' / '||s.bay||'-'||s.row_no||'-'||s.tier title from tos.yard_slots s join tos.yard_blocks b on b.id=s.block_id where s.id=${b.slotId} and b.terminal_id=${t} and s.blocked_reason is null and s.max_teu>=${v.teu} and ${v.cargo_class}=any(b.allowed_cargo_classes)
and (s.tier=1 or exists(select from tos.yard_slots base join tos.yard_placements p on p.slot_id=base.id and upper_inf(p.period) and p.kind='ocupacion' where (base.block_id,base.bay,base.row_no,base.tier)=(s.block_id,s.bay,s.row_no,s.tier-1)))`,
      "La posición está bloqueada, no admite la carga o carece de apoyo.",
    );
    const saved = await this.one(
      sql`insert into tos.yard_placements(organization_id,visit_id,slot_id,period,kind,placed_by,created_by) values(core.current_org(),${id},${b.slotId},tstzrange(clock_timestamp(),null,'[)'),'ocupacion',${user},${user}) returning id,'ubicado' status`,
    );
    if (previous)
      await this.rows(
        sql`insert into tos.cargo_operations(organization_id,visit_id,kind,performed_by,performed_at,remarks,created_by) values(core.current_org(),${id},'remocion',${user},clock_timestamp(),${previous.title + " → " + target.title},${user})`,
      );
    return saved;
  }
  async release(id: string) {
    const [current] = await this.rows<{
      id: string;
      title: string;
      blocked: boolean;
    }>(
      sql`select s.id,b.code||' / '||s.bay||'-'||s.row_no||'-'||s.tier title,exists(select from tos.yard_slots top_slot join tos.yard_placements q on q.slot_id=top_slot.id and upper_inf(q.period) where (top_slot.block_id,top_slot.bay,top_slot.row_no)=(s.block_id,s.bay,s.row_no) and top_slot.tier>s.tier) blocked from tos.yard_placements p join tos.yard_slots s on s.id=p.slot_id join tos.yard_blocks b on b.id=s.block_id where p.visit_id=${id} and upper_inf(p.period) and p.kind='ocupacion'`,
    );
    if (current?.blocked) reject("Retira antes el contenedor superior.");
    if (current)
      await this.rows(
        sql`update tos.yard_placements set period=tstzrange(lower(period),clock_timestamp(),'[)') where visit_id=${id} and upper_inf(period) and kind='ocupacion'`,
      );
    return current;
  }
}
