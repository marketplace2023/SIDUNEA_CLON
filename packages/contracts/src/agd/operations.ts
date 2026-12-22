import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { positiveQty, setupPageQuery } from "./setup.js";

export const custodyQuery = setupPageQuery.extend({
  contractId: uuidSchema.optional(),
});
export const inspectionQuery = z.strictObject({ custodyId: uuidSchema });
export const inspectionInput = inspectionQuery.extend({
  result: z.enum(["conforme", "hallazgo"]),
  notes: z.string().trim().min(5).max(1000),
});
export const inspection = inspectionInput.extend({
  id: uuidSchema,
  createdAt: z.iso.datetime(),
  createdBy: uuidSchema,
});
export const custodyStock = z.object({
  id: uuidSchema,
  contractId: uuidSchema,
  code: z.string(),
  lot: z.string(),
  goods: z.string(),
  uom: z.string(),
  balance: z.string(),
  available: z.string(),
  reserved: z.string(),
});
export const reservationInput = z.strictObject({
  requestId: uuidSchema,
  custodyId: uuidSchema,
  quantity: positiveQty,
  reason: z.string().trim().min(3).max(500),
});
export const reservation = z.object({
  id: uuidSchema,
  custodyId: uuidSchema,
  quantity: z.string(),
  reason: z.string(),
  status: z.enum(["activa", "liberada", "vencida"]),
  expiresAt: z.iso.datetime(),
  rowVersion: rowVersionSchema,
});
export const reservationQuery = setupPageQuery.extend({
  custodyId: uuidSchema.optional(),
});

const chargeBasis = z.enum(["unidad", "unidad_dia"]);
export const chargeRate = z.object({
  id: uuidSchema,
  concept: z.string(),
  chargeBasis,
  unitPrice: z.string(),
  uomCode: z.string().nullable(),
});
export const chargeOptions = z.object({
  currency: z.string(),
  rates: z.array(chargeRate),
});
export const chargeInput = z
  .strictObject({
    contractId: uuidSchema,
    from: z.iso.date(),
    through: z.iso.date(),
    rateIds: z.array(uuidSchema).min(1).max(30),
  })
  .refine((value) => value.from <= value.through)
  .refine((value) => new Set(value.rateIds).size === value.rateIds.length);
export const charge = z.object({
  id: uuidSchema,
  custodyCode: z.string(),
  concept: z.string(),
  chargeBasis,
  quantity: z.string(),
  from: z.iso.date().nullable(),
  through: z.iso.date().nullable(),
  days: z.number().int().nullable(),
  unitPrice: z.string(),
  currency: z.string(),
  amount: z.string(),
  status: z.enum(["calculado", "aprobado", "facturado", "anulado"]),
  calculation: z.object({
    dayCountRule: z
      .enum(["calendario_entrada_incluida", "periodos_24h"])
      .nullable(),
    segments: z.array(
      z.object({
        from: z.iso.date(),
        through: z.iso.date(),
        quantity: z.string(),
        days: z.number().int(),
      }),
    ),
  }),
  rowVersion: rowVersionSchema,
});
export const chargeResult = z.object({
  items: z.array(charge),
  total: z.string(),
  currency: z.string(),
});
