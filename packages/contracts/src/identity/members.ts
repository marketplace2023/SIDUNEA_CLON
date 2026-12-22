import { z } from "zod";
import { loginName } from "./auth.js";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";

export const reasonBody = z.strictObject({
  reason: z.string().trim().min(3).max(1000),
});
export const invitationRequest = z.strictObject({
  login: loginName,
  roleCode: z.string().min(1).max(40),
  recintoId: uuidSchema.optional(),
  membershipValidUntil: z.iso.datetime().optional(),
});
export const invitationResult = z.object({
  id: uuidSchema,
  login: loginName,
  roleCode: z.string(),
  recintoId: uuidSchema.nullable(),
  expiresAt: z.iso.datetime(),
  membershipValidUntil: z.iso.datetime().nullable(),
});
export const memberResult = z.object({
  id: uuidSchema,
  login: loginName,
  name: z.string(),
  roleCode: z.string(),
  recintoId: uuidSchema.nullable(),
  status: z.enum(["activa", "revocada"]),
  mfa: z.boolean(),
  rowVersion: rowVersionSchema,
});
export const acceptInvitation = z.strictObject({
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const inviteWithCode = invitationResult.extend({
  code: acceptInvitation.shape.code,
});
