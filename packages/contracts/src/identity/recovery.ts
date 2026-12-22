import { z } from "zod";
import { loginName } from "./auth.js";
import { reasonBody } from "./members.js";
import { uuidSchema } from "../common/ids.js";

export const recoveryRequested = reasonBody.extend({ login: loginName });
export const approveRecovery = z.strictObject({
  resetMfa: z.boolean().default(false),
});
export const completeRecovery = z.strictObject({
  login: loginName,
  code: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  newPassword: z.string().min(1).max(512),
});
export const recoveryCodeResult = z.object({
  code: completeRecovery.shape.code,
  expiresAt: z.iso.datetime(),
});
export const recoveryRequestRow = z.object({
  id: uuidSchema,
  userId: uuidSchema,
  login: loginName,
  reason: z.string(),
  createdAt: z.iso.datetime(),
});
