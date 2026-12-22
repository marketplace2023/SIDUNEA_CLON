import { z } from "zod";
import { uuidSchema } from "../common/ids.js";

export const loginName = z
  .string()
  .min(3)
  .max(60)
  .regex(/^[a-z0-9._-]+$/);
const submittedPassword = z.string().min(1).max(512);
const otp = z.string().regex(/^\d{6}$/);
const rescue = z
  .string()
  .regex(/^[0-9A-HJ-KM-NP-TV-Z]{5}-[0-9A-HJ-KM-NP-TV-Z]{5}$/);
export const nextStep = z.enum([
  "app",
  "mfa_verify",
  "mfa_setup",
  "change_password",
]);
export type NextStep = z.infer<typeof nextStep>;

export const registerBody = z.strictObject({
  login: loginName,
  fullName: z.string().trim().min(1).max(120),
  password: submittedPassword,
  invitationCode: z.string().min(1).max(128).optional(),
});
export const loginBody = z.strictObject({
  login: loginName,
  password: submittedPassword,
});
export const loginResult = z.strictObject({ next: nextStep });
export const received = z.strictObject({ status: z.literal("recibido") });
export const setupBody = z.strictObject({ password: submittedPassword });
export const setupResult = z.strictObject({
  otpauthUri: z.string(),
  secret: z.string(),
});
export const confirmBody = z.strictObject({ code: otp });
export const confirmResult = z.strictObject({
  recoveryCodes: z.array(rescue).length(10),
});
export const verifyBody = z.union([
  confirmBody,
  z.strictObject({ recoveryCode: rescue }),
]);
export const passwordBody = z.strictObject({
  currentPassword: submittedPassword,
  newPassword: submittedPassword,
});
export const contextBody = z.strictObject({
  organizationId: uuidSchema,
  recintoId: uuidSchema.optional(),
});
export const sessionParams = z.strictObject({ id: uuidSchema });

export const meResult = z.strictObject({
  user: z.strictObject({
    id: uuidSchema,
    login: loginName,
    fullName: z.string(),
  }),
  active: z
    .strictObject({
      organizationId: uuidSchema,
      recintoId: uuidSchema.nullable(),
    })
    .nullable(),
  memberships: z.array(
    z.strictObject({
      id: uuidSchema,
      organizationId: uuidSchema,
      organizationName: z.string(),
      kind: z.string(),
      recintoId: uuidSchema.nullable(),
      roleCode: z.string(),
      validUntil: z.iso.datetime().nullable(),
    }),
  ),
  permissions: z.array(z.string()),
  mfaConfigured: z.boolean(),
  homePath: z.string().startsWith("/app/"),
  next: nextStep,
});

export const sessionList = z.array(
  z.strictObject({
    id: uuidSchema,
    createdAt: z.iso.datetime(),
    lastSeenAt: z.iso.datetime(),
    ip: z.string().nullable(),
    userAgent: z.string().nullable(),
    current: z.boolean(),
  }),
);

export const authRoutes = [
  {
    method: "post",
    path: "/v1/auth/register",
    access: "public",
    request: registerBody,
    status: 202,
    response: received,
    errors: [400, 403, 422],
  },
  {
    method: "post",
    path: "/v1/auth/login",
    access: "public",
    request: loginBody,
    status: 200,
    response: loginResult,
    errors: [400, 401, 403, 429],
  },
  {
    method: "post",
    path: "/v1/auth/mfa/setup",
    access: "partial",
    request: setupBody,
    status: 200,
    response: setupResult,
    errors: [400, 401, 403, 409],
  },
  {
    method: "post",
    path: "/v1/auth/mfa/confirm",
    access: "partial",
    request: confirmBody,
    status: 200,
    response: confirmResult,
    errors: [400, 401, 403, 409, 422, 429],
  },
  {
    method: "post",
    path: "/v1/auth/mfa/verify",
    access: "partial",
    request: verifyBody,
    status: 204,
    errors: [400, 401, 403, 409, 422, 429],
  },
  {
    method: "post",
    path: "/v1/auth/password",
    access: "partial",
    request: passwordBody,
    status: 204,
    errors: [400, 401, 403, 422],
  },
  {
    method: "post",
    path: "/v1/auth/context",
    access: "partial",
    request: contextBody,
    status: 200,
    response: meResult,
    errors: [400, 401, 403, 404],
  },
  {
    method: "get",
    path: "/v1/auth/me",
    access: "partial",
    status: 200,
    response: meResult,
    errors: [401],
  },
  {
    method: "get",
    path: "/v1/auth/sessions",
    access: "session",
    status: 200,
    response: sessionList,
    errors: [401, 403],
  },
  {
    method: "delete",
    path: "/v1/auth/sessions/{id}",
    access: "session",
    params: sessionParams,
    status: 204,
    errors: [400, 401, 403, 404],
  },
  {
    method: "post",
    path: "/v1/auth/logout",
    access: "partial",
    status: 204,
    errors: [401, 403],
  },
] as const;
