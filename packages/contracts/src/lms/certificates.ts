import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
export const verification = z.strictObject({
  code: z.string().regex(/^[0-9a-f]{32}$/),
});
export const competency = z
  .string()
  .trim()
  .regex(/^[A-Z0-9][A-Z0-9_-]{1,49}$/);
export const publicCertificate = z.object({
  course: z.string(),
  issuedOn: z.iso.date(),
  validUntil: z.iso.date().nullable(),
  status: z.enum(["vigente", "vencida", "revocada"]),
  holder: z.string(),
});
export const certificates = z.array(
  publicCertificate.extend({
    id: z.uuid(),
    enrollmentId: z.uuid(),
    verificationCode: verification.shape.code,
    code: z.string(),
    competencies: z.array(competency),
    reason: z.string().nullable(),
  }),
);
export const revoke = z.strictObject({
  reason: z.string().trim().min(3).max(1000),
});
export const validateRecord = verification.extend({
  userId: z.uuid(),
  competencyCode: competency,
});
export const task = z.enum([
  "tos.job.manage",
  "tos.cargo.operate",
  "tos.yard.operate",
]);
export const configure = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("position"),
    code: competency,
    name: z.string().trim().min(2).max(120),
    codes: z.array(competency).min(1).max(50),
  }),
  z.strictObject({
    kind: z.literal("assign"),
    positionId: z.uuid(),
    userId: z.uuid(),
  }),
  z.strictObject({ kind: z.literal("remove"), assignmentId: z.uuid() }),
  z.strictObject({
    kind: z.literal("rule"),
    permission: task,
    code: competency,
    from: z.iso.date(),
  }),
  z.strictObject({
    kind: z.literal("revoke"),
    recordId: z.uuid(),
    reason: revoke.shape.reason,
  }),
]);
export const records = z.object({
  positions: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      code: competency,
      codes: z.array(competency),
    }),
  ),
  rules: z.array(
    z.object({
      permission: task,
      code: competency,
      from: z.iso.date(),
      active: z.boolean(),
    }),
  ),
  gaps: z.array(
    z.object({
      assignment: z.uuid(),
      name: z.string(),
      position: z.string(),
      code: competency,
      status: z.string(),
      until: z.iso.date().nullable(),
      courses: z.array(z.string()),
    }),
  ),
  members: z.array(z.object({ id: z.uuid(), name: z.string() })),
  items: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      code: competency,
      status: z.string(),
      validUntil: z.iso.date().nullable(),
    }),
  ),
});
const saved = z.object({ id: z.uuid(), status: z.string() });
const errors = [400, 401, 403, 404, 409, 422] as const;
export const certificateRoutes = [
  {
    method: "post",
    path: "/v1/lms/competencies/matrix",
    access: "permission",
    permission: "lms.competency.validate",
    request: configure,
    response: saved,
    status: 201,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/verify/{code}",
    access: "public",
    params: verification,
    response: publicCertificate,
    status: 200,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/certificates",
    access: "session",
    response: certificates,
    status: 200,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/academy/certificates",
    access: "permission",
    permission: "lms.certificate.revoke",
    response: certificates,
    status: 200,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/certificates/{id}/pdf",
    access: "session",
    params: sessionParams,
    content: "pdf",
    status: 200,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/certificates/{id}/revoke",
    access: "permission",
    permission: "lms.certificate.revoke",
    params: sessionParams,
    request: revoke,
    response: saved,
    status: 201,
    errors,
  },
  {
    method: "get",
    path: "/v1/lms/competencies/records",
    access: "permission",
    permission: "lms.competency.validate",
    response: records,
    status: 200,
    errors,
  },
  {
    method: "post",
    path: "/v1/lms/competencies/records",
    access: "permission",
    permission: "lms.competency.validate",
    request: validateRecord,
    response: saved,
    status: 201,
    errors,
  },
] as const;
