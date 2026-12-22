import { assertCompetency } from "../../lms/index.js";
import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { agenda, type Command } from "@repo/contracts/tos/plan";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import { MessageService, type Call } from "../../messaging/index.js";
import type { SessionContext } from "../../../platform/http/request-context.js";

const eligible = sql`r.active and r.kind='terminal' and exists(select from core.org_authorizations a join docs.release_versions v on v.id=a.document_version_id and v.document_id=a.document_id where a.organization_id=r.organization_id and a.recinto_id=r.id and a.status='vigente' and a.reviewed_by is not null and (now() at time zone r.timezone)::date between a.valid_from and coalesce(a.valid_until,'infinity'::date))`;
export function scope(ctx: SessionContext, admin: boolean) {
  if (ctx.orgKind !== "terminal" || !ctx.orgId || (!admin && !ctx.recintoId))
    throw new AppError(
      403,
      "FORBIDDEN",
      "Selecciona el perfil de terminal correspondiente.",
    );
  return sql`r.organization_id=core.current_org() and (${ctx.recintoId ?? null}::uuid is null or r.id=${ctx.recintoId ?? null}) and ${eligible}`;
}
const operators = sql`select distinct u.id,u.full_name title,m.recinto_id from core.users u join core.memberships m on m.user_id=u.id join core.roles a on a.id=m.role_id where m.organization_id=core.current_org() and m.status='activa' and u.status='activo' and a.code='tos_patio' and (m.valid_until is null or m.valid_until>now())`;
@Injectable()
export class PlanService extends CommandQueries {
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
      return agenda.parse({
        sites: await this.rows(
          sql`select r.id,r.name title,t.id parent,t.teu_capacity||' TEU' detail from core.recintos r left join tos.terminals t on t.recinto_id=r.id where ${filter}`,
        ),
        announcements: admin
          ? []
          : await this.rows(
              sql`select m.id,m.title||case when m.function='sustitucion' then ' · cambio' else '' end as title,d.trade_name||' · IMO '||(m.data->>'imo')||' · '||(m.data->>'length')||' m / '||(m.data->>'draft')||' m' as detail,m.status,m.data->>'eta' as start,m.data->>'etd' as finish from ops.messages m join core.organization_directory d on d.id=m.organization_id where m.counterparty_org_id=core.current_org() and m.type='CALINF' and m.status='entregado' order by m.id`,
            ),
        calls: await this.rows(
          sql`select c.id,c.code||' · '||v.name||' / '||c.voyage title,t.name||' · IMO '||v.imo_number||' · '||v.length_m||' m / '||v.draft_m||' m' detail,c.status,c.eta::text start,c.etd::text finish from tos.vessel_calls c join tos.vessels v on v.id=c.vessel_id join tos.terminals t on t.id=c.terminal_id where t.id in (${sites}) order by c.eta`,
        ),
        berths: await this.rows(
          sql`select b.id,t.name||' · '||b.code title,b.length_m||' m / '||b.draft_m||' m' detail from tos.berths b join tos.terminals t on t.id=b.terminal_id where t.id in (${sites}) and b.active order by b.code`,
        ),
        plans: await this.rows(
          sql`select p.id,p.berth_id parent,c.code||' · '||v.name||' · v'||p.version_no title,p.status,lower(p.period)::text start,upper(p.period)::text finish from tos.berth_plans p join tos.vessel_calls c on c.id=p.vessel_call_id join tos.vessels v on v.id=c.vessel_id where c.terminal_id in (${sites}) order by lower(p.period)`,
        ),
        equipment: admin
          ? []
          : await this.rows(
              sql`select e.id,e.code||' · '||e.kind title,e.status,i.result detail,i.valid_until::text finish from tos.equipment e left join lateral(select * from tos.equipment_inspections where equipment_id=e.id order by inspected_at desc limit 1)i on true where e.terminal_id in (${sites})`,
            ),
        operators: await this.rows(
          sql`select distinct id,title from (${operators}) u where recinto_id in (select r.id from core.recintos r where ${filter})`,
        ),
        documents: await this.rows(
          sql`select v.id,d.title||coalesce(' · '||q.kind,'') title,d.type_code detail,q.operator_id parent from docs.release_versions v join docs.documents d on d.id=v.document_id left join tos.qualifications q on q.version_id=v.id where d.organization_id=core.current_org() and d.type_code in ('AGD-TOS-DOC-INF-010','AGD-LMS-DOC-INF-014')`,
        ),
        jobs: admin
          ? []
          : await this.rows(
              sql`select j.id,c.code||' · '||e.code||' · '||j.kind title,u.full_name detail,j.status,lower(j.period)::text start,upper(j.period)::text finish from tos.equipment_jobs j join tos.equipment e on e.id=j.equipment_id join core.users u on u.id=j.operator_id join tos.vessel_calls c on c.id=j.vessel_call_id where e.terminal_id in (${sites}) order by lower(j.period)`,
            ),
      });
    });
  }
  async run(ctx: SessionContext, cmd: Command) {
    const filter = scope(ctx, cmd.kind === "approve" || cmd.kind === "qualify");
    try {
      return await this.db.run(ctx, async () => {
        const result = await this.command(ctx, cmd, filter);
        await this.audit.record(ctx, {
          action: "tos." + cmd.kind,
          entityType: "tos_plan",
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
          "Código repetido o recurso ocupado durante esa franja.",
        );
      if (code === "23514")
        throw new AppError(
          422,
          "INVALID_STATE",
          "Verifica fechas y dimensiones.",
        );
      throw e;
    }
  }
  private async command(
    ctx: SessionContext,
    cmd: Command,
    filter: ReturnType<typeof scope>,
  ) {
    const { kind, body: b, id } = cmd,
      user = ctx.userId;
    if (kind === "qualify")
      return this.one(
        sql`insert into tos.qualifications(organization_id,operator_id,kind,version_id,created_by) select distinct core.current_org(),u.id,${b.kind}::text,v.id,${user}::uuid from (${operators}) u join core.recintos r on r.id=u.recinto_id join docs.documents d on d.organization_id=r.organization_id join docs.release_versions v on v.document_id=d.id where ${filter} and u.id=${b.operatorId} and v.id=${b.versionId} and d.type_code='AGD-LMS-DOC-INF-014' returning id,'vinculada' status`,
        "Selecciona una constancia aprobada y un operador del recinto.",
      );
    if (kind === "site")
      return this.one(
        sql`insert into tos.terminals(organization_id,recinto_id,name,teu_capacity,created_by) select core.current_org(),r.id,r.name,${b.capacity},${user} from core.recintos r where ${filter} returning id,'configurada' status`,
        "Se requiere habilitación vigente del recinto.",
      );
    const site = await this.one(
      sql`select t.id from tos.terminals t join core.recintos r on r.id=t.recinto_id where ${filter} and (${kind !== "approve"} or exists(select from tos.berth_plans p join tos.vessel_calls c on c.id=p.vessel_call_id where p.id=${id || null} and c.terminal_id=t.id)) for update of t`,
      "Terminal sin configurar, sin habilitación vigente o fuera del perfil.",
    );
    const t = site.id;
    switch (kind) {
      case "berth":
        return this.one(
          sql`insert into tos.berths(organization_id,terminal_id,code,length_m,draft_m,created_by) values(core.current_org(),${t},${b.code},${b.length},${b.draft},${user}) returning id,'activo' status`,
        );
      case "announcement":
        return this.announcement(ctx, t, id);
      case "plan":
      case "approve": {
        const p =
          kind === "plan"
            ? await this.one(
                sql`insert into tos.berth_plans(organization_id,vessel_call_id,berth_id,version_no,period,created_by)
select core.current_org(),c.id,m.id,1+coalesce((select max(version_no) from tos.berth_plans where vessel_call_id=c.id),0),tstzrange(${b.from},${b.until},'[)'),${user}
from tos.vessel_calls c join tos.vessels v on v.id=c.vessel_id join tos.berths m on m.terminal_id=c.terminal_id and m.active and m.id=${b.berthId}
where c.terminal_id=${t} and c.id=${id} and c.status in ('anunciada','planificada') and c.eta<=${b.from} and c.etd>=${b.until} and v.length_m<=m.length_m and v.draft_m<=m.draft_m returning id,status`,
                "Revisa la eslora, el calado y el intervalo de la escala.",
              )
            : await this.one(
                sql`select p.id,p.status from tos.berth_plans p join tos.vessel_calls c on c.id=p.vessel_call_id where p.id=${id} and c.status in ('anunciada','planificada') and p.status='propuesto' and p.created_by<>${user} and c.terminal_id=${t}`,
                "Debe aprobar otra persona y la propuesta debe seguir vigente.",
              );
        const [conflict] = await this.rows<{ name: string }>(
          sql`select v.name from tos.berth_plans p join tos.berth_plans q on q.berth_id=p.berth_id and q.period && p.period and q.status='aprobado' and q.vessel_call_id<>p.vessel_call_id join tos.vessel_calls c on c.id=q.vessel_call_id join tos.vessels v on v.id=c.vessel_id where p.id=${p.id}`,
        );
        if (conflict)
          throw new AppError(
            409,
            "BERTH_CONFLICT",
            "Muelle ocupado por " + conflict.name,
          );
        if (kind === "plan") return p;
        const call = await this.one(
          sql`update tos.vessel_calls set status='planificada' where id=(select vessel_call_id from tos.berth_plans where id=${id}) returning id`,
        );
        await this.invalidate(call.id, id);
        return this.one(
          sql`update tos.berth_plans set status='aprobado',approved_by=${user} where id=${id} returning id,status`,
        );
      }

      case "equipment":
        return this.one(
          sql`insert into tos.equipment(organization_id,terminal_id,code,kind,created_by) values(core.current_org(),${t},${b.code},${b.kind},${user}) returning id,status`,
        );
      case "inspect": {
        const inspection = await this.one(
          sql`insert into tos.equipment_inspections(organization_id,equipment_id,result,findings,inspected_by,inspected_at,valid_until,document_id,version_id,created_by)
select core.current_org(),e.id,${b.result},${b.findings},${user},clock_timestamp(),${b.until},d.id,v.id,${user} from tos.equipment e join docs.documents d on d.organization_id=e.organization_id join docs.release_versions v on v.document_id=d.id join docs.document_versions a on a.id=v.id where e.id=${id} and e.terminal_id=${t} and v.id=${b.versionId} and d.type_code='AGD-TOS-DOC-INF-010' and a.valid_until>=(${b.until}::timestamptz at time zone 'America/Caracas')::date returning id,result status`,
          "Se requiere una inspección aprobada que cubra la vigencia indicada.",
        );
        await this.rows(
          sql`update tos.equipment set status=${b.result === "apto" ? "operativo" : "fuera_servicio"} where id=${id}`,
        );
        await this.rows(
          sql`update tos.equipment_jobs set status='cancelado' where equipment_id=${id} and status='programado' and (${b.result === "no_apto"} or upper(period)>${b.until})`,
        );
        return inspection;
      }
      case "job": {
        await assertCompetency(this, b.operatorId, "tos.job.manage");
        const [equipment] = await this.rows<{ kind: string }>(
          sql`select e.kind from tos.equipment e join lateral(select * from tos.equipment_inspections where equipment_id=e.id order by inspected_at desc limit 1)i on true join docs.release_versions v on v.id=i.version_id where e.id=${b.equipmentId} and e.terminal_id=${t} and e.status='operativo' and i.result='apto' and i.valid_until>=${b.until} and i.valid_until>now()`,
        );
        if (!equipment)
          throw new AppError(
            422,
            "EQUIPMENT_UNAVAILABLE",
            "El equipo necesita una inspección apta para todo el turno.",
          );
        const [operator] = await this.rows(
          sql`select u.id from (${operators}) u join docs.documents d on d.organization_id=core.current_org() join docs.release_versions v on v.document_id=d.id join docs.document_versions a on a.id=v.id where u.id=${b.operatorId} and u.recinto_id=${ctx.recintoId!} and v.id=${b.credentialId} and d.type_code='AGD-LMS-DOC-INF-014' and exists(select from tos.qualifications q where q.operator_id=u.id and q.version_id=v.id and q.kind=${equipment.kind}) and a.valid_until>=(${b.until}::timestamptz at time zone 'America/Caracas')::date`,
        );
        if (!operator)
          throw new AppError(
            422,
            "COMPETENCY_REQUIRED",
            "Se requiere una constancia vigente del operador para ese tipo de equipo.",
          );
        return this.one(
          sql`insert into tos.equipment_jobs(organization_id,vessel_call_id,equipment_id,operator_id,credential_id,period,kind,created_by)
select core.current_org(),c.id,${b.equipmentId},${b.operatorId},${b.credentialId},tstzrange(${b.from},${b.until},'[)'),${b.kind},${user} from tos.vessel_calls c join tos.berth_plans p on p.vessel_call_id=c.id and p.status='aprobado' where c.id=${b.callId} and c.terminal_id=${t} and p.period @> tstzrange(${b.from},${b.until},'[)') and ${b.from}::timestamptz>=now() returning id,status`,
          "El trabajo debe quedar dentro del plan aprobado y comenzar en el futuro.",
        );
      }
    }
  }
  /** La escala nace del CALINF. Un CALINF nuevo del mismo viaje actualiza la escala que ya existe. */
  private async announcement(ctx: SessionContext, t: string, id: string) {
    const user = ctx.userId;
    const message = await this.messages.incoming(id, "CALINF");
    const b = message.data as unknown as Call;
    const [call] = await this.rows<{
      id: string;
      status: string;
      changed: boolean;
    }>(
      sql`select c.id,c.status,(c.eta,c.etd,v.length_m,v.draft_m) is distinct from (${b.eta}::timestamptz,${b.etd}::timestamptz,${b.length}::numeric,${b.draft}::numeric) as changed
from tos.vessel_calls c join tos.vessels v on v.id=c.vessel_id join ops.messages m on m.id=c.announcement_id where c.terminal_id=${t} and c.carrier_org_id=${message.owner} and m.thread=${message.thread} for update of c`,
    );
    if (call && !["anunciada", "planificada"].includes(call.status))
      throw new AppError(
        422,
        "INVALID_STATE",
        "El buque ya atracó: la escala no admite cambios.",
      );
    const vessel = await this.one(
      sql`insert into tos.vessels as v(organization_id,imo_number,name,flag,length_m,draft_m,created_by) values(core.current_org(),${b.imo},${b.name},${b.flag},${b.length},${b.draft},${user})
on conflict(organization_id,imo_number) do update set name=excluded.name,flag=excluded.flag,length_m=excluded.length_m,draft_m=excluded.draft_m returning id`,
    );
    const saved = call
      ? await this.one(
          sql`update tos.vessel_calls set eta=${b.eta},etd=${b.etd},announcement_id=${id},manifest_id=${b.manifestId},status=case when ${call.changed} then 'anunciada' else status end where id=${call.id} returning id,status`,
        )
      : await this.one(
          sql`insert into tos.vessel_calls(organization_id,terminal_id,code,vessel_id,voyage,eta,etd,announcement_id,carrier_org_id,manifest_id,created_by) values(core.current_org(),${t},'ESC-'||upper(right(uuidv7()::text,8)),${vessel.id},${b.voyage},${b.eta},${b.etd},${id},${message.owner},${b.manifestId},${user}) returning id,status`,
        );
    if (call?.changed) {
      await this.invalidate(call.id);
      await this.events.emit({
        organizationId: ctx.orgId!,
        name: "tos.call.rescheduled",
        aggregateType: "vessel_call",
        aggregateId: call.id,
        version: 1,
        payload: {
          id: call.id,
          recintoId: ctx.recintoId,
          eta: b.eta,
          etd: b.etd,
        },
      });
    }
    await this.messages.reply(ctx, message, true);
    return saved;
  }
  private async invalidate(call: string, keep?: string) {
    await this.rows(
      sql`update tos.berth_plans set status='reemplazado' where vessel_call_id=${call} and id is distinct from ${keep ?? null}::uuid and status<>'reemplazado'`,
    );
    await this.rows(
      sql`update tos.equipment_jobs set status='cancelado' where vessel_call_id=${call} and status='programado'`,
    );
  }
}
