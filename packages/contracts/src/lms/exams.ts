import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
const id = z.uuid();
const text = z.string().trim().min(1).max(12000);
const kind = z.enum(["unica", "multiple", "verdadero_falso", "abierta"]);
const visible = z.object({
  kind,
  prompt: text,
  options: z.array(text).max(12),
});
const question = visible.extend({
  id,
  version: z.number(),
  topic: text,
  level: z.number(),
});
export const bank = z.array(question);
export const edit = visible
  .extend({
    previousId: id.optional(),
    topic: text.max(150),
    level: z.int().min(1).max(3),
    key: z.array(z.int().min(0).max(11)).max(12),
  })
  .strict()
  .refine((q) => {
    if (q.kind === "abierta") return !q.options.length && !q.key.length;
    if (
      q.kind === "verdadero_falso" &&
      JSON.stringify(q.options) !== '["Verdadero","Falso"]'
    )
      return false;
    return (
      q.options.length >= 2 &&
      new Set(q.options).size === q.options.length &&
      q.key.length > 0 &&
      new Set(q.key).size === q.key.length &&
      q.key.every((i) => i < q.options.length) &&
      (q.kind === "multiple" || q.key.length === 1)
    );
  }, "Revisa las opciones y la selección de respuestas correctas.");
const answers = z
  .array(z.union([text, z.array(z.int().min(0).max(11)).min(1).max(12)]))
  .min(1)
  .max(100);
export const start = z.strictObject({ enrollmentId: id });
export const submit = start.extend({ answers: answers.or(z.tuple([])) });
export const grade = z.strictObject({
  marks: z.array(z.number().min(0).max(100)).min(1).max(100),
  feedback: text,
  evidenceVersionId: id.optional(),
});
export const result = z.object({ id, status: z.string() });
const attempt = z.object({
  id,
  number: z.number(),
  status: z.string(),
  deadline: z.string(),
  score: z.number().nullable(),
  passed: z.boolean().nullable(),
  feedback: z.string().nullable(),
  questions: z.array(visible),
});
export const exams = z.array(
  z.object({
    id,
    title: text,
    kind: z.enum(["teorica", "practica"]),
    rubric: z.string().nullable(),
    max: z.number(),
    minutes: z.number(),
    attempts: z.array(attempt),
  }),
);
export const grading = z.object({
  pending: z.array(
    z.object({
      id,
      course: text,
      cohort: text,
      student: text,
      title: text,
      rubric: z.string().nullable(),
      questions: z.array(visible),
      answers,
    }),
  ),
  evidence: z.array(z.object({ id, title: text })),
});
export type Exam = z.output<typeof exams>[number];
export type Question = z.output<typeof question>;
const errors = [400, 401, 403, 404, 409, 422] as const;
export const examRoutes = [
  {
    method: "get",
    path: "/v1/lms/course-versions/{id}/questions",
    params: sessionParams,
    access: "permission",
    permission: "lms.course.author",
    status: 200,
    response: bank,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/course-versions/{id}/questions",
    params: sessionParams,
    access: "permission",
    permission: "lms.course.author",
    status: 201,
    request: edit,
    response: result,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/enrollments/{id}/assessments",
    params: sessionParams,
    access: "session",
    status: 200,
    response: exams,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/assessments/{id}/attempts",
    params: sessionParams,
    access: "session",
    status: 201,
    request: start,
    response: result,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/attempts/{id}/submit",
    params: sessionParams,
    access: "session",
    status: 201,
    request: submit,
    response: result,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/grading",
    access: "permission",
    permission: "lms.attempt.grade",
    status: 200,
    response: grading,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/attempts/{id}/grade",
    params: sessionParams,
    access: "permission",
    permission: "lms.attempt.grade",
    status: 201,
    request: grade,
    response: result,
    errors,
  },
] as const;
