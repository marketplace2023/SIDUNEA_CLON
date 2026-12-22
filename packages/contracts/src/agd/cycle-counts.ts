import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { countedQty } from "./reception.js";
import { positiveQty } from "./setup.js";

export const cycleCountInput = z.strictObject({
  warehouseId: uuidSchema,
  zoneId: uuidSchema.optional(),
  locationId: uuidSchema.optional(),
  ownerId: uuidSchema.optional(),
});
export const cycleCountReading = z.strictObject({
  stage: z.enum(["conteo", "reconteo"]),
  quantity: countedQty,
});
export const cycleCountSession = z.object({
  id: uuidSchema,
  warehouse: z.string(),
  zone: z.string().nullable(),
  location: z.string().nullable(),
  owner: z.string().nullable(),
  status: z.enum(["abierta", "en_reconteo", "conciliada", "cerrada"]),
  openedAt: z.iso.datetime(),
  rowVersion: rowVersionSchema,
  total: z.number().int(),
  pending: z.number().int(),
});
export const cycleCountLine = z.object({
  id: uuidSchema,
  location: z.string(),
  lpn: z.string(),
  description: z.string(),
  uom: z.string(),
  stage: z.enum(["conteo", "reconteo", "completa"]),
  canCount: z.boolean(),
  stale: z.boolean(),
  expected: z.string().nullable(),
  first: z.string().nullable(),
  second: z.string().nullable(),
  difference: z.string().nullable(),
});
export const cycleCountDetail = cycleCountSession.extend({
  lines: z.array(cycleCountLine),
});

export const adjustmentCause = z.enum([
  "merma",
  "dano",
  "caducidad",
  "error_conteo",
  "hallazgo",
]);
export const adjustmentInput = z.strictObject({
  countLineId: uuidSchema,
  versionId: uuidSchema,
  cause: adjustmentCause,
});
export const stockAdjustment = z.object({
  id: uuidSchema,
  lpn: z.string(),
  warehouse: z.string(),
  delta: z.string(),
  uom: z.string(),
  cause: adjustmentCause,
  status: z.enum(["solicitado", "aprobado"]),
  rowVersion: rowVersionSchema,
});
export const adjustmentApproval = z.strictObject({
  grossWeightKg: positiveQty.optional(),
});
