import { Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import * as s from "@repo/contracts/agd/release";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Database } from "../../../platform/db/database.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { ExitPassService } from "../../customs/index.js";
import { WarehouseReservations } from "../../wms/index.js";
import { changeCustody } from "../../agd-core/index.js";
import { conditions, decision, type Result } from "./decision.js";
type Kind =
  | "approve"
  | "evaluate"
  | "waiver"
  | "authorize"
  | "prepare"
  | "deliver"
  | "inspect"
  | "control"
  | "resolve"
  | "exit"
  | "cancel"
  | "revert";
const gateKinds = new Set<Kind>(["inspect", "control", "resolve", "exit"]);
type Command = {
  [K in Kind]: { kind: K; body: z.output<(typeof s)[K]> };
}[Kind];
type GateCommand = Extract<
  Command,
  { kind: "inspect" | "control" | "resolve" | "exit" }
>;
type Order = {
  id: string;
  organization_id: string;
  counterparty_org_id: string;
  requested_by: string;
  requester_org_id: string;
  receiver_user_id: string;
  receiver_name: string;
  receiver_national_id: string;
  receiver_version_id: string;
  contract_id: string;
  status: string;
  recinto_id: string;
  release_validity_hours: number;
  valid: boolean;
  prepared_at: Date | null;
  keep_until: Date | null;
  packages: number;
  vehicle_plate: string;
  driver_national_id: string;
  auth: string | null;
  active: boolean;
  authorized_by: string;
  code: string;
  weight_kg: string;
};
type Pass = {
  id: string;
  status: string;
  plate: string;
  driver: string;
  packages: number;
  seal: string | null;
  container: string | null;
};
type Line = {
  id: string;
  custody_id: string;
  quantity: string;
  uom_code: string;
  lot_id: string;
  case_id: string | null;
  exit_pass: string | null;
  stock: boolean;
  held: boolean;
  mandate_ok: boolean;
  regime_ok: boolean;
  status: string;
  exclusion: string | null;
  justification: string | null;
  permits: number | null;
  evidence: number | null;
  fiscal: Result | null;
};
const scope = (ctx: SessionContext) =>
  sql`${ctx.orgId} in(c.organization_id,c.counterparty_org_id) and (${ctx.recintoId ?? null}::uuid is null or exists(select from agd.agd_sites s where s.id=c.site_id and s.recinto_id=${ctx.recintoId ?? null}))`;
// Falso si nada de la orden está vinculado a un expediente aduanero.
const customsGoods = sql`exists(select from agd.release_lines l join customs.custody_dossiers d on d.custody_id=l.custody_id and d.status='vigente' where l.release_order_id=o.id)`;
const pickingOrders = sql`from agd.release_orders o join agd.deposit_contracts c on c.id=o.contract_id
  join agd.release_authorizations a on a.release_order_id=o.id
    and a.revoked_at is null and a.valid_until>clock_timestamp()`;
function invalid(): never {
  throw new AppError(
    409,
    "INVALID_STATE",
    "El estado de la salida no permite esta operación.",
  );
}
@Injectable()
export class ReleaseService {
  constructor(
    private readonly db: Database,
    private readonly inventory: WarehouseReservations,
    private readonly customs: ExitPassService,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {}
  private async rows<T extends Record<string, unknown> = { id: string }>(
    query: SQL,
  ) {
    return (await this.db.tx().execute<T>(query)).rows;
  }
  private async one<T extends Record<string, unknown> = { id: string }>(
    q: SQL,
  ) {
    const [r] = await this.rows<T>(q);
    if (!r) throw new AppError(404, "NOT_FOUND");
    return r;
  }
  workspace(ctx: SessionContext) {
    return this.db.run(ctx, async () => {
      const lots = await this.rows(
        sql`select k.id,c.id as "contractId",k.code||' · '||(k.received_qty+k.adjusted_qty-k.released_qty)||' '||k.uom_code title from agd.custody_records k join agd.deposit_contracts c on c.id=k.contract_id where ${scope(ctx)} and k.received_qty+k.adjusted_qty>k.released_qty order by k.code`,
      );
      const documents = await this.rows(
        sql`select v.id,d.type_code as type,d.code||' · '||d.title title from docs.release_versions v join docs.documents d on d.id=v.document_id where d.organization_id=core.current_org() order by d.code`,
      );
      const orders = await this
        .rows(sql`select o.id,o.code,o.status,o.receiver_name receiver,o.receiver_document_id as "documentId",o.driver_name as driver,o.weight_kg::text as weight,a.delivered_at::text as delivered,a.seal_number as seal,g.observations,g.id pass,g.status gate,o.vehicle_plate plate,o.packages,a.code act,
case when ${ctx.permissions.has("agd.dispatch.execute")} and o.organization_id=core.current_org() and o.status='autorizada'
  then (select json_build_object('total',count(*),'confirmed',count(r.picked_at))
    from agd.release_authorizations auth join wms.reservations r on r.source_id=auth.id and r.source_type='salida' and r.status='activa'
    where auth.release_order_id=o.id and auth.revoked_at is null and auth.valid_until>clock_timestamp()) end picking,
(select string_agg(k.code||' · '||l.quantity||' '||l.uom_code,', ') from agd.release_lines l join agd.custody_records k on k.id=l.custody_id where l.release_order_id=o.id) lines,
(select valid_until::text from agd.release_authorizations where release_order_id=o.id and revoked_at is null) until,
array(select json_build_object('condition',condition,'result',result,'message',message,'role',responsible_role,'round',round) from agd.eligibility_checks e where release_order_id=o.id and round=(select max(round) from agd.eligibility_checks where release_order_id=o.id) order by position(condition in 'APCJFSVR')) checks,
array(select json_build_object('id',id,'title',condition||' · '||justification,'documentId',document_id) from agd.release_waivers where release_order_id=o.id and approved_by is null) waivers
from agd.release_orders o join agd.deposit_contracts c on c.id=o.contract_id left join agd.delivery_acts a on a.release_order_id=o.id left join agd.gate_passes g on g.release_order_id=o.id where ${scope(ctx)} order by o.id desc`);
      const exclusions = !ctx.permissions.has("customs.case.review")
        ? []
        : await this.rows(
            sql`select n.id,(select d.document_id from docs.document_versions d where d.id=n.version_id) as "documentId",k.code||' · '||n.justification title from customs.non_subject_declarations n join agd.custody_records k on k.id=n.custody_id join agd.deposit_contracts c on c.id=k.contract_id where ${scope(ctx)} and n.reviewed_by is null and n.id=(select max2.id from customs.non_subject_declarations max2 where max2.custody_id=k.id order by id desc limit 1)`,
          );
      return s.workspace.parse({ lots, documents, orders, exclusions });
    });
  }
  pickingQueue(ctx: SessionContext) {
    this.requirePicker(ctx);
    return this.db.run(ctx, async () => {
      const rows = await this.rows(sql`
        select o.id,o.code,count(r.id)::int total,count(r.picked_at)::int confirmed
        ${pickingOrders} join wms.reservations r on r.source_id=a.id and r.source_type='salida'
          and r.organization_id=o.organization_id and r.status='activa'
        where o.organization_id=core.current_org() and o.status='autorizada' and ${scope(ctx)}
        group by o.id order by o.id limit 100
      `);
      return rows.map((row) => s.pickingOrder.parse(row));
    });
  }

  pickingTasks(ctx: SessionContext, id: string) {
    this.requirePicker(ctx);
    return this.db.run(ctx, async () => {
      const auth = await this.one<{ id: string }>(sql`
        select a.id ${pickingOrders} where o.id=${id} and o.organization_id=core.current_org()
          and o.status='autorizada' and ${scope(ctx)}
      `);
      return this.inventory.pickingTasks(auth.id);
    });
  }

  confirmPicking(
    ctx: SessionContext,
    id: string,
    body: z.output<typeof s.pickingScan>,
  ) {
    this.requirePicker(ctx);
    return this.db.run(ctx, async () => {
      await this
        .one(sql`select o.id from agd.release_orders o join agd.deposit_contracts c on c.id=o.contract_id
        where o.id=${id} and o.organization_id=core.current_org() and ${scope(ctx)} for update of o`);
      const order = await this.lock(id);
      if (!order.auth || !order.active || order.status !== "autorizada")
        invalid();
      const scan = await this.inventory.confirmPick(
        order.auth,
        body.label,
        ctx.userId,
      );
      if (!scan.alreadyPicked)
        await this.audit.record(ctx, {
          action: "wms.picking.confirm",
          entityType: "wms_reservation",
          entityId: scan.id,
          result: "ok",
        });
      return this.inventory.pickingTasks(order.auth);
    });
  }

  private requirePicker(ctx: SessionContext) {
    if (ctx.orgKind !== "agd" || !ctx.orgId)
      throw new AppError(403, "FORBIDDEN");
  }
  exclusion(
    ctx: SessionContext,
    b: z.output<typeof s.declareExclusion> | z.output<typeof s.reviewExclusion>,
  ) {
    if (ctx.orgKind !== "agd") throw new AppError(403, "NOT_RECORD_OWNER");
    return this.db.run(ctx, async () => {
      const custody =
        "custodyId" in b
          ? b.custodyId
          : (
              await this.one(
                sql`select custody_id id from customs.non_subject_declarations where id=${b.declarationId}`,
              )
            ).id;
      const k = await this.one<{ buyer: string }>(
        sql`select c.counterparty_org_id buyer from agd.custody_records k join agd.deposit_contracts c on c.id=k.contract_id where k.id=${custody} and c.organization_id=core.current_org() and ${scope(ctx)} for update of k`,
      );
      if (
        (
          await this.rows(
            sql`select id from customs.custody_dossiers where custody_id=${custody} and status in ('vigente','propuesto')`,
          )
        ).length
      )
        invalid();
      const item =
        "custodyId" in b
          ? await this
              .one(sql`insert into customs.non_subject_declarations(organization_id,counterparty_org_id,custody_id,justification,version_id,proposed_by)
select core.current_org(),${k.buyer},${custody},${b.reason},v.id,${ctx.userId} from docs.release_versions v join docs.documents d on d.id=v.document_id where v.id=${b.versionId} and d.organization_id=core.current_org() returning id`)
          : await this.one(
              sql`update customs.non_subject_declarations set reviewed_by=${ctx.userId},reviewed_at=clock_timestamp() where id=${b.declarationId} and reviewed_by is null and proposed_by<>${ctx.userId} and version_id in(select id from docs.release_versions) and id=(select id from customs.non_subject_declarations where custody_id=${custody} order by id desc limit 1) returning id`,
            );
      await this.audit.record(ctx, {
        action: "customs.non_subject",
        entityType: "custody",
        entityId: custody,
        result: "ok",
      });
      return {
        id: item.id,
        status: "custodyId" in b ? "propuesta" : "vigente",
      };
    });
  }
  private async evidence(version: string, owner: string, order: string) {
    const doc = await this.one(
      sql`select v.document_id id from docs.release_versions v join docs.documents d on d.id=v.document_id where v.id=${version} and d.organization_id=core.current_org()`,
    );
    await this
      .rows(sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until)
select core.current_org(),${owner},'document',${doc.id},'read','Soporte de salida','orden',${order},now()+interval '90 days' where core.current_org()<>${owner}::uuid and not exists(select from core.access_grants where source_id=${order} and resource_id=${doc.id} and revoked_at is null)`);
    return doc.id;
  }
  request(ctx: SessionContext, b: z.output<typeof s.request>) {
    return this.db.run(ctx, () => this.open(ctx, b));
  }
  /** Registra la solicitud dentro de la transacción en curso. */
  async open(ctx: SessionContext, b: z.output<typeof s.request>) {
    const { owner, buyer, id } = await this.one<{
      owner: string;
      buyer: string;
      id: string;
    }>(
      sql`select c.organization_id as owner,c.counterparty_org_id buyer,uuidv7() id from agd.deposit_contracts c where c.id=${b.contractId} and ${scope(ctx)}`,
    );
    await this.one(
      sql`select document_id id from docs.document_versions v join docs.documents d on d.id=v.document_id where v.id=${b.versionId} and d.type_code in ('AGD-AGD-DOC-INF-002','AGD-AGD-DOC-INF-015')`,
    );
    const doc = await this.evidence(b.versionId, owner, id);
    await this.audit.record(ctx, {
      action: "agd.release.request",
      entityType: "release_order",
      entityId: id,
      result: "ok",
    });
    const receiver = await this.db.withOrganization(buyer, "salida", () =>
      this.one<{ id: string; full_name: string }>(
        sql`select u.id,u.full_name from core.users u join core.memberships m on m.user_id=u.id where m.organization_id=${buyer} and u.login=${b.receiverLogin} and (u.national_id is null or u.national_id=${b.receiverId}) and m.status='activa'`,
      ),
    );
    return this.db.withOrganization(owner, "salida", async () => {
      await this
        .rows(sql`insert into agd.release_orders(id,organization_id,counterparty_org_id,code,contract_id,requested_by,requester_org_id,receiver_name,receiver_national_id,receiver_user_id,receiver_document_id,receiver_version_id)
values(${id},${owner},${buyer},'SAL-'||right(${id}::text,12),${b.contractId},${ctx.userId},${ctx.orgId},${receiver.full_name},${b.receiverId},${receiver.id},${doc},${b.versionId})`);
      for (const line of b.lines)
        await this
          .one(sql`insert into agd.release_lines(organization_id,counterparty_org_id,release_order_id,custody_id,quantity,uom_code)
select organization_id,counterparty_org_id,${id},id,${line.quantity},uom_code from agd.custody_records where contract_id=${b.contractId} and id=${line.custodyId} and organization_id=${owner} and received_qty+adjusted_qty-released_qty>=${line.quantity}::numeric returning id`);
      const o = await this.lock(id);
      return this.evaluate(o, "solicitud", ctx.userId);
    });
  }
  private async lock(id: string) {
    await this.one(
      sql`select id from agd.release_orders where id=${id} and organization_id=core.current_org() for update`,
    );
    return this
      .one<Order>(sql`select o.*,s.recinto_id,s.release_validity_hours,(c.status='vigente' and (clock_timestamp() at time zone 'America/Caracas')::date between c.starts_on and c.ends_on and exists(select from core.org_authorizations x join docs.release_versions v on v.id=x.document_version_id where x.recinto_id=s.recinto_id and x.status='vigente' and x.reviewed_by is not null and x.organization_id=o.organization_id and (clock_timestamp() at time zone 'America/Caracas')::date between x.valid_from and coalesce(x.valid_until,'infinity'))) valid,
a.id auth,a.authorized_by,a.valid_until>clock_timestamp() active
from agd.release_orders o join agd.deposit_contracts c on c.id=o.contract_id join agd.agd_sites s on s.id=c.site_id
left join agd.release_authorizations a on a.release_order_id=o.id and a.revoked_at is null
where o.id=${id} and o.organization_id=core.current_org() for update of o`);
  }
  private async actor(
    org: string,
    user: string,
    o: Order,
    permission?: string,
  ) {
    return this.db.withOrganization(
      org,
      "salida",
      async () =>
        !!(
          await this
            .rows(sql`select m.id from core.memberships m join core.users u on u.id=m.user_id join core.organizations g on g.id=m.organization_id
where m.organization_id=${org} and u.id=${user} and u.status='activo' and g.status='verificada' and m.status='activa'
and (m.valid_until is null or m.valid_until>clock_timestamp()) and (m.recinto_id is null or m.recinto_id=${o.recinto_id})
and (u.id<>${o.receiver_user_id}::uuid or u.national_id is null or u.national_id=${o.receiver_national_id})
and (${permission ?? null}::text is null or exists(select from core.role_permissions p where p.role_id=m.role_id and p.permission_code=${permission ?? null})) for share of m`)
        ).length,
    );
  }

  private async lines(o: Order) {
    const link = sql`select d.id,d.case_id from customs.custody_dossiers d join agd.release_lines l on l.custody_id=d.custody_id where l.release_order_id=${o.id} and d.status='vigente' order by d.id`;
    const before = await this.rows(link);
    await this.rows(
      sql`select id from customs.customs_cases where id in(select case_id from (${link}) x union select u.case_id from customs.exit_pass_usages u join agd.release_lines l on l.id=u.release_line_id where l.release_order_id=${o.id}) order by id for update`,
    );
    const selected = sql`select custody_id from agd.release_lines where release_order_id=${o.id}`;
    await this.rows(
      sql`select id from agd.custody_records where id in(${selected}) order by id for update`,
    );
    if (JSON.stringify(before) !== JSON.stringify(await this.rows(link)))
      throw new AppError(409, "CONCURRENT_UPDATE");
    await this.rows(
      sql`select id from customs.duty_payments where case_id in(select case_id from (${link}) x) order by id for share`,
    );
    await this.rows(
      sql`select h.id from wms.handling_units h join agd.custody_records k on k.lot_id=h.lot_id where k.id in(${selected}) order by h.id for update of h`,
    );
    await this.rows(
      sql`select z.id from wms.locations z where z.id in(select h.location_id from wms.handling_units h join agd.custody_records k on k.lot_id=h.lot_id where k.id in(${selected})) order by z.id for share`,
    );
    const cases = sql`select case_id from (${link}) d`;
    await this
      .rows(sql`select v.id from docs.document_versions v join docs.documents d on d.id=v.document_id
where v.id in(select ${o.receiver_version_id}::uuid
union select version_id from customs.case_requirements where case_id in(${cases})
union select version_id from customs.duty_payments where case_id in(${cases})
union select version_id from agd.release_waivers where release_order_id=${o.id}
union select version_id from customs.non_subject_declarations where custody_id in(${selected}))
order by d.id,v.id for share of d,v`);
    return this.rows<Line>(sql`with items as (
select l.id,l.custody_id,l.quantity,l.uom_code,k.lot_id,d.case_id,d.bl_id,d.mandate_ok,d.regime_ok,d.status,d.permits,d.evidence,
case when n.id is not null then 'no_aplica' when f.settled is null then 'desconocido' when not f.settled then 'no_cumple' when f.bulletins>0 then 'cumple' else 'no_aplica' end fiscal,n.id as exclusion,n.justification,
sum(l.quantity) over(partition by d.bl_id,l.uom_code) required,
(k.status='en_proceso' or exists(select from customs.customs_holds where lifted_at is null and (case_id=d.case_id or custody_id=k.id)) or exists(select from agd.pledges p join agd.deposit_certificates cert on cert.id=p.certificate_id where cert.custody_id=k.id and p.status in ('vigente','ejecucion_solicitada'))) held,
(k.received_qty+k.adjusted_qty-k.released_qty>=l.quantity and coalesce((select sum(case when ${o.auth}::uuid is null then h.quantity-h.reserved else r.quantity end)
from wms.handling_units h join wms.locations z on z.id=h.location_id and z.blocked_reason is null
left join wms.reservations r on r.handling_unit_id=h.id and r.source_type='salida' and r.source_id=${o.auth} and r.status='activa'
where h.lot_id=k.lot_id and h.stock_status='disponible'),0)>=l.quantity) stock
from agd.release_lines l join agd.custody_records k on k.id=l.custody_id
left join customs.release_conditions d on d.custody_id=k.id and d.contract_id=k.contract_id
left join lateral (select z.id,z.justification from customs.non_subject_declarations z join docs.release_versions v on v.id=z.version_id
where z.custody_id=k.id and z.reviewed_by is not null and d.case_id is null and not exists(select from customs.custody_dossiers h where h.custody_id=k.id and h.status in ('vigente','propuesto'))
and z.id=(select id from customs.non_subject_declarations where custody_id=k.id order by id desc limit 1)) n on true
left join lateral (select bool_or(settled) settled,coalesce(sum(bulletins) filter(where settled),0) bulletins from customs.duty_state where bl_id=d.bl_id and procedure<>'deposito') f on true where l.release_order_id=${o.id})
select i.*,(select x.id from customs.exit_passes x join customs.duty_state s on s.declaration_id=x.declaration_id and s.settled where x.bl_id=i.bl_id and x.case_id=i.case_id and x.uom_code=i.uom_code
and x.quantity>=i.required+coalesce((select sum(quantity) from customs.exit_pass_usages where pass_id=x.id and reversed_at is null),0) limit 1) exit_pass
from items i order by i.custody_id`);
  }
  private async emit(o: Order, name: string) {
    await this.events.emit({
      organizationId: o.organization_id,
      aggregateId: o.id,
      aggregateType: "release_order",
      name: "agd." + name,
      version: 1,
      payload: { id: o.id },
    });
  }
  private async state(o: Order, status: string, reason: string) {
    if (o.auth && ["anulada", "vencida", "bloqueada"].includes(status)) {
      await this.rows(
        sql`update agd.release_authorizations set revoked_at=clock_timestamp(),revoked_reason=${reason} where id=${o.auth}`,
      );
      await this.rows(
        sql`update agd.release_orders set keep_until=least(clock_timestamp(),a.valid_until)+interval '72 hours' from agd.release_authorizations a where a.id=${o.auth} and agd.release_orders.id=${o.id}`,
      );
    }
    if (status === "anulada") await this.free(o);
    await this.rows(
      sql`update agd.release_orders set status=${status},status_reason=${reason},row_version=row_version+1,updated_at=now() where id=${o.id}`,
    );
    if (status === "bloqueada" && o.status !== status)
      await this.emit(o, "release.blocked");
    return { id: o.id, status };
  }
  private async free(o: Order) {
    for (const a of await this.rows(
      sql`select id from agd.release_authorizations where release_order_id=${o.id} order by id desc limit 1`,
    ))
      await this.inventory.release("salida", a.id);
    await this.rows(
      sql`update agd.release_orders set keep_until=null,prepared_at=null,packages=null,weight_kg=null where id=${o.id}`,
    );
    o.keep_until = null;
    o.prepared_at = null;
  }
  private async reservationQuarantined(authorization: string) {
    const rows = await this.rows(sql`
      select id from wms.reservations where source_type='salida' and source_id=${authorization}
        and quarantine_case_id is not null limit 1
    `);
    return rows.length > 0;
  }
  private async evaluate(
    o: Order,
    trigger: string,
    user: string,
    cmd?: Command,
  ) {
    if (o.auth && !o.active)
      return this.state(o, "vencida", "Autorización vencida");
    if (o.keep_until && new Date(o.keep_until).getTime() <= Date.now())
      await this.free(o);
    const prior = o.keep_until
      ? await this.one(
          sql`select id from agd.release_authorizations where release_order_id=${o.id} order by id desc limit 1`,
        )
      : null;
    let lines: Line[];
    try {
      lines = await this.db.withOrganization(
        o.organization_id,
        "salida",
        async () => {
          await this.rows(sql`set local lock_timeout='2s'`);
          let result = await this.lines(prior ? { ...o, auth: prior.id } : o);
          if (prior && (await this.reservationQuarantined(prior.id))) {
            await this.free(o);
            result = await this.lines(o);
          }
          await this.rows(sql`set local lock_timeout=default`);
          return result;
        },
      );
    } catch (error) {
      if (
        !["55P03", "57014"].includes(
          (error as { cause?: { code?: string } })?.cause?.code ?? "",
        )
      )
        throw error;
      await this
        .rows(sql`insert into agd.eligibility_checks(organization_id,counterparty_org_id,release_order_id,round,trigger,condition,result,code,message,responsible_role)
select ${o.organization_id},${o.counterparty_org_id},${o.id},(select coalesce(max(round),0)+1 from agd.eligibility_checks where release_order_id=${o.id}),${trigger},k,'desconocido','TIMEOUT','Tiempo de espera agotado','Operaciones' from unnest(array['A','P','C','J','F','S','V','R']) k`);
      return this.state(
        o,
        o.auth ? "bloqueada" : "pendiente",
        "Tiempo de espera agotado",
      );
    }
    if (!lines.length) invalid();
    const org = o.organization_id,
      buyer = o.counterparty_org_id;
    const authorize = cmd?.kind === "authorize";
    const level: Result[] = ["cumple", "no_aplica", "desconocido", "no_cumple"];
    const worst = (test: (l: Line) => Result) =>
      level[Math.max(...lines.map((l) => level.indexOf(test(l))))]!;
    const doc = await this.rows(
      sql`select id from docs.release_versions where id=${o.receiver_version_id}`,
    );
    const values: Record<keyof typeof conditions, Result> = {
      A:
        !o.valid ||
        !(await this.actor(
          o.requester_org_id,
          o.requested_by,
          o,
          "agd.release.request",
        )) ||
        !(await this.actor(buyer, o.receiver_user_id, o))
          ? "no_cumple"
          : worst((l) => (l.case_id && !l.mandate_ok ? "no_cumple" : "cumple")),
      P: worst((l) =>
        l.exclusion ? "no_aplica" : level[l.permits ?? (l.regime_ok ? 0 : 2)]!,
      ),
      C: worst((l) =>
        l.exclusion
          ? "no_aplica"
          : !l.case_id
            ? "desconocido"
            : l.status === "aprobado" && l.regime_ok && l.exit_pass
              ? "cumple"
              : "no_cumple",
      ),
      J: lines.some((l) => l.held) ? "no_cumple" : "cumple",
      F: worst((l) => l.fiscal ?? "desconocido"),
      S: lines.every((l) => l.stock) ? "cumple" : "no_cumple",
      V: !doc.length
        ? "no_cumple"
        : worst(
            (l) => level[l.evidence ?? (l.case_id || l.exclusion ? 0 : 2)]!,
          ),
      R: authorize
        ? "cumple"
        : !o.auth
          ? "desconocido"
          : (await this.actor(org, o.authorized_by, o, "agd.release.authorize"))
            ? "cumple"
            : "no_cumple",
    };
    const waivers = await this.rows<{
      id: string;
      condition: "P" | "V";
      justification: string;
      approved_by: string | null;
      valid: boolean;
    }>(
      sql`select w.id,w.condition,w.justification,w.approved_by,v.id is not null valid from agd.release_waivers w left join docs.release_versions v on v.id=w.version_id where w.release_order_id=${o.id}`,
    );
    const { round } = await this.one<{ round: number }>(
      sql`select coalesce(max(round),0)+1 as round from agd.eligibility_checks where release_order_id=${o.id}`,
    );
    for (const key of Object.keys(conditions) as (keyof typeof conditions)[]) {
      const [title, role] = conditions[key];
      const message =
        values[key] === "no_cumple"
          ? {
              A: "Verifica vigencia del contrato, habilitación, mandato y membresías",
              P: "Permiso observado o vencido",
              C: "Verifica aprobación del expediente, régimen y saldo del pase de salida",
              J: "Hay una retención o prenda activa",
              F: "Hay un boletín sin pago confirmado, una multa o un hallazgo por resolver",
              S: "Saldo insuficiente, bloqueado o sin reserva",
              V: "Documento observado, sustituido o vencido",
              R: "La autorización dejó de ser válida",
            }[key]
          : title;
      const waiver = waivers.find(
        (w) =>
          w.condition === key &&
          w.approved_by &&
          w.valid &&
          values[key] === "desconocido",
      );
      if (waiver) values[key] = "no_aplica";
      const refs = lines.map((l) => ({
        custody: l.custody_id,
        case: l.case_id,
        exitPass: l.exit_pass,
        nonSubject: l.exclusion,
        justification: l.justification,
        waiver: waiver?.id,
        receiverVersion: o.receiver_version_id,
      }));
      await this
        .rows(sql`insert into agd.eligibility_checks(organization_id,counterparty_org_id,release_order_id,round,trigger,condition,result,code,message,refs,responsible_role)
values(${org},${buyer},${o.id},${round},${trigger},${key},${values[key]},${key + "_" + values[key]},${
        message +
        (waiver ? " · " + waiver.justification : "") +
        (key === "C" && values.C === "no_aplica"
          ? " · " +
            lines
              .map((l) => l.justification)
              .filter(Boolean)
              .join(", ")
          : "")
      },${JSON.stringify(refs)}::jsonb,${role})`);
    }
    const result = decision(values, !authorize && !o.auth);
    if (o.auth && result !== "autorizada") {
      const quarantine = await this.reservationQuarantined(o.auth);
      const blocked = await this.state(
        o,
        "bloqueada",
        quarantine
          ? "Se puso en cuarentena una unidad reservada."
          : "Falló la revalidación",
      );
      if (quarantine) await this.free(o);
      return blocked;
    }
    if (authorize && result === "autorizada") {
      const a = await this.one<{
        id: string;
        expires: string;
      }>(sql`insert into agd.release_authorizations(organization_id,counterparty_org_id,release_order_id,check_round,authorized_by,requested_by,valid_until)
values(${org},${buyer},${o.id},${round},${user},${o.requested_by},clock_timestamp()+make_interval(hours=>${o.release_validity_hours})) returning id,(valid_until+interval '72 hours')::text expires`);
      if (o.keep_until)
        await this.rows(
          sql`update wms.reservations set source_id=${a.id},expires_at=${a.expires} where source_type='salida' and status='activa' and source_id in(select id from agd.release_authorizations where release_order_id=${o.id} and revoked_at is not null)`,
        );
      else
        for (const l of lines)
          await this.inventory.reserve({
            lotId: l.lot_id,
            organizationId: org,
            depositorId: buyer,
            sourceId: a.id,
            sourceType: "salida",
            quantity: l.quantity,
            expiresAt: a.expires,
            userId: user,
          });
      await this.rows(
        sql`update agd.release_orders set keep_until=null where id=${o.id}`,
      );
      await this.emit(o, "release.authorized");
      return this.state(
        o,
        o.prepared_at ? "preparada" : "autorizada",
        "Autorización independiente",
      );
    }
    if (cmd?.kind === "prepare" && o.auth) {
      const b = cmd.body;
      await this.inventory.pick(o.auth, b.packages, b.weight, user);
      await this.rows(
        sql`update agd.release_orders set prepared_at=now(),vehicle_plate=${b.plate},driver_name=${b.driver},driver_national_id=${b.driverId},packages=${b.packages},weight_kg=${b.weight} where id=${o.id}`,
      );
      return this.state(o, "preparada", "Preparación verificada");
    }
    if (cmd?.kind === "deliver" && o.auth) {
      if (o.receiver_national_id !== cmd.body.receiverId)
        throw new AppError(422, "RECEIVER_MISMATCH");
      await this.one(
        sql`select id from agd.release_authorizations where id=${o.auth} and valid_until>clock_timestamp() and revoked_at is null`,
      );
      await this.inventory.dispatch(o.auth, user);
      for (const l of lines) {
        await changeCustody(this.db, l.custody_id, l.quantity, false);
        if (!l.exclusion)
          await this.customs.consume({
            custodyId: l.custody_id,
            passId: l.exit_pass!,
            releaseLineId: l.id,
            quantity: l.quantity,
            uom: l.uom_code,
          });
      }
      await this.rows(
        sql`update agd.release_lines set delivered_qty=quantity where release_order_id=${o.id}`,
      );
      await this
        .rows(sql`insert into agd.delivery_acts(organization_id,counterparty_org_id,code,release_order_id,authorization_id,final_round,delivered_by,received_by_name,received_by_national_id,seal_number,delivered_at)
values(${org},${buyer},${"ACT-" + o.code},${o.id},${o.auth},${round},${user},${o.receiver_name},${o.receiver_national_id},${cmd.body.seal ?? null},clock_timestamp())`);
      await this
        .rows(sql`insert into agd.gate_passes(organization_id,counterparty_org_id,code,release_order_id,vehicle_plate,driver_national_id,packages,seal_number,container_number,issued_at)
values(${org},${buyer},${"PAS-" + o.code},${o.id},${o.vehicle_plate},${o.driver_national_id},${o.packages},${cmd.body.seal ?? null},${cmd.body.container ?? null},clock_timestamp())`);
      await this.emit(o, "release.delivered");
      return this.state(o, "entregada", "Acta y pase emitidos");
    }
    return this.state(o, o.auth ? o.status : result, "Evaluación " + round);
  }

  exitControls(ctx: SessionContext) {
    if (ctx.orgKind !== "agd") throw new AppError(403, "FORBIDDEN");
    return this.db.run(ctx, async () =>
      s.exitControls.parse({
        passes: await this
          .rows(sql`select g.id,g.code,g.status,o.receiver_name receiver,g.vehicle_plate plate,o.driver_name driver,g.driver_national_id "driverId",g.packages,o.weight_kg::text weight,
g.seal_number seal,g.container_number container,g.issued_at::text "issuedAt",g.exited_at::text "exitedAt",g.observations,
(select string_agg(k.code||' · '||l.quantity::float8||' '||l.uom_code,', ') from agd.release_lines l join agd.custody_records k on k.id=l.custody_id where l.release_order_id=o.id) lines,
${customsGoods} customs,
(select coalesce(json_agg(json_build_object('number',x.number,'bill',b.number,'official',x.official_number,'valid',s.settled) order by x.number),'[]') from agd.release_lines l join customs.exit_pass_usages u on u.release_line_id=l.id and u.reversed_at is null
 join customs.exit_passes x on x.id=u.pass_id join customs.bills_of_lading b on b.id=x.bl_id join customs.duty_state s on s.declaration_id=x.declaration_id where l.release_order_id=o.id) "exitPasses",
(select json_build_object('gross',i.gross_kg::text,'tare',i.tare_kg::text,'net',i.net_kg::text,'weightOk',i.weight_ok,'scan',i.scan_reference,'finding',i.finding,'note',i.note,'by',i.recorded_name,'at',i.created_at) from agd.cini_inspections i where i.pass_id=g.id order by i.id desc limit 1) inspection,
(select json_build_object('result',x.result,'inconsistencies',x.inconsistencies,'by',x.recorded_name,'at',x.created_at,'resolution',x.resolution) from agd.exit_controls x where x.pass_id=g.id order by x.id desc limit 1) control
from agd.gate_passes g join agd.release_orders o on o.id=g.release_order_id join agd.deposit_contracts c on c.id=o.contract_id
where g.organization_id=core.current_org() and ${scope(ctx)} and (g.status in ('emitido','retenido','verificado') or g.exited_at>now()-interval '24 hours')
order by g.status='salido',g.id desc`),
      }),
    );
  }

  // Lo que cambió después de la entrega y ya no permite cruzar la puerta.
  private async barred(o: Order, lines: Line[]) {
    const [found] = await this.rows<{ held: boolean; unsettled: boolean }>(
      sql`select coalesce(bool_or(exists(select from customs.customs_holds h where h.case_id=u.case_id and h.lifted_at is null)),false) held,
coalesce(bool_or(not exists(select from customs.duty_state d where d.declaration_id=x.declaration_id and d.settled)),false) unsettled
from customs.exit_pass_usages u join customs.exit_passes x on x.id=u.pass_id join agd.release_lines l on l.id=u.release_line_id where l.release_order_id=${o.id} and u.reversed_at is null`,
    );
    return [
      ...(found?.held || lines.some((l) => l.held)
        ? ["Hay una retención activa sobre la mercancía"]
        : []),
      ...(found?.unsettled
        ? ["El pase de salida de aduana perdió vigencia"]
        : []),
    ];
  }

  // CINI, Resguardo y puerta, en ese orden, sobre un pase de una entrega ya hecha.
  private async gate(
    o: Order,
    g: Pass,
    lines: Line[],
    user: string,
    cmd: GateCommand,
  ) {
    const org = o.organization_id,
      buyer = o.counterparty_org_id;
    const move = (status: string, observations: string) =>
      this.rows(
        sql`update agd.gate_passes set status=${status},checked_by=${user},exited_at=case when ${status === "salido"} then clock_timestamp() end,observations=${observations},updated_at=now() where id=${g.id}`,
      );
    if (cmd.kind === "inspect") {
      if (g.status === "verificado") invalid();
      const b = cmd.body;
      const saved = await this.one<{ id: string; ok: boolean }>(
        sql`insert into agd.cini_inspections(organization_id,counterparty_org_id,pass_id,gross_kg,tare_kg,declared_kg,scan_reference,finding,note,recorded_by,recorded_name)
select ${org},${buyer},${g.id},${b.gross},${b.tare},${o.weight_kg},${b.scan},${b.finding},${b.note ?? null},id,full_name from core.users where id=${user} returning id,weight_ok and finding='sin_novedad' ok`,
      );
      return { id: saved.id, status: saved.ok ? "conforme" : "no conforme" };
    }
    if (cmd.kind === "control") {
      if (g.status !== "emitido") invalid();
      const b = cmd.body;
      const [cini] = await this.rows<{
        id: string;
        weight_ok: boolean;
        finding: string;
        accepted: boolean;
      }>(
        sql`select i.id,i.weight_ok,i.finding,exists(select from agd.exit_controls x where x.inspection_id=i.id and x.resolved_at is not null) accepted from agd.cini_inspections i where i.pass_id=${g.id} order by i.id desc limit 1`,
      );
      if (!cini && lines.some((l) => !l.exclusion))
        throw new AppError(
          422,
          "INVALID_STATE",
          "Falta el pesaje y el escaneo del CINI.",
        );
      const problems = await this.barred(o, lines);
      const compare = (
        name: string,
        expected: string | number | null,
        found?: string | number,
      ) => {
        if ((expected ?? "") !== (found ?? ""))
          problems.push(
            `${name}: el pase indica ${expected ?? "ninguno"} y se encontró ${found ?? "ninguno"}`,
          );
      };
      compare("Placa", g.plate, b.plate);
      compare("Conductor", g.driver, b.driverId);
      compare("Bultos", g.packages, b.packages);
      compare("Precinto", g.seal, b.seal);
      compare("Contenedor", g.container, b.container);
      if (cini && !cini.accepted) {
        if (!cini.weight_ok)
          problems.push("El peso del CINI difiere más del 3 % del declarado");
        if (cini.finding === "anomalia")
          problems.push("El escaneo del CINI muestra una anomalía");
      }
      // Exportación: el precinto debe ser el del Acta de Conformidad que abrió la cadena de custodia.
      const chain = await this.customs.custodyChain(o.id, g.id);
      if (chain && !chain.accepted && chain.seal !== (b.seal ?? ""))
        problems.push(
          `Cadena de custodia: el acta ${chain.number} indica el precinto ${chain.seal} y se encontró ${b.seal ?? "ninguno"}`,
        );
      if (b.other) problems.push(b.other);
      await this.one(
        sql`insert into agd.exit_controls(organization_id,counterparty_org_id,pass_id,inspection_id,vehicle_plate,driver_national_id,packages,seal_number,container_number,inconsistencies,recorded_by,recorded_name)
select ${org},${buyer},${g.id},${cini?.id ?? null}::uuid,${b.plate},${b.driverId},${b.packages},${b.seal ?? null},${b.container ?? null},array(select jsonb_array_elements_text(${JSON.stringify(problems)}::jsonb)),id,full_name from core.users where id=${user} returning id`,
      );
      const status = problems.length ? "retenido" : "verificado";
      await move(status, problems.join(" · ") || "Cotejo conforme");
      if (problems.length) await this.emit(o, "gate.held");
      else if (chain) await this.customs.closeChain(chain.id, user);
      return { id: g.id, status };
    }
    if (cmd.kind === "resolve") {
      if (g.status !== "retenido") invalid();
      const b = cmd.body;
      const [active] = await this.barred(o, lines);
      if (active)
        throw new AppError(
          409,
          "INVALID_STATE",
          active + ". Resuélvelo antes de liberar el vehículo.",
        );
      const [done] = await this.rows(
        sql`update agd.exit_controls set resolved_by=${user},resolved_at=now(),resolution=${b.reason},updated_at=now() where id=(select id from agd.exit_controls where pass_id=${g.id} order by id desc limit 1) and resolved_by is null and recorded_by<>${user} returning id`,
      );
      if (!done)
        throw new AppError(
          422,
          "SAME_PERSON",
          "Quien retuvo el vehículo no puede liberarlo.",
        );
      await this.rows(
        sql`update agd.gate_passes set vehicle_plate=${b.plate ?? g.plate},driver_national_id=${b.driverId ?? g.driver},seal_number=${b.seal ?? g.seal},container_number=${b.container ?? g.container} where id=${g.id}`,
      );
      await move("emitido", "Retención resuelta · " + b.reason);
      return { id: g.id, status: "emitido" };
    }
    if (g.status !== "verificado")
      throw new AppError(
        409,
        "INVALID_STATE",
        "El Resguardo todavía no verificó este vehículo.",
      );
    const problems = await this.barred(o, lines);
    if (cmd.body.plate !== g.plate)
      problems.push("La placa no es la del vehículo verificado");
    // Vuelve al Resguardo, que decide si lo retiene.
    if (problems.length) {
      await move("emitido", problems.join(" · "));
      await this.emit(o, "gate.returned");
      return { id: g.id, status: "emitido" };
    }
    await move("salido", "Cruce registrado");
    await this.emit(o, "gate.exited");
    return { id: g.id, status: "salido" };
  }

  async run(ctx: SessionContext, id: string, cmd: Command) {
    const result = await this.db.run(ctx, async () => {
      const target = gateKinds.has(cmd.kind)
        ? sql`o.id=(select release_order_id from agd.gate_passes where id=${id})`
        : cmd.kind === "approve"
          ? sql`o.id=(select release_order_id from agd.release_waivers where id=${id})`
          : sql`o.id=${id}`;
      const { order_id, owner } = await this.one<{
        order_id: string;
        owner: string;
      }>(
        sql`select o.id order_id,o.organization_id owner from agd.release_orders o join agd.deposit_contracts c on c.id=o.contract_id where ${target} and ${scope(ctx)}`,
      );
      if (owner !== ctx.orgId && !["cancel", "evaluate"].includes(cmd.kind))
        throw new AppError(403, "NOT_RECORD_OWNER");
      const user = ctx.userId;
      await this.audit.record(ctx, {
        action: "agd.release." + cmd.kind,
        entityType: "release_order",
        entityId: order_id,
        result: "ok",
      });
      return this.db.withOrganization(owner, "salida", async () => {
        const o = await this.lock(order_id);
        const parties = sql`${owner},${o.counterparty_org_id}`;
        if (
          ["authorize", "approve", "waiver"].includes(cmd.kind) &&
          (await this.actor(
            o.counterparty_org_id,
            user,
            o,
            "agd.release.request",
          ))
        )
          throw new AppError(403, "NOT_RECORD_OWNER");
        if (cmd.kind === "deliver" && o.status === "entregada")
          return { id: o.id, status: o.status };
        if (gateKinds.has(cmd.kind) || cmd.kind === "revert") {
          if (o.status !== "entregada") invalid();
          const lines = await this.lines(o);
          const g = await this.one<Pass>(
            sql`select id,status,vehicle_plate plate,driver_national_id driver,packages,seal_number seal,container_number container from agd.gate_passes where release_order_id=${o.id} for update`,
          );
          if (!["emitido", "retenido", "verificado"].includes(g.status))
            invalid();
          if (
            cmd.kind === "inspect" ||
            cmd.kind === "control" ||
            cmd.kind === "resolve" ||
            cmd.kind === "exit"
          )
            return this.gate(o, g, lines, user, cmd);
          if (cmd.kind === "revert") {
            const act = await this.one<{
              id: string;
              delivered_by: string;
              authorization_id: string;
            }>(
              sql`select id,delivered_by,authorization_id from agd.delivery_acts where release_order_id=${o.id}`,
            );
            if (act.delivered_by === user)
              throw new AppError(422, "SAME_PERSON");
            await this.inventory.returnDispatch(
              act.authorization_id,
              user,
              cmd.body.reason,
            );
            for (const l of lines) {
              await changeCustody(this.db, l.custody_id, l.quantity, true);
              await this.customs.revert(l.id);
            }
            await this.rows(
              sql`insert into agd.delivery_reversals(organization_id,counterparty_org_id,delivery_act_id,delivered_by,reversed_by,reason) values(${parties},${act.id},${act.delivered_by},${user},${cmd.body.reason})`,
            );
            await this.rows(
              sql`update agd.gate_passes set status='anulado' where id=${g.id}`,
            );
            await this.emit(o, "release.reverted");
            return this.state(o, "revertida", cmd.body.reason);
          }
        }
        if (["entregada", "anulada", "revertida"].includes(o.status)) invalid();
        if (cmd.kind === "cancel")
          return this.state(o, "anulada", cmd.body.reason);
        if (cmd.kind === "authorize") {
          if (user === o.requested_by) throw new AppError(422, "SAME_PERSON");
          if (o.status !== "elegible") invalid();
        }
        if (
          (cmd.kind === "prepare" && o.status !== "autorizada") ||
          (cmd.kind === "deliver" && o.status !== "preparada")
        )
          invalid();
        if (cmd.kind === "waiver" || cmd.kind === "approve") {
          if (o.auth) invalid();
          if (cmd.kind === "approve" && user === o.requested_by)
            throw new AppError(422, "SAME_PERSON");
          await this.evaluate(o, "manual", user);
          const condition =
            cmd.kind === "waiver"
              ? cmd.body.condition
              : (
                  await this.one<{ condition: string }>(
                    sql`select condition from agd.release_waivers where id=${id}`,
                  )
                ).condition;
          const last = await this.one<{ result: string }>(
            sql`select result from agd.eligibility_checks where release_order_id=${o.id} and condition=${condition} order by round desc limit 1`,
          );
          if (last.result !== "desconocido")
            throw new AppError(422, "INVALID_STATE");
          if (cmd.kind === "waiver") {
            const b = cmd.body;
            const doc = await this.evidence(b.versionId, owner, o.id);
            const w = await this
              .one(sql`insert into agd.release_waivers(organization_id,counterparty_org_id,release_order_id,condition,justification,document_id,version_id,requested_by)
values(${parties},${o.id},${condition},${b.reason},${doc},${b.versionId},${user}) returning id`);
            return { id: w.id, status: "pendiente" };
          }
          if (
            !(
              await this.rows(
                sql`update agd.release_waivers set approved_by=${user} where id=${id} and requested_by<>${user} and approved_by is null and version_id in(select id from docs.release_versions) returning id`,
              )
            ).length
          )
            throw new AppError(422, "INVALID_STATE");
        }
        return this.evaluate(
          o,
          cmd.kind === "authorize"
            ? "autorizacion"
            : cmd.kind === "deliver"
              ? "entrega"
              : "manual",
          user,
          cmd,
        );
      });
    });
    if (cmd.kind === "exit" && result.status !== "salido")
      throw new AppError(
        409,
        "INVALID_STATE",
        "No puede salir. El vehículo vuelve al control del Resguardo.",
      );
    if (
      ["prepare", "deliver", "authorize"].includes(cmd.kind) &&
      ["bloqueada", "pendiente", "vencida"].includes(result.status)
    )
      throw new AppError(
        409,
        "INVALID_STATE",
        "Salida " + result.status + ". Consulta las condiciones.",
      );
    return result;
  }
  async refresh(event = false, owner?: string) {
    const orgs = await this.db.withMode("worker", "trabajo_programado", () =>
      this.rows(
        sql`select id from core.organizations where kind='agd' and (${owner ?? null}::uuid is null or id=${owner ?? null}) order by id`,
      ),
    );
    for (const org of orgs)
      await this.db.withOrganization(org.id, "salida", async () => {
        for (const item of await this.rows(
          sql`select id from agd.release_orders where organization_id=core.current_org() and status not in ('entregada','revertida','anulada') order by id for update skip locked`,
        )) {
          const o = await this.lock(item.id);
          if (o.keep_until && new Date(o.keep_until).getTime() <= Date.now())
            await this.free(o);
          if (!event && o.active) continue;
          if (o.auth || (event && o.status !== "vencida"))
            await this.evaluate(o, "evento", o.requested_by);
        }
      });
  }
}
