import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";

export const responsibleParty = z.enum([
  "transportista",
  "terminal",
  "depositante",
  "agd",
]);
export const discrepancyAssignee = z.strictObject({
  responsible: responsibleParty,
});
export const discrepancyEvidenceQuery = z.object({
  search: z.string().trim().max(150).optional(),
});
export const discrepancyResolution = z.strictObject({
  resolution: z.string().trim().min(3).max(1500),
  evidenceVersionId: uuidSchema,
});
export const discrepancyRecord = z.object({
  id: uuidSchema,
  code: z.string(),
  lineNo: z.number().int(),
  kind: z.enum(["faltante", "sobrante", "dano", "identidad", "peso"]),
  quantity: z.string(),
  uom: z.string(),
  responsible: z.union([responsibleParty, z.literal("por_determinar")]),
  status: z.enum(["abierta", "en_analisis", "resuelta"]),
  resolution: z.string().nullable(),
  evidenceVersionId: uuidSchema.nullable(),
  rowVersion: rowVersionSchema,
});
export const receptionFollowup = z.object({
  id: uuidSchema,
  code: z.string(),
  status: z.enum(["recibida", "cerrada"]),
  closedAt: z.iso.datetime().nullable(),
  rowVersion: rowVersionSchema,
  discrepancies: z.array(discrepancyRecord),
});
export const reconciliation = z.object({
  siteId: uuidSchema,
  recinto: z.string(),
  localDay: z.iso.date(),
  checkedAt: z.iso.datetime(),
  checkedLots: z.number().int(),
  incidentCode: z.string().nullable(),
  differences: z.array(
    z.object({
      lot: z.string(),
      custody: z.string().nullable(),
      wms: z.string(),
      agd: z.string().nullable(),
      uom: z.string(),
    }),
  ),
});
