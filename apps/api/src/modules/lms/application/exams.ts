import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  bank,
  exams,
  grading,
  type edit,
  type grade,
  type submit,
  type start,
} from "@repo/contracts/lms/exams";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { ready } from "./courses.js";

type Question = {
  kind: string;
  prompt: string;
  options: string[];
  key: number[];
};
type Answers = z.output<typeof submit>["answers"];
type Attempt = {
  id: string;
  enrollment: string;
  number: number;
  maximum: number;
  minimum: number;
  rubric: string | null;
  status: string;
  expired: boolean;
  snapshot: Question[];
  answers: Answers;
  student: string;
};
const evidence = sql`select v.id,d.title from docs.documents d join docs.release_versions v on v.document_id=d.id where d.organization_id=core.current_org() and d.type_code='AGD-LMS-DOC-INF-013'`;
const attemptFields = sql`t.id,t.enrollment_id enrollment,t.attempt_no number,v.max_attempts maximum,v.pass_score::float8 minimum,a.rubric,t.status,t.deadline<=clock_timestamp() expired,t.snapshot,t.answers,e.user_id student
from lms.attempts t join lms.enrollments e on e.id=t.enrollment_id join lms.course_versions v on v.id=e.course_version_id join lms.assessments a on a.id=t.assessment_id`;
function invalid(message: string): never {
  throw new AppError(422, "INVALID_STATE", message);
}
function conflict(message: string): never {
  throw new AppError(409, "CONFLICT", message);
}
function academy(ctx: SessionContext) {
  if (!ctx.orgId || ctx.orgKind !== "academia")
    throw new AppError(403, "FORBIDDEN");
}
function automatic(snapshot: Question[], answers: Answers) {
  if (snapshot.length !== answers.length)
    invalid("Responde todas las preguntas.");
  return snapshot.map((q, i) => {
    const answer = answers[i];
    if (q.kind === "abierta") {
      if (typeof answer !== "string") invalid("Escribe una respuesta.");
      return null;
    }
    if (
      !Array.isArray(answer) ||
      new Set(answer).size !== answer.length ||
      answer.some((n) => n >= q.options.length) ||
      (q.kind !== "multiple" && answer.length !== 1)
    )
      invalid("Selecciona opciones válidas.");
    return answer.length === q.key.length &&
      q.key.every((k) => answer.includes(k))
      ? 100
      : 0;
  });
}
@Injectable()
export class Exams extends CommandQueries {
  constructor(
    db: Database,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {
    super(db);
  }
  bank(ctx: SessionContext, id: string) {
    academy(ctx);
    return this.db.run(ctx, async () =>
      bank.parse(
        await this.rows(
          sql`select id,version_no version,kind,prompt,options,topic,level from lms.questions where course_version_id=${id} and organization_id=core.current_org() and active order by position`,
        ),
      ),
    );
  }
  edit(ctx: SessionContext, id: string, b: z.output<typeof edit>) {
    academy(ctx);
    return this.db.run(ctx, async () => {
      const version = await this.one(
        sql`select id,status from lms.course_versions where id=${id} and organization_id=core.current_org() and authored_by=core.current_user_id() for update`,
      );
      if (version.status !== "borrador")
        invalid("Edita el banco en un borrador.");
      const prev = b.previousId
        ? await this.one<{ position: number; version_no: number }>(
            sql`update lms.questions set active=false where id=${b.previousId} and course_version_id=${id} and active returning position,version_no`,
          )
        : null;
      const q = await this.one(
        sql`insert into lms.questions(organization_id,created_by,course_version_id,previous_id,version_no,position,kind,prompt,options,answer_key,topic,level)
select core.current_org(),core.current_user_id(),${id},${b.previousId ?? null},${(prev?.version_no ?? 0) + 1},coalesce(${prev?.position ?? null}::int,max(position)+1,1),${b.kind},${b.prompt},${JSON.stringify(b.options)}::jsonb,${JSON.stringify(b.key)}::jsonb,${b.topic},${b.level} from lms.questions where course_version_id=${id} having count(*) filter(where active)<100 returning id,'guardada' status`,
        "El banco admite hasta 100 preguntas por versión.",
      );
      await this.audit.record(ctx, {
        action: "lms.question.saved",
        entityType: "question",
        entityId: q.id,
        result: "ok",
      });
      return q;
    });
  }
  private student<T>(ctx: SessionContext, id: string, work: () => Promise<T>) {
    return this.db.run(ctx, async () => {
      const owner = await this.one(
        sql`select organization_id id from lms.enrollments where id=${id} and user_id=core.current_user_id() and status in ('activa','completada','no_aprobada')`,
      );
      return this.db.withOrganization(
        owner.id,
        "evaluar_matricula",
        async () => {
          await this.one(
            sql`select id from lms.enrollments where id=${id} and organization_id=core.current_org() and user_id=core.current_user_id() and status in ('activa','completada','no_aprobada') for update`,
          );
          return work();
        },
      );
    });
  }
  read(ctx: SessionContext, id: string) {
    return this.student(ctx, id, async () =>
      exams.parse(
        await this
          .rows(sql`select a.id,a.kind,a.title,a.rubric,v.max_attempts max,v.time_limit_minutes minutes,
coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'number',t.attempt_no,'status',t.status,'deadline',t.deadline,'score',t.score,'passed',t.passed,'feedback',t.feedback,
'questions',case when t.status='en_curso' then (select jsonb_agg(q-'key' order by n) from jsonb_array_elements(t.snapshot) with ordinality d(q,n)) else '[]'::jsonb end) order by t.attempt_no)
from lms.attempts t where t.enrollment_id=e.id and t.assessment_id=a.id),'[]') attempts
from lms.enrollments e join lms.course_versions v on e.course_version_id=v.id join lms.assessments a on a.course_version_id=v.id
where e.id=${id} and (e.status in ('completada','no_aprobada') or (${ready})) order by a.kind desc`),
      ),
    );
  }
  private async record(ctx: SessionContext, id: string, status: string) {
    const org = await this.one(sql`select core.current_org() id`);
    await this.audit.record(
      { ...ctx, orgId: org.id },
      {
        action: "lms.attempt." + status,
        entityType: "attempt",
        entityId: id,
        result: "ok",
      },
    );
    return { id, status };
  }
  async start(ctx: SessionContext, id: string, b: z.output<typeof start>) {
    const item = await this.student(ctx, b.enrollmentId, async () => {
      const a = await this.one<{
        kind: string;
        title: string;
        version: string;
        max: number;
        minutes: number;
        status: string;
        ready: boolean;
      }>(sql`select a.kind,a.title,v.id version,v.max_attempts max,v.time_limit_minutes minutes,e.status,${ready} ready
from lms.enrollments e join lms.course_versions v on v.id=e.course_version_id join lms.assessments a on a.course_version_id=v.id where e.id=${b.enrollmentId} and a.id=${id}`);
      if (a.status !== "activa")
        conflict("La matrícula ya tiene un resultado final.");
      if (!a.ready) invalid("Completa las lecciones antes de iniciar.");
      if (a.kind === "practica")
        await this.one(
          sql`select t.id from lms.attempts t join lms.assessments a on a.id=t.assessment_id where enrollment_id=${b.enrollmentId} and a.kind='teorica' and passed`,
          "Aprueba la teoría antes de iniciar la práctica.",
        );
      const [last] = await this.rows<Attempt & { passed: boolean }>(
        sql`select t.passed,${attemptFields} where t.enrollment_id=${b.enrollmentId} and t.assessment_id=${id} order by attempt_no desc limit 1`,
      );
      if (last?.status === "en_curso" && last.expired)
        return this.expire(ctx, last);
      if (
        last &&
        (last.number >= a.max ||
          last.passed ||
          last.status === "enviado" ||
          last.status === "en_curso")
      )
        conflict("No quedan intentos disponibles o hay uno pendiente.");
      const questions =
        a.kind === "teorica"
          ? await this.rows<Question>(
              sql`select id,version_no version,kind,prompt,options,answer_key key from lms.questions where course_version_id=${a.version} and active order by position`,
            )
          : [];
      if (!questions.length)
        questions.push({
          kind: "abierta",
          prompt: a.title,
          options: [],
          key: [],
        });
      const t = await this
        .one(sql`insert into lms.attempts(organization_id,course_version_id,enrollment_id,assessment_id,attempt_no,snapshot,created_by,deadline)
values(core.current_org(),${a.version},${b.enrollmentId},${id},${(last?.number ?? 0) + 1},${JSON.stringify(questions)}::jsonb,core.current_user_id(),statement_timestamp()+${a.minutes}::int*interval '1 minute') returning id,status`);
      return this.record(ctx, t.id, t.status);
    });
    if (item.status === "anulado")
      conflict(
        "El intento anterior venció y cuenta para el límite. Revisa tus intentos.",
      );
    return item;
  }
  private async expire(ctx: SessionContext, t: Attempt) {
    await this.rows(
      sql`update lms.attempts set status='anulado',feedback='Tiempo agotado' where id=${t.id}`,
    );
    if (t.number >= t.maximum) await this.close(t.enrollment, false);
    return this.record(ctx, t.id, "anulado");
  }
  private async close(id: string, passed: boolean) {
    const row = await this.one(
      sql`update lms.enrollments set status=${passed ? "completada" : "no_aprobada"},completed_at=clock_timestamp() where id=${id} and status='activa' returning organization_id id`,
    );
    if (passed)
      await this.outbox.emit({
        name: "lms.enrollment.completed",
        version: 1,
        organizationId: row.id,
        aggregateType: "enrollment",
        aggregateId: id,
        payload: { enrollmentId: id },
      });
  }
  private async finish(
    ctx: SessionContext,
    t: Attempt,
    marks: number[],
    manual?: z.output<typeof grade>,
  ) {
    const score =
      Math.round((marks.reduce((a, b) => a + b, 0) * 100) / marks.length) / 100;
    const passed = score >= t.minimum;
    await this.rows(
      sql`update lms.attempts set status='calificado',marks=${JSON.stringify(marks)}::jsonb,score=${score},passed=${passed},graded_by=${manual ? ctx.userId : null},feedback=${manual?.feedback ?? null},evidence_version_id=${manual?.evidenceVersionId ?? null} where id=${t.id}`,
    );
    if (!passed && t.number >= t.maximum) await this.close(t.enrollment, false);
    if (passed) {
      const [missing] = await this.rows(
        sql`select a.id from lms.assessments a join lms.enrollments e on e.course_version_id=a.course_version_id where e.id=${t.enrollment} and not exists(select from lms.attempts r where r.enrollment_id=e.id and r.assessment_id=a.id and r.passed)`,
      );
      if (!missing) await this.close(t.enrollment, true);
    }
    return this.record(ctx, t.id, "calificado");
  }
  async submit(ctx: SessionContext, id: string, b: z.output<typeof submit>) {
    const item = await this.student(ctx, b.enrollmentId, async () => {
      const t = await this.one<Attempt>(
        sql`select ${attemptFields} where t.id=${id} and e.id=${b.enrollmentId} and e.status='activa' for update of t`,
      );
      if (t.status !== "en_curso") conflict("El intento ya se cerró.");
      if (t.expired) return this.expire(ctx, t);
      const marks = automatic(t.snapshot, b.answers);
      await this.rows(
        sql`update lms.attempts set answers=${JSON.stringify(b.answers)}::jsonb,status='enviado',submitted_at=clock_timestamp() where id=${id}`,
      );
      if (marks.every((m) => m !== null)) return this.finish(ctx, t, marks);
      return this.record(ctx, id, "enviado");
    });
    if (item.status === "anulado") conflict("El tiempo del intento se agotó.");
    return item;
  }
  grading(ctx: SessionContext) {
    academy(ctx);
    return this.db.run(ctx, async () =>
      grading.parse({
        pending: await this
          .rows(sql`select t.id,c.title course,g.code cohort,coalesce(u.full_name,e.agreement) student,a.title,a.rubric,t.answers,
(select jsonb_agg(q-'key' order by n) from jsonb_array_elements(t.snapshot) with ordinality d(q,n)) questions
from lms.attempts t join lms.assessments a on a.id=t.assessment_id join lms.enrollments e on e.id=t.enrollment_id join lms.cohorts g on g.id=e.cohort_id join lms.course_versions v on v.id=e.course_version_id join lms.courses c on c.id=v.course_id left join core.users u on u.id=e.user_id where t.organization_id=core.current_org() and t.status='enviado' and e.status='activa' and e.user_id<>core.current_user_id() order by t.submitted_at`),
        evidence: await this.rows(evidence),
      }),
    );
  }
  grade(ctx: SessionContext, id: string, b: z.output<typeof grade>) {
    academy(ctx);
    return this.db.run(ctx, async () => {
      const t = await this.one<Attempt>(
        sql`select ${attemptFields} where t.id=${id} and t.organization_id=core.current_org() for update of e,t`,
      );
      if (t.student === ctx.userId) throw new AppError(403, "FORBIDDEN");
      if (t.status !== "enviado")
        conflict("El intento no está pendiente de calificación.");
      await this.one(
        sql`select id from lms.enrollments where id=${t.enrollment} and status='activa'`,
        "La matrícula ya no está activa.",
      );
      let marks = b.marks;
      if (t.rubric) {
        if (
          !b.evidenceVersionId ||
          marks.length !==
            t.rubric.split(/\r?\n/).filter((x) => x.trim()).length
        )
          invalid("Adjunta la evidencia y califica cada criterio.");
        await this.one(
          sql`${evidence} and v.id=${b.evidenceVersionId} for share of d`,
          "Selecciona una evidencia de práctica aprobada y vigente.",
        );
      } else {
        const auto = automatic(t.snapshot, t.answers);
        if (
          b.evidenceVersionId ||
          marks.length !== auto.filter((m) => m === null).length
        )
          invalid("Califica cada respuesta abierta.");
        let index = 0;
        marks = auto.map((m) => m ?? b.marks[index++]!);
      }
      return this.finish(ctx, t, marks, b);
    });
  }
}
