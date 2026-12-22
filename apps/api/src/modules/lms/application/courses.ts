import type { z } from "zod";
import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import {
  studio,
  catalog,
  learning,
  progressResult,
  type progress,
  type Command,
} from "@repo/contracts/lms/courses";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { routes } from "./catalog.js";

const fields = sql`c.title,c.slug,c.code,c.category,c.modality,v.id,v.version_no version,v.instructor,v.objectives,v.requirements,v.hours::float8 hours,v.pass_score::float8 "passScore",v.requires_practical practical`;
const source = sql`from lms.course_versions v join lms.courses c on c.id=v.course_id`;
const lessons = sql`coalesce((select jsonb_agg(jsonb_build_object('title',title,'kind',kind,'minutes',minutes,'rights',rights_note,'body',body) order by position) from lms.lessons where course_version_id=v.id),'[]') lessons`;
const today = sql`(now() at time zone 'America/Caracas')::date`;
const groups = sql`coalesce((select jsonb_agg(jsonb_build_object('id',id,'code',code,'start',starts_on,'end',ends_on,'capacity',capacity,'enrolled',enrolled,'listing',(select l.slug from market.listings l where l.id=lms.cohorts.listing_id and l.status='publicada' and l.is_public)) order by starts_on) from lms.cohorts where course_version_id=v.id and ends_on>=${today}),'[]') groups`;
const students = sql`select distinct u.id,u.full_name name from core.memberships m join core.users u on u.id=m.user_id join core.roles r on r.id=m.role_id where m.organization_id=core.current_org() and m.status='activa' and (m.valid_until is null or m.valid_until>now()) and r.code='alumno' and u.status='activo'`;
const learningFields = sql`
coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'title',l.title,'kind',l.kind,'minutes',l.minutes,'rights',l.rights_note,'body',l.body,'seconds',coalesce(p.seconds,0),'completed',p.completed_at is not null) order by l.position)
from lms.lessons l left join lms.learning_progress p on p.lesson_id=l.id and p.enrollment_id=e.id where l.course_version_id=v.id and e.status<>'solicitada'),'[]') lessons,
(select p.lesson_id from lms.learning_progress p where p.enrollment_id=e.id and p.completed_at is null order by p.updated_at desc limit 1) resume`;
export const ready = sql`e.status='activa' and exists(select from lms.lessons where course_version_id=e.course_version_id)
and not exists(select from lms.lessons l where l.course_version_id=e.course_version_id and not exists(select from lms.learning_progress p where p.enrollment_id=e.id and p.lesson_id=l.id and p.completed_at is not null))`;
const linkedListings = sql`select l.id,l.title from market.listings l join market.catalog_items i on i.id=l.catalog_item_id
where l.organization_id=core.current_org() and l.status='publicada' and l.mode='tarifa' and i.kind='curso' and i.executor='lms'
and not exists(select from lms.cohorts where listing_id=l.id)
and not exists(select from market.order_items o where o.listing_id=l.id and o.executor='lms')`;
function check(ctx: SessionContext) {
  if (!ctx.orgId || ctx.orgKind !== "academia")
    throw new AppError(403, "FORBIDDEN");
}
function invalid(message: string): never {
  throw new AppError(422, "INVALID_STATE", message);
}
@Injectable()
export class Courses extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
  ) {
    super(db);
  }
  catalog() {
    return this.db.run({ mode: "public" }, async () =>
      catalog.parse(
        await this.rows(
          sql`select ${fields},v.program,d.trade_name academy,${groups} ${source} join core.organization_directory d on d.id=c.organization_id where v.is_public and c.is_public order by c.title`,
        ),
      ),
    );
  }
  learning(ctx: SessionContext) {
    return this.db.run(ctx, async () =>
      learning.parse(
        await this.rows(
          sql`select ${fields},g.code cohort,e.id "enrollmentId",e.status,${ready} ready,${learningFields} ${source} join lms.enrollments e on e.course_version_id=v.id join lms.cohorts g on g.id=e.cohort_id where e.user_id=core.current_user_id() and e.status in ('activa','completada','solicitada','no_aprobada') order by e.created_at desc`,
        ),
      ),
    );
  }
  progress(ctx: SessionContext, id: string, input: z.output<typeof progress>) {
    return this.db.run(ctx, async () => {
      const item = await this.one<{
        seconds: number;
        completed: boolean;
      }>(sql`insert into lms.learning_progress as p(organization_id,created_by,course_version_id,enrollment_id,lesson_id,seconds,completed_at)
 select e.organization_id,e.user_id,e.course_version_id,e.id,l.id,least(${input.seconds}::int,l.minutes*60),case when ${input.completed} then clock_timestamp() end
 from lms.enrollments e join lms.lessons l on l.course_version_id=e.course_version_id
 where e.id=${id} and e.user_id=core.current_user_id() and e.status='activa' and l.id=${input.lessonId}
 on conflict(enrollment_id,lesson_id) do update set seconds=greatest(p.seconds,excluded.seconds),completed_at=coalesce(p.completed_at,excluded.completed_at),updated_at=clock_timestamp(),row_version=p.row_version+1
 returning seconds,completed_at is not null completed`);
      const result = await this.one<{ ready: boolean }>(
        sql`select ${ready} ready from lms.enrollments e where e.id=${id} and e.user_id=core.current_user_id()`,
      );
      return progressResult.parse({ ...item, ...result });
    });
  }
  studio(ctx: SessionContext, review: boolean) {
    check(ctx);
    return this.db.run(ctx, async () =>
      studio.parse({
        listings: review
          ? await this.rows(sql`${linkedListings} order by l.title`)
          : [],
        tracking: await this
          .rows(sql`select e.id,g.code cohort,c.title course,v.version_no version,coalesce(u.full_name,e.agreement) student,e.status,
 (select count(*)::int from lms.lessons where course_version_id=v.id) total,
 (select count(*)::int from lms.learning_progress where enrollment_id=e.id and completed_at is not null) completed,
 (select coalesce(sum(seconds),0)::int from lms.learning_progress where enrollment_id=e.id) seconds,${ready} ready
 ${source} join lms.enrollments e on e.course_version_id=v.id join lms.cohorts g on g.id=e.cohort_id left join core.users u on u.id=e.user_id
 where e.organization_id=core.current_org() and e.status<>'cancelada' and (${review} or v.authored_by=core.current_user_id()) order by g.code,e.created_at`),
        versions: await this
          .rows(sql`select ${fields},v.course_id "courseId",v.competencies,v.validity_months "validityMonths",v.max_attempts "maxAttempts",v.time_limit_minutes minutes,v.status,v.authored_by=core.current_user_id() mine,${lessons},${groups},
 coalesce((select title from lms.assessments where course_version_id=v.id and kind='teorica'),'') theory,
 coalesce((select title from lms.assessments where course_version_id=v.id and kind='practica'),'') practice,
 coalesce((select rubric from lms.assessments where course_version_id=v.id and kind='practica'),'') rubric
 ${source} where v.organization_id=core.current_org() order by c.created_at desc,v.version_no desc`),
        students: review ? await this.rows(sql`${students} order by name`) : [],
        routes: await this.rows(
          sql`select r.code,r.title,jsonb_agg(c.code order by rc.position) courses from lms.learning_routes r join lms.route_courses rc on rc.route_id=r.id join lms.courses c on c.id=rc.course_id where r.organization_id=core.current_org() group by r.id order by r.code`,
        ),
      }),
    );
  }
  async run(ctx: SessionContext, cmd: Command) {
    check(ctx);
    try {
      return await this.db.run(ctx, async () => {
        const item = await this.execute(cmd);
        await this.audit.record(ctx, {
          action: "lms." + cmd.kind,
          entityType:
            cmd.kind === "enroll" || cmd.kind === "activate"
              ? "enrollment"
              : cmd.kind === "cohort"
                ? "cohort"
                : cmd.kind === "bootstrap"
                  ? "learning_route"
                  : "course_version",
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
          "Ya existe el código, enlace, borrador o matrícula.",
        );
      throw e;
    }
  }
  private async create(
    course: Extract<Command, { kind: "create" }>["body"],
    hours = 1,
  ) {
    const c = await this.one(
      sql`insert into lms.courses(organization_id,created_by,code,slug,title,category,modality) values(core.current_org(),core.current_user_id(),${course.code},${course.slug},${course.title},${course.category},${course.modality}) returning id`,
    );
    const version = await this.one(
      sql`insert into lms.course_versions(organization_id,created_by,course_id,authored_by,version_no,objectives,requirements,instructor,hours,pass_score,requires_practical) values(core.current_org(),core.current_user_id(),${c.id},core.current_user_id(),1,'','','',${hours},70,false) returning id,status`,
    );
    return { courseId: c.id, version };
  }
  private async execute(cmd: Command) {
    const id = cmd.id;
    switch (cmd.kind) {
      case "create":
        return (await this.create(cmd.body)).version;
      case "bootstrap": {
        let first = "";
        for (const [index, route] of routes.entries()) {
          const r = await this.one(
            sql`insert into lms.learning_routes(organization_id,created_by,code,title) values(core.current_org(),core.current_user_id(),${"R0" + (index + 1)},${route.title}) returning id`,
          );
          first ||= r.id;
          for (const [pos, [code, title, hours]] of route.courses.entries()) {
            const { courseId } = await this.create(
              {
                code,
                title,
                slug: code.toLowerCase() + "-" + r.id,
                category: route.title,
                modality: "virtual",
              },
              hours,
            );
            await this.rows(
              sql`insert into lms.route_courses(organization_id,created_by,course_id,route_id,position) values(core.current_org(),core.current_user_id(),${courseId},${r.id},${pos + 1})`,
            );
          }
        }
        return { id: first, status: "borrador" };
      }
      case "activate": {
        const order = await this.one(
          sql`select s.id from market.seller_orders s join lms.enrollments e on e.seller_order_id=s.id where e.id=${id} and e.organization_id=core.current_org() and s.organization_id=core.current_org() and s.status<>'cancelado' for update of s`,
        );
        return this.one(
          sql`update lms.enrollments e set status='activa',updated_at=clock_timestamp(),row_version=e.row_version+1 from lms.cohorts g where e.id=${id} and e.seller_order_id=${order.id} and g.id=e.cohort_id and g.ends_on>=${today} and e.status='solicitada' returning e.id,e.status`,
          "La matrícula ya se procesó o la cohorte terminó.",
        );
      }
      case "cohort": {
        const b = cmd.body;
        await this.one(
          sql`select id from lms.course_versions where id=${b.versionId} and organization_id=core.current_org() and status='publicada' and ${b.end}::date>=${today} for share`,
          "Selecciona una versión publicada y un período vigente o futuro.",
        );
        if (b.listingId)
          await this.one(
            sql`${linkedListings} and l.id=${b.listingId} for share of l`,
            "Selecciona una oferta de curso publicada, con tarifa y sin cohorte.",
          );
        return this.one(
          sql`insert into lms.cohorts(listing_id,organization_id,created_by,course_version_id,code,starts_on,ends_on,capacity,enrolled,is_public) values(${b.listingId ?? null},core.current_org(),core.current_user_id(),${b.versionId},${b.code},${b.start},${b.end},${b.capacity},0,true) returning id,'abierta' status`,
        );
      }
      case "enroll": {
        const b = cmd.body;
        await this.one(
          sql`select id from (${students}) s where id=${b.userId}`,
          "Selecciona un alumno activo de la academia.",
        );
        await this.one(
          sql`select v.id from lms.course_versions v join lms.cohorts g on g.course_version_id=v.id where g.id=${b.cohortId} and v.organization_id=core.current_org() and v.status='publicada' for share of v`,
          "La cohorte no admite nuevas matrículas.",
        );
        const [g] = await this.rows(
          sql`update lms.cohorts set enrolled=enrolled+1 where id=${b.cohortId} and organization_id=core.current_org() and ends_on>=${today} and enrolled<capacity returning course_version_id id`,
        );
        if (!g)
          throw new AppError(
            409,
            "CONFLICT",
            "La cohorte terminó o se agotaron los cupos.",
          );
        if (
          (
            await this.rows(
              sql`select 1 from lms.pending_seats where cohort_id=${b.cohortId} and user_id=${b.userId}`,
            )
          ).length
        )
          invalid("Ya hay una compra de formación para ese alumno.");
        return this.one(
          sql`insert into lms.enrollments(organization_id,created_by,course_version_id,cohort_id,user_id,agreement,status) values(core.current_org(),core.current_user_id(),${g.id},${b.cohortId},${b.userId},${b.agreement},'activa') returning id,status`,
        );
      }
      case "clone": {
        await this.one(
          sql`select id from lms.courses where id=${id} and organization_id=core.current_org() for update`,
        );
        const prev = await this.one(
          sql`select id,status from lms.course_versions where course_id=${id} order by version_no desc limit 1`,
        );
        if (!["publicada", "retirada"].includes(prev.status))
          invalid("Completa la versión pendiente.");
        const copy = await this
          .one(sql`insert into lms.course_versions(organization_id,created_by,course_id,authored_by,version_no,objectives,requirements,instructor,hours,pass_score,requires_practical,program,max_attempts,time_limit_minutes,validity_months,competencies)
 select organization_id,core.current_user_id(),course_id,core.current_user_id(),version_no+1,objectives,requirements,instructor,hours,pass_score,requires_practical,program,max_attempts,time_limit_minutes,validity_months,competencies from lms.course_versions where id=${prev.id} returning id,status`);
        await this.rows(
          sql`insert into lms.lessons(organization_id,created_by,course_version_id,position,title,kind,body,minutes,rights_note) select organization_id,core.current_user_id(),${copy.id},position,title,kind,body,minutes,rights_note from lms.lessons where course_version_id=${prev.id}`,
        );
        await this.rows(
          sql`insert into lms.assessments(organization_id,created_by,course_version_id,kind,title,rubric) select organization_id,core.current_user_id(),${copy.id},kind,title,rubric from lms.assessments where course_version_id=${prev.id}`,
        );
        await this.rows(
          sql`insert into lms.questions(organization_id,created_by,course_version_id,position,kind,prompt,options,answer_key,topic,level) select organization_id,core.current_user_id(),${copy.id},position,kind,prompt,options,answer_key,topic,level from lms.questions where course_version_id=${prev.id} and active`,
        );
        return copy;
      }
    }
    const v = await this.one<{
      mine: boolean;
      status: string;
      course_id: string;
    }>(
      sql`select authored_by=core.current_user_id() mine,status,course_id from lms.course_versions where id=${id} and organization_id=core.current_org() for update`,
    );
    if (cmd.kind === "save" || cmd.kind === "submit") {
      if (!v.mine) throw new AppError(403, "FORBIDDEN");
      if (v.status !== "borrador") invalid("Solo se puede editar un borrador.");
      if (cmd.kind === "submit")
        return this.one(
          sql`update lms.course_versions set status='en_revision' where id=${id} and objectives<>'' and jsonb_array_length(program)>0 and exists(select from lms.assessments where course_version_id=${id} and kind='teorica') returning id,status`,
          "Completa el contenido y la evaluación antes de enviar.",
        );
      const b = cmd.body;
      await this.rows(
        sql`delete from lms.lessons where course_version_id=${id}`,
      );
      await this.rows(
        sql`delete from lms.assessments where course_version_id=${id}`,
      );
      await this
        .rows(sql`insert into lms.lessons(organization_id,created_by,course_version_id,position,title,kind,body,minutes,rights_note)
 select core.current_org(),core.current_user_id(),${id},pos,l->>'title',l->>'kind',l->>'body',(l->>'minutes')::int,l->>'rights' from jsonb_array_elements(${JSON.stringify(b.lessons)}::jsonb) with ordinality t(l,pos)`);
      await this.rows(
        sql`insert into lms.assessments(organization_id,created_by,course_version_id,kind,title) values(core.current_org(),core.current_user_id(),${id},'teorica',${b.theory})`,
      );
      if (b.practice)
        await this.rows(
          sql`insert into lms.assessments(organization_id,created_by,course_version_id,kind,title,rubric) values(core.current_org(),core.current_user_id(),${id},'practica',${b.practice},${b.rubric})`,
        );
      const program = b.lessons.map(({ title, kind, minutes }) => ({
        title,
        kind,
        minutes,
      }));
      return this.one(
        sql`update lms.course_versions set validity_months=${b.validityMonths},competencies=${JSON.stringify(b.competencies)}::jsonb,max_attempts=${b.maxAttempts},time_limit_minutes=${b.minutes},objectives=${b.objectives},requirements=${b.requirements},hours=${b.hours},pass_score=${b.passScore},instructor=${b.instructor},requires_practical=${!!b.practice},program=${JSON.stringify(program)}::jsonb where id=${id} returning id,status`,
      );
    }
    if (cmd.kind === "retire") {
      if (v.status !== "publicada") invalid("La versión no está publicada.");
      await this.rows(
        sql`update lms.courses set is_public=false where id=${v.course_id}`,
      );
      return this.one(
        sql`update lms.course_versions set status='retirada',is_public=false where id=${id} returning id,status`,
      );
    }
    if (v.status !== "en_revision") invalid("La versión no está en revisión.");
    if (cmd.kind === "returnDraft")
      return this.one(
        sql`update lms.course_versions set status='borrador' where id=${id} returning id,status`,
      );
    if (v.mine)
      throw new AppError(
        403,
        "FORBIDDEN",
        "Otra persona debe aprobar la versión.",
      );
    await this.rows(
      sql`update lms.course_versions set status='retirada',is_public=false where course_id=${v.course_id} and status='publicada'`,
    );
    await this.rows(
      sql`update lms.courses set is_public=true where id=${v.course_id}`,
    );
    return this.one(
      sql`update lms.course_versions set status='publicada',approved_by=core.current_user_id(),is_public=true where id=${id} returning id,status`,
    );
  }
}
