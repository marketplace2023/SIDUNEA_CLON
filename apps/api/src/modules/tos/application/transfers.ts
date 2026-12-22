import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import { transfers, type Command } from "@repo/contracts/tos/transfers";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { scope } from "./plan.service.js";
import { validContainer } from "../../../platform/edi/container.js";
function contracts(ctx: SessionContext) {
  if (ctx.orgKind !== "agd" || !ctx.orgId) throw new AppError(403, "FORBIDDEN");
  return sql`c.organization_id=core.current_org() and c.site_id in (select id from agd.agd_sites where (${ctx.recintoId ?? null}::uuid is null or recinto_id=${ctx.recintoId ?? null}))`;
}
const active = sql`c.status='vigente' and (now() at time zone 'America/Caracas')::date between c.starts_on and c.ends_on and c.capacity_uom in ('UND','PAL','CAJ')`;
const pickups = sql`from tos.gate_assignments g join tos.container_visits v on v.id=g.visit_id join tos.terminals t on t.id=v.terminal_id join core.recintos r on r.id=t.recinto_id`;
@Injectable()
export class Transfers extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }
  read(ctx: SessionContext, agd: boolean) {
    const filter = agd ? contracts(ctx) : scope(ctx, false);
    return this.db.run(ctx, async () => {
      const list = (show: boolean, q: SQL) => (show ? this.rows(q) : []);
      const permitted = agd
        ? sql`i.contract_id in (select c.id from agd.deposit_contracts c where ${filter})`
        : sql`i.counterparty_org_id=core.current_org() and exists(select 1 ${pickups} where ${filter} and g.number=i.container_number and g.purpose='retiro' and v.status in ('en_patio','en_transferencia'))`;
      return transfers.parse({
        terminals: await list(
          agd,
          sql`select id,trade_name title from core.organization_directory where kind='terminal' order by trade_name`,
        ),
        contracts: await list(
          agd,
          sql`select c.id,c.code||' · '||c.site_name||' · '||c.capacity_uom title from agd.deposit_contracts c where ${filter} and ${active}`,
        ),
        orders: await list(
          agd,
          sql`select o.id,o.code||' · '||c.code||' · '||c.capacity_uom title from agd.inbound_orders o join agd.deposit_contracts c on c.id=o.contract_id where ${filter} and ${active} and o.status='autorizada' and not exists(select from agd.transfer_intakes i where i.inbound_order_id=o.id)`,
        ),
        visits: await list(
          !agd,
          sql`select v.id,g.number number,g.number||' · '||v.bl_number title,v.status ${pickups} where ${filter} and g.purpose='retiro' and v.status in ('en_patio','en_transferencia') and not exists(select from tos.transfer_orders a where a.visit_id=v.id)`,
        ),
        intakes: await this.rows(
          sql`select i.id,i.container_number number,i.container_number||' · '||d.trade_name||' · '||i.uom_code title from agd.transfer_intakes i join core.organization_directory d on d.id=case when ${agd} then i.counterparty_org_id else i.organization_id end where ${permitted} and not exists(select from tos.transfer_orders a where a.intake_id=i.id) order by i.id desc`,
        ),
        transfers: await this
          .rows(sql`select a.id,a.code||' · '||i.container_number title,d.trade_name detail,a.status,a.expected_packages::text expected,a.received_packages::text received,a.seal_number seal,a.received_seal observed,a.custody_at is not null custody,i.uom_code uom,
case when a.coarri_reference is not null then json_build_object('reference',a.coarri_reference,'voyage',a.coarri_voyage,'seal',a.coarri_seal) end coarri,
a.codeco_reference "codecoReference",
x.difference::text,x.responsible,o.code "order",act.code act,
exists(select from tos.gate_events e join tos.gate_appointments p on p.id=e.appointment_id and p.purpose='retiro' where e.visit_id=a.visit_id and e.kind='gate_out' and e.organization_id=a.organization_id) departable
from tos.transfer_orders a join agd.transfer_intakes i on i.id=a.intake_id join core.organization_directory d on d.id=case when ${agd} then a.organization_id else a.counterparty_org_id end
left join tos.transfer_discrepancies x on x.transfer_id=a.id left join agd.inbound_orders o on o.id=a.inbound_order_id and ${agd} left join agd.reception_acts act on act.id=a.act_id and ${agd}
where ${agd ? permitted : sql`exists(select from tos.container_visits v join tos.terminals t on t.id=v.terminal_id join core.recintos r on r.id=t.recinto_id where v.id=a.visit_id and ${filter})`} order by a.id desc`),
      });
    });
  }
  async run(ctx: SessionContext, cmd: Command) {
    try {
      return await this.db.run(ctx, async () => {
        const item = await this.execute(ctx, cmd);
        await this.audit.record(ctx, {
          action: "tos.transfer." + cmd.kind,
          entityType:
            cmd.kind === "intake" ? "transfer_intake" : "transfer_order",
          entityId: item.id,
          result: "ok",
        });
        return item;
      });
    } catch (e) {
      if ((e as { cause?: { code?: string } }).cause?.code === "23505")
        throw new AppError(
          409,
          "CONFLICT",
          "El ingreso o contenedor ya está vinculado.",
        );
      throw e;
    }
  }
  private async execute(ctx: SessionContext, cmd: Command) {
    const { kind, body: b, id } = cmd;
    if (kind === "intake") {
      const filter = contracts(ctx);
      if (!validContainer(b.number))
        throw new AppError(
          422,
          "INVALID_CONTAINER",
          "Revisa el número de contenedor.",
        );
      if (b.orderId)
        await this.one(
          sql`select o.id from agd.inbound_orders o join agd.deposit_contracts c on c.id=o.contract_id where o.id=${b.orderId} and ${filter} and o.status='autorizada' for update of o`,
          "Selecciona un ingreso autorizado sin recepción iniciada.",
        );
      return this.one(
        sql`insert into agd.transfer_intakes(organization_id,counterparty_org_id,contract_id,container_number,uom_code,expected_at,inbound_order_id,created_by)
select core.current_org(),d.id,c.id,${b.number},c.capacity_uom,coalesce(o.expected_at,${b.expectedAt ?? null}::timestamptz),o.id,${ctx.userId} from agd.deposit_contracts c join core.organization_directory d on d.id=${b.terminalId} and d.kind='terminal'
left join agd.inbound_orders o on o.contract_id=c.id and o.id=${b.orderId ?? null}
where ${filter} and ${active} and (o.id is not null or (c.id=${b.contractId ?? null} and ${b.expectedAt ?? null}::timestamptz>clock_timestamp() and (${b.expectedAt ?? null}::timestamptz at time zone 'America/Caracas')::date between c.starts_on and c.ends_on)) returning id,'solicitada' status`,
        "Se requiere una terminal y un contrato vigente en unidades, cajas o pallets.",
      );
    }
    const filter = scope(ctx, false);
    if (kind === "prepare") {
      await this.one(
        sql`select v.id ${pickups} where ${filter} and v.id=${b.visitId}
        and g.purpose='retiro' for update of v`,
        "El contenedor debe tener un retiro asignado a esta terminal.",
      );
      return this.one(
        sql`insert into tos.transfer_orders(organization_id,counterparty_org_id,code,visit_id,intake_id,carrier_org_id,expected_packages,seal_number,created_by,
  coarri_reference,coarri_voyage,coarri_seal)
select core.current_org(),i.organization_id,'TRA-'||upper(right(uuidv7()::text,10)),v.id,i.id,g.counterparty_org_id,${b.packages},v.seal_number,${ctx.userId},
  e.reference,e.data->>'voyage',case when e.id is not null then v.seal_number end ${pickups}
left join ops.messages e on e.id=v.coarri_id
join agd.transfer_intakes i on i.container_number=g.number and i.counterparty_org_id=core.current_org() where ${filter} and v.id=${b.visitId} and i.id=${b.intakeId} and i.linked_at is null and g.purpose='retiro' and v.status in ('en_patio','en_transferencia') returning id,status`,
        "El contenedor debe coincidir con la solicitud del AGD y tener un retiro asignado.",
      );
    }
    const result = await this.one(
      sql`update tos.transfer_orders a set gate_event_id=e.id,status='en_transito',departed_at=e.occurred_at,codeco_reference=n.reference from tos.container_visits v join tos.terminals t on t.id=v.terminal_id join core.recintos r on r.id=t.recinto_id join tos.gate_events e on e.visit_id=v.id and e.kind='gate_out' join tos.gate_appointments p on p.id=e.appointment_id and p.purpose='retiro'
left join ops.messages n on n.subject_id=e.id and n.type='CODECO'
where ${filter} and a.id=${id} and v.id=a.visit_id and v.status='en_transferencia' and a.status='preparada' and e.counterparty_org_id=a.carrier_org_id and e.seal_number=a.seal_number returning a.id,a.status`,
      "Se requiere una salida de retiro válida para esta transferencia preparada.",
    );
    await this.events.emit({
      name: "tos.transfer.departed",
      version: 1,
      organizationId: ctx.orgId!,
      aggregateType: "transfer_order",
      aggregateId: id,
      payload: { id },
    });
    return result;
  }
}
