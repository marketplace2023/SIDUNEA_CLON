import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import { gate, type Command } from "@repo/contracts/tos/gate";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { scope } from "./plan.service.js";
import { YardService } from "./yard.service.js";
import { validContainer } from "../../../platform/edi/container.js";
import { codeco, MessageService } from "../../messaging/index.js";

type Result = { id: string; status: string; reason?: string };
const entered = sql`exists(select from tos.gate_events e where e.appointment_id=a.id and e.kind='gate_in')`;
const activeScale = sql`e.kind='bascula' and e.status='operativo' and exists(select from (select * from tos.equipment_inspections i where i.equipment_id=e.id order by inspected_at desc limit 1)i join docs.release_versions v on v.id=i.version_id where i.result='apto' and i.valid_until>clock_timestamp())`;
@Injectable()
export class GateService extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
    private readonly yard: YardService,
    private readonly messages: MessageService,
  ) {
    super(db);
  }
  read(ctx: SessionContext, mode: "controls" | "desk" | "agenda") {
    const carrier = ctx.orgKind === "transportista" && mode === "agenda";
    const controls = mode === "controls";
    const sites = carrier
      ? sql`select terminal_id from tos.gate_assignments where counterparty_org_id=core.current_org()`
      : sql`select t.id from tos.terminals t join core.recintos r on r.id=t.recinto_id where ${scope(ctx, controls)}`;
    const planner = !carrier && mode === "agenda";
    return this.db.run(ctx, async () => {
      const list = (show: boolean, q: SQL) => (show ? this.rows(q) : []);
      const bookings = sql`select a.id from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id where w.terminal_id in (${sites})`;
      return gate.parse({
        windows: await list(
          mode === "agenda",
          sql`select w.id,w.terminal_id parent,w.terminal_name title,lower(w.period)::text start,upper(w.period)::text finish,w.capacity-w.booked available,w.booked||' de '||w.capacity||' cupos reservados' detail from tos.gate_windows w where w.terminal_id in (${sites}) and upper(w.period)>now() order by lower(w.period)`,
        ),
        carriers: await list(
          planner,
          sql`select id,trade_name title from core.organization_directory where kind='transportista' order by trade_name`,
        ),
        visits: await list(
          planner || controls,
          sql`select v.id,k.number title,v.status,t.name detail from tos.container_visits v join tos.containers k on k.id=v.container_id join tos.terminals t on t.id=v.terminal_id where t.id in (${sites}) and v.left_at is null and (${controls} or (v.status='en_patio' and not exists(select from tos.gate_assignments x where x.visit_id=v.id and x.completed_at is null)))`,
        ),
        assignments: await list(
          mode === "agenda",
          sql`select x.id,x.terminal_id parent,x.visit_id visit,x.number||' · '||x.purpose title,d.trade_name detail from tos.gate_assignments x join core.organization_directory d on d.id=x.counterparty_org_id where x.terminal_id in (${sites}) and x.completed_at is null and not exists(select from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id where a.visit_id=x.visit_id and a.status='confirmada' and (upper(w.period)>now() or ${entered}))`,
        ),
        bookings: await list(
          !controls,
          sql`select a.id,a.visit_id visit,a.purpose,a.code||' · '||x.number||' · '||a.vehicle_plate title,w.terminal_name||' · '||a.driver_name detail,case when a.status='confirmada' and upper(w.period)<=now() and not ${entered} then 'vencida' else a.status end status,lower(w.period)::text start,upper(w.period)::text finish,${entered} entered,exists(select from tos.weighings z where z.appointment_id=a.id) weighed,exists(select from tos.eir_records z where z.appointment_id=a.id) inspected from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id join tos.gate_assignments x on x.visit_id=a.visit_id and x.purpose=a.purpose and x.counterparty_org_id=a.counterparty_org_id where a.id in (${bookings}) order by a.id desc`,
        ),
        scales: await list(
          mode === "desk",
          sql`select e.id,e.code title from tos.equipment e where e.terminal_id in (${sites}) and ${activeScale}`,
        ),
        holds: await list(
          controls || mode === "desk",
          sql`select h.id,h.visit_id visit,k.number||' · '||h.origin title,h.reason||coalesce(' · '||h.lift_reason,'') detail,case when h.lifted_at is null then 'activa' else 'levantada' end status from tos.container_holds h join tos.container_visits v on v.id=h.visit_id join tos.containers k on k.id=v.container_id where v.terminal_id in (${sites}) order by h.id desc`,
        ),
        events: await list(
          !controls,
          sql`select e.id,a.code||' · '||e.vehicle_plate title,e.kind status,e.reason detail,e.occurred_at::text start,
            n.reference "codecoReference",n.id "messageId" from tos.gate_events e join tos.gate_appointments a on a.id=e.appointment_id
            left join ops.messages n on n.subject_id=e.id and n.type='CODECO' and ${mode === "desk"}
            where a.id in (${bookings}) order by e.id desc limit 100`,
        ),
        weights: await list(
          !controls,
          sql`select z.id,a.code title,'Bruto '||z.gross_kg||' kg · Tara '||z.tare_kg||' kg · Neto '||(z.gross_kg-z.tare_kg)||' kg' detail,z.weighed_at::text start from tos.weighings z join tos.gate_appointments a on a.id=z.appointment_id where a.id in (${bookings}) order by z.id desc`,
        ),
        records: await list(
          !controls,
          sql`select z.id,a.code||' · '||z.code title,z.condition status,z.direction||' · Precinto '||z.seal_number||' · '||z.carrier_representative||coalesce(' · '||(z.damages->>0),'') detail from tos.eir_records z join tos.gate_appointments a on a.id=z.appointment_id where a.id in (${bookings}) order by z.id desc`,
        ),
      });
    });
  }
  async run(ctx: SessionContext, cmd: Command) {
    if (!ctx.orgId) throw new AppError(403, "FORBIDDEN");
    try {
      const result = await this.db.run(ctx, async () => {
        const carrier = ctx.orgKind === "transportista";
        let saved: Result;
        if (carrier) {
          if (cmd.kind !== "book" && cmd.kind !== "cancel")
            throw new AppError(403, "FORBIDDEN");
          const owner = await this.one(
            cmd.kind === "book"
              ? sql`select organization_id id from tos.gate_assignments where id=${cmd.body.assignmentId} and counterparty_org_id=core.current_org() and completed_at is null`
              : sql`select organization_id id from tos.gate_appointments where id=${cmd.id} and counterparty_org_id=core.current_org()`,
          );
          saved = await this.db.withOrganization(
            owner.id,
            "reservar_capacidad",
            () =>
              this.execute(
                { ...ctx, orgId: owner.id, orgKind: "terminal" },
                cmd,
                ctx.orgId,
              ),
          );
        } else saved = await this.execute(ctx, cmd);
        await this.audit.record(ctx, {
          action: "tos.gate." + cmd.kind,
          entityType: "tos_gate",
          entityId: saved.id,
          result: saved.reason ? "denegado" : "ok",
          reason: saved.reason,
        });
        return saved;
      });
      // Return a rejection only after the event and audit row have committed.
      if (result.reason)
        throw new AppError(422, "GATE_REJECTED", result.reason);
      return result;
    } catch (error) {
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      if (code === "23505" || code === "23P01")
        throw new AppError(
          409,
          "CONFLICT",
          "Ya existe una reserva, visita o franja incompatible.",
        );
      throw error;
    }
  }
  private async execute(
    ctx: SessionContext,
    cmd: Command,
    carrier?: string,
  ): Promise<Result> {
    const { id, kind, body: b } = cmd,
      user = ctx.userId;
    const filter = scope(ctx, !!carrier || kind === "hold" || kind === "lift");
    const target =
      kind === "book"
        ? sql`t.id=(select terminal_id from tos.gate_assignments where id=${b.assignmentId})`
        : kind === "cancel"
          ? sql`t.id=(select w.terminal_id from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id where a.id=${id})`
          : kind === "hold"
            ? sql`t.id=(select terminal_id from tos.container_visits where id=${id})`
            : kind === "lift"
              ? sql`t.id=(select v.terminal_id from tos.container_holds h join tos.container_visits v on v.id=h.visit_id where h.id=${id})`
              : sql`true`;
    const { id: t } = await this.one(
      sql`select t.id from tos.terminals t join core.recintos r on r.id=t.recinto_id where ${filter} and ${target} for update of t`,
    );
    switch (kind) {
      case "window":
        return this.one(
          sql`insert into tos.gate_windows(organization_id,terminal_id,terminal_name,period,capacity,is_public,created_by) select core.current_org(),id,name,tstzrange(${b.from},${b.until},'[)'),${b.capacity},true,${user} from tos.terminals where id=${t} and ${b.until}::timestamptz>now() returning id,'publicada' status`,
          "La franja ya venció.",
        );
      case "assign":
      case "delivery": {
        let visit: string;
        if (kind === "delivery") {
          if (!validContainer(b.number) || b.isoType[2] === "R")
            throw new AppError(
              422,
              "INVALID_CONTAINER",
              "Revisa el identificador ISO 6346 y el tipo de carga.",
            );
          const k = await this.one(
            sql`insert into tos.containers as k(organization_id,number,iso_type,teu,created_by) values(core.current_org(),${b.number},${b.isoType},${b.isoType[0] === "2" ? 1 : b.isoType[0] === "4" ? 2 : 2.25},${user}) on conflict(organization_id,number) do update set number=k.number where k.iso_type=excluded.iso_type returning id`,
            "El tipo ISO no coincide.",
          );
          visit = (
            await this.one(
              sql`insert into tos.container_visits(organization_id,terminal_id,container_id,cargo_class,seal_number,bl_number,created_by) values(core.current_org(),${t},${k.id},${b.cargoClass},${b.seal},${b.bl},${user}) returning id`,
            )
          ).id;
          await this.emit(ctx, "tos.visit.changed", visit, "anunciado");
        } else visit = b.visitId;
        return this.one(
          sql`insert into tos.gate_assignments(organization_id,terminal_id,visit_id,number,purpose,counterparty_org_id,created_by) select core.current_org(),${t},v.id,k.number,${kind === "delivery" ? "entrega" : "retiro"},d.id,${user} from tos.container_visits v join tos.containers k on k.id=v.container_id join core.organization_directory d on d.id=${b.carrierId} and d.kind='transportista' where v.id=${visit} and v.terminal_id=${t} and v.status=${kind === "delivery" ? "anunciado" : "en_patio"} and v.left_at is null returning id,'asignada' status`,
          "Verifica visita y transportista.",
        );
      }
      case "hold": {
        const h = await this.one(
          sql`insert into tos.container_holds(organization_id,visit_id,origin,reason,placed_by,created_by) select core.current_org(),id,${b.origin},${b.reason},${user},${user} from tos.container_visits where id=${id} and terminal_id=${t} and left_at is null returning id,'activa' status`,
          "La visita ya salió.",
        );
        await this.emit(ctx, "tos.hold.placed", h.id, h.status);
        return h;
      }
      case "lift":
        return this.one(
          sql`update tos.container_holds set lifted_at=clock_timestamp(),lifted_by=${user},lift_reason=${b.reason} where id=${id} and placed_by<>${user} and lifted_at is null returning id,'levantada' status`,
          "Otra persona debe levantar la retención activa.",
        );

      case "book": {
        await this.rows(
          sql`update tos.gate_appointments a set status='vencida' from tos.gate_windows w where a.window_id=w.id and w.terminal_id=${t} and a.status='confirmada' and upper(w.period)<=now() and not ${entered}`,
        );
        const x = await this.one<{
          visit_id: string;
          counterparty_org_id: string;
          purpose: string;
        }>(
          sql`select x.* from tos.gate_assignments x where x.id=${b.assignmentId} and x.terminal_id=${t} and x.completed_at is null and (${carrier ?? null}::uuid is null or x.counterparty_org_id=${carrier ?? null})`,
        );
        const [available] = await this.rows(
          sql`update tos.gate_windows set booked=booked+1 where id=${b.windowId} and terminal_id=${t} and booked<capacity and upper(period)>clock_timestamp() and is_public returning id`,
        );
        if (!available)
          throw new AppError(
            409,
            "NO_CAPACITY",
            "La franja no corresponde a la visita, venció o está completa.",
          );
        return this.one(
          sql`insert into tos.gate_appointments(organization_id,counterparty_org_id,window_id,visit_id,purpose,code,vehicle_plate,driver_name,driver_national_id,status,created_by) values(core.current_org(),${x.counterparty_org_id},${b.windowId},${x.visit_id},${x.purpose},'CIT-'||upper(right(uuidv7()::text,10)),${b.plate},${b.driver},${b.driverId},'confirmada',${user}) returning id,status`,
        );
      }
      case "cancel": {
        const a = await this.one<Result & { window_id: string }>(
          sql`update tos.gate_appointments a set status='cancelada' where a.id=${id} and a.status='confirmada' and not ${entered} and (${carrier ?? null}::uuid is null or a.counterparty_org_id=${carrier ?? null}) and exists(select from tos.gate_windows w where w.id=a.window_id and upper(w.period)>now()) returning id,status,window_id`,
          "Solo se cancelan citas vigentes antes del ingreso.",
        );
        await this.rows(
          sql`update tos.gate_windows set booked=booked-1 where id=${a.window_id}`,
        );
        return { id: a.id, status: a.status };
      }
      default:
        return this.cross(ctx, t, cmd);
    }
  }
  private emit(ctx: SessionContext, name: string, id: string, status: string) {
    return this.events.emit({
      organizationId: ctx.orgId!,
      name,
      aggregateType:
        name === "tos.hold.placed" ? "container_hold" : "container_visit",
      aggregateId: id,
      version: 1,
      payload: { id, status },
    });
  }
  private async cross(
    ctx: SessionContext,
    t: string,
    cmd: Extract<Command, { kind: "enter" | "exit" | "weigh" | "eir" }>,
  ): Promise<Result> {
    const { kind, body: b } = cmd,
      user = ctx.userId;
    const a = await this.one<{
      id: string;
      visit_id: string;
      counterparty_org_id: string;
      purpose: string;
      status: string;
      vehicle_plate: string;
      driver_national_id: string;
      seal_number: string;
      visit_status: string;
      inside: boolean;
      current_window: boolean;
      held: boolean;
      weighed: boolean;
      eir: boolean;
      capacity: boolean;
      container: string;
      iso: string;
      terminal: string;
      naviera: string | null;
      vgm: string | null;
      cleared: boolean;
    }>(sql`select a.*,v.seal_number,v.status visit_status,k.number container,k.iso_type iso,r.code terminal,
(select c.carrier_org_id from tos.vessel_calls c where c.id=v.inbound_call_id) naviera,
(select (z.gross_kg-z.tare_kg)::float8::text from tos.weighings z where z.appointment_id=a.id order by z.id desc limit 1) vgm,
coalesce((select core.container_clearance(c.manifest_id,k.number)='liberado' from tos.vessel_calls c where c.id=v.inbound_call_id and c.manifest_id is not null),true)
 or exists(select from agd.transfer_intakes i where i.container_number=k.number and i.counterparty_org_id=core.current_org() and i.linked_at is null) cleared,
${entered} inside,w.period @> clock_timestamp() current_window,
exists(select from tos.container_holds h where h.visit_id=v.id and h.lifted_at is null) held,
exists(select from tos.weighings z where z.appointment_id=a.id) weighed,
exists(select from tos.eir_records z where z.appointment_id=a.id and z.seal_number=v.seal_number and z.visit_id=v.id) eir,
k.teu+(select coalesce(sum(k2.teu),0) from tos.container_visits v2 join tos.containers k2 on k2.id=v2.container_id where v2.terminal_id=t.id and v2.status='en_patio')<=t.teu_capacity capacity
from tos.gate_appointments a join tos.gate_windows w on w.id=a.window_id join tos.terminals t on t.id=w.terminal_id
join core.recintos r on r.id=t.recinto_id join tos.container_visits v on v.id=a.visit_id and v.terminal_id=t.id join tos.containers k on k.id=v.container_id where a.id=${b.appointmentId} and t.id=${t} for update of a,v`);
    const visit = a.visit_id,
      carrier = a.counterparty_org_id,
      pickup = a.purpose === "retiro";
    if (kind === "weigh" || kind === "eir") {
      if (!a.inside || a.status !== "confirmada")
        throw new AppError(
          422,
          "INVALID_STATE",
          "Se requiere un ingreso activo.",
        );
      if (kind === "weigh") {
        const weight = await this.one(
          sql`insert into tos.weighings(organization_id,counterparty_org_id,appointment_id,visit_id,gross_kg,tare_kg,equipment_id,weighed_by,weighed_at,created_by)
select core.current_org(),${carrier},${a.id},${visit},${b.gross},${b.tare},e.id,${user},clock_timestamp(),${user} from tos.equipment e where e.terminal_id=${t} and e.id=${b.equipmentId} and ${activeScale} returning id,'pesado' status`,
          "Selecciona una báscula operativa con inspección vigente.",
        );
        await this.rows(
          sql`update tos.container_visits set gross_weight_kg=${b.gross} where id=${visit}`,
        );
        return weight;
      }
      if (b.seal !== a.seal_number)
        throw new AppError(
          422,
          "SEAL_MISMATCH",
          "El precinto difiere del registrado.",
        );
      return this
        .one(sql`insert into tos.eir_records(organization_id,counterparty_org_id,appointment_id,code,visit_id,direction,condition,damages,seal_number,inspected_by,carrier_representative,created_by)
values(core.current_org(),${carrier},${a.id},'EIR-'||upper(right(uuidv7()::text,10)),${visit},${pickup ? "salida" : "entrada"},${b.condition},${JSON.stringify(b.damages ? [b.damages] : [])}::jsonb,${b.seal},${user},${b.representative},${user}) returning id,'inspeccionado' status`);
    }
    let reason: string | undefined;
    if (a.status !== "confirmada") reason = "La cita ya no está confirmada.";
    else if (a.vehicle_plate !== b.plate || a.driver_national_id !== b.driverId)
      reason = "La placa o la identificación del conductor no coincide.";
    else if (a.visit_status !== (pickup ? "en_patio" : "anunciado"))
      reason = "La visita no está disponible para esta maniobra.";
    else if (kind === "enter") {
      if (!a.current_window) reason = "La cita está fuera de su franja.";
      else if (a.inside) reason = "Ya hay una entrada registrada.";
    } else if (!a.inside) reason = "Falta el ingreso del camión.";
    else if (a.held) reason = "Hay una retención activa sobre el contenedor.";
    else if (b.seal !== a.seal_number) reason = "El precinto no coincide.";
    else if (!a.weighed) reason = "Falta el comprobante de pesaje.";
    else if (!a.eir) reason = "Falta el EIR con el precinto correcto.";
    else if (!pickup && !a.capacity)
      reason = "La entrega excede la capacidad de la terminal.";
    else if (pickup && !a.cleared)
      reason =
        "Falta el levante de la aduana o la solicitud de un almacén autorizado.";
    else if (pickup) {
      try {
        if (!(await this.yard.release(visit)))
          reason = "El contenedor no tiene posición en patio.";
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 422) throw error;
        reason = error.message;
      }
    }
    const { at, ...event } = await this.one<{
      id: string;
      status: string;
      at: string;
    }>(sql`insert into tos.gate_events(organization_id,counterparty_org_id,terminal_id,appointment_id,visit_id,kind,vehicle_plate,driver_national_id,seal_number,reason,recorded_by,occurred_at,created_by)
values(core.current_org(),${carrier},${t},${a.id},${visit},${reason ? "rechazo" : kind === "enter" ? "gate_in" : "gate_out"},${b.plate},${b.driverId},${kind === "exit" ? b.seal : null},${reason ?? null},${user},clock_timestamp(),${user}) returning id,kind status,
  occurred_at::text as at`);
    if (reason) return { ...event, reason };
    if (kind === "exit") {
      // The entry checkpoint admits the truck. Only completion confirms the container movement.
      const movement = {
        entering: !pickup,
        container: a.container,
        isoType: a.iso,
        terminal: a.terminal,
        at,
        seal: b.seal,
        plate: b.plate,
        vgm: a.vgm ?? "0",
      };
      await this.messages.send(
        {
          receiver: a.naviera ?? carrier,
          standard: "edifact",
          type: "CODECO",
          thread: event.id,
          subject: { type: "gate_event", id: event.id },
          title: `${pickup ? "Salida" : "Entrada"} de ${a.container} · camión ${b.plate}`,
          data: movement,
          build: codeco(movement),
        },
        user,
      );
      await this.rows(
        sql`update tos.gate_appointments set status='atendida' where id=${a.id}`,
      );
      await this.rows(
        sql`update tos.gate_assignments set completed_at=clock_timestamp() where visit_id=${visit} and completed_at is null`,
      );
      await this.rows(
        sql`update tos.eir_records set gate_event_id=${event.id} where appointment_id=${a.id}`,
      );
      const status = pickup ? "en_transferencia" : "en_patio";
      await this.rows(
        sql`update tos.container_visits set status=${status},condition=(select condition from tos.eir_records where appointment_id=${a.id}),left_at=case when ${pickup} then clock_timestamp() else null end,entered_at=coalesce(entered_at,clock_timestamp()) where id=${visit}`,
      );
      await this.emit(ctx, "tos.visit.changed", visit, status);
    }
    return event;
  }
}
