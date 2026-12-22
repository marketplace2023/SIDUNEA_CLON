import { z } from "zod";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";

export const createDocumentGrant = z
  .strictObject({
    resourceType: z.literal("document"),
    resourceId: uuidSchema,
    granteeOrgId: uuidSchema,
    scope: z.enum(["read", "write"]),
    sourceType: z.enum(["soporte", "mandato"]),
    reason: z.string().trim().min(3).max(1000),
    validUntil: z.iso.datetime(),
  })
  .refine((value) => value.sourceType !== "soporte" || value.scope === "read");
export const grantResult = z.object({
  id: uuidSchema,
  organizationId: uuidSchema,
  granteeOrgId: uuidSchema,
  resourceType: z.literal("document"),
  resourceId: uuidSchema,
  scope: z.enum(["read", "write"]),
  sourceType: z.string(),
  reason: z.string(),
  validUntil: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  rowVersion: rowVersionSchema,
});
