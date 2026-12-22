import { z } from "zod";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";
export const submitOrganization = z.strictObject({ rifVersionId: uuidSchema });
export const reviewOrganization = z
  .strictObject({
    result: z.enum(["verificada", "observada"]),
    rifVersionId: uuidSchema,
    evidenceRowVersion: rowVersionSchema,
    reason: z.string().trim().min(3).max(1000).optional(),
  })
  .refine((value) => value.result !== "observada" || Boolean(value.reason));
export const organizationQueue = z.object({
  status: z
    .enum(["borrador", "en_revision", "observada", "verificada", "suspendida"])
    .default("en_revision"),
});
