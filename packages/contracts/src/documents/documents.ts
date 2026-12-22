import { z } from "zod";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";
const short = z.string().trim().min(1).max(180);
export const resourceType = z.enum(["organization", "org_authorization"]);
export const linkBody = z.strictObject({
  entityType: resourceType,
  entityId: uuidSchema,
  purpose: short,
});
export const documentLink = linkBody.extend({
  entityType: z.union([
    resourceType,
    z.literal("reception_act"),
    z.literal("discrepancy"),
  ]),
});
export const uploadMetadata = z
  .strictObject({
    typeCode: short,
    title: short,
    issuerName: short.optional(),
    externalNumber: short.optional(),
    issuedOn: z.iso.date().optional(),
    validFrom: z.iso.date().optional(),
    validUntil: z.iso.date().optional(),
    fields: z.record(z.string(), z.json()).default({}),
    link: linkBody.optional(),
  })
  .refine((m) => !m.validFrom || !m.validUntil || m.validFrom <= m.validUntil);
export const versionStatus = z.enum([
  "recibido",
  "cuarentena",
  "rechazado",
  "normalizado",
  "en_revision",
  "observado",
  "aprobado",
  "vencido",
  "revocado",
  "archivado",
]);
export const reviewBody = z
  .strictObject({
    result: z.enum(["aprobado", "observado"]),
    reason: z.string().trim().min(3).max(1000).optional(),
  })
  .refine((v) => v.result === "aprobado" || !!v.reason);
export const docQuery = pageQuerySchema
  .extend({
    search: short.optional(),
    typeCode: short.optional(),
    status: versionStatus.optional(),
    validUntilBefore: z.iso.date().optional(),
    entityType: resourceType.optional(),
    entityId: uuidSchema.optional(),
  })
  .refine((q) => Boolean(q.entityType) === Boolean(q.entityId));
export const documentVersion = z.object({
  id: uuidSchema,
  documentId: uuidSchema,
  versionNo: z.number().int(),
  status: versionStatus,
  mimeType: z.string(),
  sizeBytes: z.number().int().positive(),
  originalName: z.string(),
  sha256: z.string().length(64),
  issuedOn: z.iso.date().nullable(),
  validFrom: z.iso.date().nullable(),
  validUntil: z.iso.date().nullable(),
  fields: z.record(z.string(), z.json()),
  uploadedBy: uuidSchema,
  rowVersion: rowVersionSchema,
});
export const documentRecord = z.object({
  id: uuidSchema,
  code: z.string(),
  typeCode: z.string(),
  title: z.string(),
  issuerName: z.string().nullable(),
  externalNumber: z.string().nullable(),
  currentVersionId: uuidSchema.nullable(),
  rowVersion: rowVersionSchema,
});
export const documentDetail = z.object({
  document: documentRecord,
  ownedByCurrentOrganization: z.boolean(),
  versions: z.array(documentVersion),
  links: z.array(documentLink),
  reviews: z.array(
    z.object({
      id: uuidSchema,
      versionId: uuidSchema,
      reviewerId: uuidSchema,
      result: z.enum(["aprobado", "observado", "revocado"]),
      reason: z.string().nullable(),
      reviewedAt: z.iso.datetime(),
    }),
  ),
});
export const uploadedDocument = z.object({
  documentId: uuidSchema,
  versionId: uuidSchema,
  status: versionStatus,
  duplicateOf: uuidSchema.optional(),
});
export const docTypeValue = z.object({
  code: z.string(),
  engine: z.string(),
  name: z.string(),
  sensitivity: z.enum(["publico", "interno", "confidencial", "restringido"]),
  requiresExpiry: z.boolean(),
  requiresIssuer: z.boolean(),
  rowVersion: rowVersionSchema,
});
export const docTypePatch = docTypeValue
  .pick({ sensitivity: true, requiresExpiry: true, requiresIssuer: true })
  .strict();
