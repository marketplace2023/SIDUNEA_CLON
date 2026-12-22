import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { positiveQty, setupPageQuery } from "./setup.js";

const text = z.string().trim().min(2).max(150);
export const receiptStatus = z.enum([
  "abierta",
  "contada",
  "confirmada",
  "anulada",
]);
export const stockStatus = z.enum([
  "recepcion",
  "disponible",
  "cuarentena",
  "preparado",
  "despachado",
  "baja",
]);
export const countedQty = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,13})(?:\.\d{1,4})?$/);

export const arrivalInput = z.strictObject({
  warehouseId: uuidSchema,
  vehiclePlate: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[A-Za-z0-9 -]+$/),
  driverName: text,
  driverNationalId: z.string().trim().min(3).max(40),
  transportDocument: text,
  verified: z.literal(true),
});
export const warehouseChoice = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
});
export const arrivalOrder = z.object({
  id: uuidSchema,
  code: z.string(),
  siteName: z.string(),
  recintoId: uuidSchema,
  expectedAt: z.iso.datetime(),
  status: z.enum(["autorizada", "en_recepcion", "recibida", "cerrada"]),
  rowVersion: rowVersionSchema,
  warehouses: z.array(warehouseChoice),
  receiptId: uuidSchema.nullable(),
});
export const confirmInput = z.strictObject({
  carrierRepresentative: text,
  receivedSeal: z.string().trim().min(1).max(48).toUpperCase().optional(),
  remarks: z.string().trim().max(1500).optional(),
  storageLocationId: uuidSchema.optional(),
  quarantineLocationId: uuidSchema.optional(),
});
export const signedActInput = z.strictObject({ versionId: uuidSchema });

export const countInput = z
  .strictObject({
    lineId: uuidSchema,
    stage: z.enum(["conteo", "reconteo"]),
    quantity: countedQty,
    damaged: countedQty,
    photoVersionIds: z.array(uuidSchema).max(6).default([]),
  })
  .refine(
    (row) => Number(row.damaged) <= Number(row.quantity),
    "Los dañados no pueden superar lo contado.",
  )
  .refine(
    (row) => new Set(row.photoVersionIds).size === row.photoVersionIds.length,
    "Cada foto se adjunta una sola vez.",
  );
export const photoQuery = z.object({ lineId: uuidSchema });
export const countPhoto = z.object({ versionId: uuidSchema });
export const blindLine = z.object({
  id: uuidSchema,
  lineNo: z.number().int(),
  description: z.string(),
  uom: z.string(),
  stage: z.enum(["conteo", "reconteo", "completa"]),
  canCount: z.boolean(),
});
export const blindReceipt = z.object({
  id: uuidSchema,
  code: z.string(),
  warehouse: z.string(),
  status: receiptStatus,
  rowVersion: rowVersionSchema,
  lines: z.array(blindLine),
});
export const countList = setupPageQuery;

export const ssccCode = z
  .string()
  .regex(/^\d{18}$/)
  .refine((code) => {
    const digits = Array.from(code, Number);
    const sum = digits
      .slice(0, 17)
      .reduce(
        (total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1),
        0,
      );
    return (10 - (sum % 10)) % 10 === digits[17];
  }, "El dígito verificador del SSCC-18 no coincide.");

export const scannedSscc = z
  .string()
  .trim()
  .transform((value) => {
    const scan = value.replace(/^\]C1/, "");
    if (scan.startsWith("(00)")) return scan.slice(4);
    return /^00\d{18}$/.test(scan) ? scan.slice(2) : scan;
  })
  .pipe(ssccCode);
export const ssccInput = z.strictObject({ sscc: scannedSscc });

export const handlingUnit = z.object({
  id: uuidSchema,
  lpn: z.string(),
  sscc: ssccCode.nullable().optional(),
  lot: z.string(),
  description: z.string(),
  quantity: z.string(),
  uom: z.string(),
  stockStatus,
  location: z.string().nullable(),
  warehouseId: uuidSchema,
  rowVersion: rowVersionSchema,
  openQuarantine: z
    .object({ id: uuidSchema, reason: z.string() })
    .nullable()
    .optional(),
});
export const unitsQuery = setupPageQuery.extend({
  receiptId: uuidSchema.optional(),
  lpn: z.string().trim().max(48).optional(),
  sscc: scannedSscc.optional(),
});
export const kardexQuery = setupPageQuery
  .extend({
    ownerId: uuidSchema.optional(),
    owner: z.string().trim().min(1).max(150).optional(),
    lot: z.string().trim().min(1).max(150).optional(),
    lpn: z.string().trim().min(1).max(48).toUpperCase().optional(),
    from: z.iso.date().optional(),
    through: z.iso.date().optional(),
  })
  .refine(({ from, through }) => !from || !through || from <= through, {
    path: ["through"],
    message: "La fecha final debe ser igual o posterior a la inicial.",
  });
export const kardexMovement = z.object({
  id: uuidSchema,
  performedAt: z.iso.datetime(),
  warehouse: z.string(),
  owner: z.string().nullable(),
  ownerId: uuidSchema,
  lot: z.string(),
  lpn: z.string(),
  kind: z.enum([
    "entrada",
    "ubicacion",
    "cambio_estado",
    "preparacion",
    "salida",
    "devolucion",
    "ajuste",
    "division",
    "union",
  ]),
  delta: z.string(),
  balance: z.string(),
  uom: z.string(),
  fromLocation: z.string().nullable(),
  toLocation: z.string().nullable(),
  fromStatus: stockStatus.nullable(),
  toStatus: stockStatus.nullable(),
  reason: z.string().nullable(),
});
export const putawayInput = z.strictObject({
  locationId: uuidSchema,
  grossWeightKg: positiveQty.optional(),
});
export const splitInput = z.strictObject({
  quantity: positiveQty,
  weights: z
    .strictObject({
      remainingKg: positiveQty,
      splitKg: positiveQty,
    })
    .optional(),
});
export const splitResult = z.object({
  original: handlingUnit,
  child: handlingUnit,
});
export const placementChoice = z.object({
  id: uuidSchema,
  code: z.string(),
  zone: z.string(),
  kind: z.enum(["almacenaje", "cuarentena"]),
  maxUnits: z.number().int(),
  usedUnits: z.number().int(),
  maxWeightKg: z.string().nullable(),
});
const quarantineNote = z.string().trim().min(5).max(1000);
export const quarantineInput = z.strictObject({
  reason: quarantineNote,
  locationId: uuidSchema.optional(),
});
export const quarantineResolutionInput = z.strictObject({
  locationId: uuidSchema,
  versionId: uuidSchema,
  resolution: quarantineNote,
});
export const quarantineEvidence = z.object({
  id: uuidSchema,
  title: z.string(),
});
export const actCount = z.object({
  quantity: z.string(),
  damaged: z.string(),
  photoVersionIds: z.array(uuidSchema),
});
export const actLine = z.object({
  lineNo: z.number().int(),
  description: z.string(),
  uom: z.string(),
  blReference: z.string().nullable(),
  expected: z.string(),
  received: z.string(),
  damaged: z.string(),
  first: actCount,
  second: actCount.nullable(),
  lot: z.string().nullable(),
  custody: z.string().nullable(),
});
export const actDiscrepancy = z.object({
  code: z.string(),
  lineNo: z.number().int(),
  kind: z.enum(["faltante", "sobrante", "dano"]),
  quantity: z.string(),
});
export const actSnapshot = z.object({
  code: z.string(),
  orderCode: z.string(),
  receiptCode: z.string(),
  warehouse: z.string(),
  confirmedAt: z.iso.datetime(),
  carrierRepresentative: z.string(),
  receivedSeal: z.string().nullish(),
  codecoReference: z.string().nullish(),
  coarri: z
    .object({
      reference: z.string(),
      voyage: z.string(),
      container: z.string(),
      seal: z.string().nullable(),
      sealMismatch: z.boolean().nullable(),
    })
    .nullish(),
  vehiclePlate: z.string(),
  transportDocument: z.string(),
  remarks: z.string().nullable(),
  lines: z.array(actLine),
  discrepancies: z.array(actDiscrepancy),
});
export const receptionAct = actSnapshot.extend({
  id: uuidSchema,
  receiptId: uuidSchema,
  pdfReady: z.boolean(),
  signedVersionId: uuidSchema.nullable(),
  rowVersion: rowVersionSchema,
});
export const receptionReview = z.object({
  receiptId: uuidSchema,
  warehouseId: uuidSchema,
  status: receiptStatus,
  act: receptionAct.nullable(),
});
