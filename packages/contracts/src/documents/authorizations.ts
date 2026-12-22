import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";

const label = z.string().trim().min(1).max(180);
const status = z.enum(["pendiente", "vigente", "vencida", "revocada"]);

export const authorizationBody = z
  .strictObject({
    recintoId: uuidSchema.nullable(),
    kind: label,
    number: label,
    issuedBy: label,
    validFrom: z.iso.date(),
    validUntil: z.iso.date().nullable(),
    documentVersionId: uuidSchema,
    replacesId: uuidSchema.optional(),
  })
  .refine(
    (value) => value.validUntil === null || value.validFrom <= value.validUntil,
    {
      path: ["validUntil"],
      message: "La fecha final debe ser igual o posterior a la inicial.",
    },
  );

export const authorizationQuery = pageQuerySchema.extend({
  status: status.optional(),
});
export const authorizationRecord = z.object({
  id: uuidSchema,
  organizationId: uuidSchema,
  recintoId: uuidSchema.nullable(),
  kind: label,
  number: label,
  issuedBy: label,
  validFrom: z.iso.date(),
  validUntil: z.iso.date().nullable(),
  documentId: uuidSchema.nullable(),
  documentVersionId: uuidSchema.nullable(),
  replacesId: uuidSchema.nullable(),
  status,
  rowVersion: rowVersionSchema,
  evidenceRowVersion: rowVersionSchema.optional(),
});

export const authorizationDecision = z
  .strictObject({
    result: z.enum(["vigente", "revocada"]),
    documentVersionId: uuidSchema,
    evidenceRowVersion: rowVersionSchema,
    reason: z.string().trim().min(3).max(1000).optional(),
  })
  .refine((value) => value.result !== "revocada" || !!value.reason, {
    path: ["reason"],
    message: "Indica el motivo.",
  });
