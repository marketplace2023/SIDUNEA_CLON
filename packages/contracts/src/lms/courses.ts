import { competency } from "./certificates.js";
import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
const name = z.string().trim().min(1).max(180);
const code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{2,40}$/);
const id = z.uuid();
const blank = z.strictObject({});
const text = z.string().trim().max(12000);
const required = text.min(1);
const course = z.strictObject({
  code,
  slug: z
    .string()
    .max(100)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: name,
  category: name,
  modality: z.enum(["virtual", "presencial", "mixta"]),
});
const outline = z.object({
  title: name,
  minutes: z.int().positive().max(6000),
  kind: z.enum(["texto", "actividad", "video", "documento"]),
});
const lesson = outline
  .extend({ body: required, rights: text })
  .refine(
    (l) =>
      !["video", "documento"].includes(l.kind) ||
      (/^https:\/\/\S+$/.test(l.body) && !!l.rights),
    "Indica el enlace HTTPS y los derechos de uso.",
  );
const content = z
  .strictObject({
    objectives: required,
    requirements: text,
    hours: z.number().min(0.01).max(9999.99).multipleOf(0.01),
    passScore: z.number().min(0).max(100).multipleOf(0.01),
    instructor: name,
    lessons: z.array(lesson).min(1).max(100),
    validityMonths: z.int().min(1).max(600).nullable().default(null),
    competencies: z
      .array(competency)
      .max(30)
      .refine((c) => new Set(c).size === c.length)
      .default([]),
    maxAttempts: z.int().min(1).max(10).default(2),
    minutes: z.int().min(1).max(1440).default(60),
    theory: required,
    practice: text,
    rubric: text,
  })
  .refine(
    (x) => !!x.practice === !!x.rubric,
    "Incluye la práctica y su rúbrica juntas.",
  );
export const inputs = {
  create: course,
  bootstrap: blank,
  clone: blank,
  save: content,
  submit: blank,
  publish: blank,
  returnDraft: blank,
  retire: blank,
  cohort: z
    .strictObject({
      versionId: id,
      listingId: id.optional(),
      code,
      start: z.iso.date(),
      end: z.iso.date(),
      capacity: z.int().min(1).max(10000),
    })
    .refine((x) => x.start <= x.end, "Revisa las fechas."),
  activate: blank,
  enroll: z.strictObject({ cohortId: id, userId: id, agreement: name }),
};
export type Command = {
  [K in keyof typeof inputs]: {
    kind: K;
    id: string;
    body: z.output<(typeof inputs)[K]>;
  };
}[keyof typeof inputs];
export const paths = {
  create: "courses",
  bootstrap: "catalog/import",
  clone: "courses/:id/versions",
  save: "course-versions/:id/content",
  submit: "course-versions/:id/submit",
  publish: "course-versions/:id/publish",
  returnDraft: "course-versions/:id/return",
  retire: "course-versions/:id/retire",
  cohort: "cohorts",
  enroll: "enrollments",
  activate: "enrollments/:id/activate",
} as const;
export const saved = z.object({ id, status: z.string() });
const group = z.object({
  id,
  code,
  start: z.string(),
  end: z.string(),
  capacity: z.number(),
  enrolled: z.number(),
  listing: z.string().nullable(),
});
const summary = course.extend({
  id,
  version: z.number(),
  hours: z.number(),
  passScore: z.number(),
  practical: z.boolean(),
  instructor: z.string(),
  objectives: z.string(),
  requirements: z.string(),
});
export const catalog = z.array(
  summary.extend({
    program: z.array(outline),
    groups: z.array(group),
    academy: z.string(),
  }),
);
const version = summary.extend({
  courseId: id,
  status: z.enum(["borrador", "en_revision", "publicada", "retirada"]),
  mine: z.boolean(),
  lessons: z.array(lesson),
  validityMonths: z.number().nullable(),
  competencies: z.array(competency),
  maxAttempts: z.number(),
  minutes: z.number(),
  theory: z.string(),
  practice: z.string(),
  rubric: z.string(),
  groups: z.array(group),
});
export type Version = z.output<typeof version>;
export const studio = z.object({
  versions: z.array(version),
  listings: z.array(z.object({ id, title: name })),
  tracking: z.array(
    z.object({
      id,
      cohort: code,
      course: name,
      version: z.number(),
      student: z.string(),
      status: z.string(),
      completed: z.number(),
      total: z.number(),
      seconds: z.number(),
      ready: z.boolean(),
    }),
  ),
  students: z.array(z.object({ id, name: z.string() })),
  routes: z.array(
    z.object({ code, title: name, courses: z.array(z.string()) }),
  ),
});
export const academy = studio;
export const learning = z.array(
  summary.extend({
    cohort: code,
    status: z.enum(["solicitada", "activa", "completada", "no_aprobada"]),
    enrollmentId: id,
    ready: z.boolean(),
    resume: id.nullable(),
    lessons: z.array(
      lesson.safeExtend({ id, seconds: z.number(), completed: z.boolean() }),
    ),
  }),
);
export type StudyCourse = z.output<typeof learning>[number];
export const progress = z.strictObject({
  lessonId: id,
  seconds: z.int().nonnegative().max(360000),
  completed: z.boolean(),
});
export const progressResult = z.object({
  seconds: z.number(),
  completed: z.boolean(),
  ready: z.boolean(),
});
const errors = [400, 401, 403, 404, 409, 422] as const;
export const lmsRoutes = [
  {
    method: "put",
    path: "/v1/lms/enrollments/{id}/progress",
    params: sessionParams,
    access: "session",
    request: progress,
    response: progressResult,
    status: 200,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/enrollments/{id}/activate",
    params: sessionParams,
    access: "permission",
    permission: "lms.enrollment.manage",
    request: inputs.activate,
    response: saved,
    status: 201,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/studio",
    access: "permission",
    permission: "lms.course.author",
    status: 200,
    response: studio,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/academy",
    access: "permission",
    permission: "lms.course.publish",
    status: 200,
    response: academy,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/learning",
    access: "session",
    status: 200,
    response: learning,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/courses",
    access: "public",
    status: 200,
    response: catalog,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/courses",
    access: "permission",
    permission: "lms.course.author",
    request: inputs.create,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/catalog/import",
    access: "permission",
    permission: "lms.course.author",
    request: inputs.bootstrap,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/courses/{id}/versions",
    access: "permission",
    permission: "lms.course.author",
    params: sessionParams,
    request: inputs.clone,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/course-versions/{id}/content",
    access: "permission",
    permission: "lms.course.author",
    params: sessionParams,
    request: inputs.save,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/course-versions/{id}/submit",
    access: "permission",
    permission: "lms.course.author",
    params: sessionParams,
    request: inputs.submit,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/course-versions/{id}/publish",
    access: "permission",
    permission: "lms.course.publish",
    params: sessionParams,
    request: inputs.publish,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/course-versions/{id}/return",
    access: "permission",
    permission: "lms.course.publish",
    params: sessionParams,
    request: inputs.returnDraft,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/course-versions/{id}/retire",
    access: "permission",
    permission: "lms.course.publish",
    params: sessionParams,
    request: inputs.retire,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/cohorts",
    access: "permission",
    permission: "lms.enrollment.manage",
    request: inputs.cohort,
    status: 201,
    response: saved,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/enrollments",
    access: "permission",
    permission: "lms.enrollment.manage",
    request: inputs.enroll,
    status: 201,
    response: saved,
    errors,
  },
] as const;
