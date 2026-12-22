import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";

export const positiveQty = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,13})(?:\.\d{1,4})?$/)
  .refine((value) => Number(value) > 0);
const money = z.string().regex(/^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/);
const label = z.string().trim().min(2).max(150);
const code = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/);
const uom = z.string().trim().min(1).max(20);
export const dayCount = z.enum(["calendario_entrada_incluida", "periodos_24h"]);
export const facility = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
});
export const setupPageQuery = pageQuerySchema.extend({
  cursor: uuidSchema.optional(),
});

export const siteInput = z.strictObject({
  recintoId: uuidSchema,
  releaseValidityHours: z.number().int().min(1).max(168).optional(),
  capacityUnits: positiveQty,
  capacityUom: uom,
});
export const siteEdit = siteInput.omit({ recintoId: true });
export const site = z.object({
  id: uuidSchema,
  recintoId: uuidSchema,
  recintoName: z.string(),
  releaseValidityHours: z.number().int(),
  capacityUnits: z.string(),
  capacityUom: z.string(),
  reservedUnits: z.string(),
  occupiedUnits: z.string(),
  authorized: z.boolean(),
  rowVersion: rowVersionSchema,
});
export const siteSetup = z.object({
  facilities: z.array(facility),
  sites: z.array(site),
});

export const zoneKind = z.enum([
  "recepcion",
  "almacenaje",
  "cuarentena",
  "preparacion",
  "despacho",
]);
export const warehouseInput = z.strictObject({
  recintoId: uuidSchema,
  code,
  name: label,
});
export const zoneInput = z.strictObject({
  warehouseId: uuidSchema,
  code,
  kind: zoneKind,
});
export const locationEdit = z.strictObject({
  maxHandlingUnits: z.number().int().min(1).max(1000000),
  maxWeightKg: positiveQty.nullable().default(null),
  blockedReason: z.string().trim().min(3).max(600).nullable().default(null),
});
export const locationInput = locationEdit.extend({ zoneId: uuidSchema, code });
export const location = z.object({
  id: uuidSchema,
  code: z.string(),
  maxHandlingUnits: z.number().int(),
  maxWeightKg: z.string().nullable(),
  blockedReason: z.string().nullable(),
  rowVersion: rowVersionSchema,
});
export const zone = z.object({
  id: uuidSchema,
  code: z.string(),
  kind: zoneKind,
  locations: z.array(location),
});
export const warehouse = z.object({
  id: uuidSchema,
  recintoId: uuidSchema,
  code: z.string(),
  name: z.string(),
  zones: z.array(zone),
});
export const layout = z.object({
  facilities: z.array(facility),
  warehouses: z.array(warehouse),
});

export const contractSourceInput = z.strictObject({
  sellerOrderId: uuidSchema,
});
export const sourceOrder = z.object({
  id: uuidSchema,
  code: z.string(),
  customer: z.string(),
  currency: z.string(),
});
export const contractEdit = z
  .strictObject({
    siteId: uuidSchema,
    goodsDescription: z.string().trim().min(3).max(3000),
    declaredValue: money,
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
    dayCountRule: dayCount.default("calendario_entrada_incluida"),
    signedDocumentVersionId: uuidSchema.nullable().default(null),
  })
  .refine(
    (value) => value.endsOn > value.startsOn,
    "El fin del contrato debe ser posterior al inicio.",
  );
export const contractStatus = z.enum([
  "borrador",
  "en_revision",
  "vigente",
  "reemplazado",
  "vencido",
  "terminado",
  "anulado",
]);
export const contractRate = z.object({
  concept: z.string(),
  chargeBasis: z.enum(["unidad", "unidad_dia", "servicio", "peso"]),
  unitPrice: z.string(),
  uomCode: z.string().nullable(),
});
export const contract = z.object({
  id: uuidSchema,
  code: z.string(),
  sellerOrderId: uuidSchema,
  sellerOrderCode: z.string(),
  customer: z.string(),
  siteId: uuidSchema.nullable(),
  siteName: z.string().nullable(),
  capacityUom: z.string().nullable(),
  goodsDescription: z.string(),
  declaredValue: z.string().nullable(),
  currency: z.string(),
  startsOn: z.iso.date().nullable(),
  endsOn: z.iso.date().nullable(),
  dayCountRule: dayCount,
  signedDocumentVersionId: uuidSchema.nullable(),
  signedDocumentId: uuidSchema.nullable(),
  status: contractStatus,
  sourceTerms: z.array(z.string()),
  rates: z.array(contractRate),
  draftedBy: uuidSchema.nullable(),
  rowVersion: rowVersionSchema,
});
export const contractEvidence = z.object({
  id: uuidSchema,
  documentId: uuidSchema,
  title: z.string(),
  version: z.number().int(),
});

export const inboundLineInput = z.strictObject({
  description: label,
  quantity: positiveQty,
  uom,
  blReference: z.string().trim().max(100).nullable().default(null),
});
export const inboundEdit = z.strictObject({
  expectedAt: z.iso.datetime({ offset: true }),
  origin: label,
  lines: z.array(inboundLineInput).min(1).max(50),
});
export const inboundInput = inboundEdit.extend({ contractId: uuidSchema });
export const inbound = z.object({
  id: uuidSchema,
  code: z.string(),
  contractId: uuidSchema,
  contractCode: z.string(),
  siteName: z.string().nullable(),
  expectedAt: z.iso.datetime(),
  origin: z.string(),
  lines: z.array(inboundLineInput),
  status: z.enum([
    "borrador",
    "autorizada",
    "en_recepcion",
    "recibida",
    "cerrada",
    "cancelada",
  ]),
  authorizedAt: z.iso.datetime().nullable(),
  rowVersion: rowVersionSchema,
});
