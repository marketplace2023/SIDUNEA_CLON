import { z } from "zod";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";
import { chargeBasis, publicListing, slug } from "./catalog.js";

const name = z.string().trim().min(3).max(180);
const details = z.string().trim().min(3).max(4000);
export const currency = z.string().regex(/^[A-Z]{2,3}$/);
export const unitAmount = z.string().regex(/^\d{1,14}(?:\.\d{1,6})?$/);
export const decimalQuantity = z
  .string()
  .regex(/^\d{1,14}(?:\.\d{1,4})?$/)
  .refine((value) => /[1-9]/.test(value));
const totalAmount = z.string().regex(/^\d{1,16}\.\d{2}$/);
const days = z.number().int().min(1).max(3660).nullable().default(null);
export const listingPrice = z.object({
  offerId: uuidSchema,
  currency,
  amount: unitAmount,
  chargeBasis,
  minimum: decimalQuantity,
  validFrom: z.iso.date(),
  validUntil: z.iso.date().nullable(),
});
export const publicSlot = z.object({
  id: uuidSchema,
  start: z.iso.datetime(),
  end: z.iso.datetime(),
  available: z.string(),
});
export const purchasableListing = publicListing.extend({
  requiresSlot: z.boolean(),
  slots: z.array(publicSlot),
});
export const supplierOption = z.object({
  slug,
  headline: z.string(),
  coverage: z.array(z.string()),
});
export const rfqBody = z.strictObject({
  subject: name,
  requirements: details,
  respondBy: z.iso.datetime(),
  sellers: z
    .array(slug)
    .min(1)
    .max(10)
    .refine((items) => new Set(items).size === items.length),
});
const rfqStatus = z.enum([
  "abierta",
  "respondida",
  "adjudicada",
  "vencida",
  "cancelada",
]);
export const rfqRecord = z.object({
  id: uuidSchema,
  code: z.string(),
  subject: z.string(),
  requirements: z.string(),
  respondBy: z.iso.datetime(),
  status: rfqStatus,
  rowVersion: rowVersionSchema,
});
export const invitationRecord = rfqRecord.omit({ status: true }).extend({
  supplier: z.string(),
  status: z.enum(["enviada", "respondida", "declinada", "cerrada", "vencida"]),
});
export const quoteLineBody = z
  .strictObject({
    description: name,
    chargeBasis,
    quantity: decimalQuantity,
    days,
    unitPrice: unitAmount,
  })
  .refine(
    (line) => (line.chargeBasis === "unidad_dia") === (line.days !== null),
    {
      path: ["days"],
      message: "Indica los días para una tarifa por unidad y día.",
    },
  )
  .refine(
    (line) => line.chargeBasis !== "servicio" || Number(line.quantity) === 1,
    {
      path: ["quantity"],
      message: "Un servicio de precio fijo se cotiza con cantidad 1.",
    },
  );
export const quotationBody = z.strictObject({
  currency,
  validUntil: z.iso.datetime(),
  terms: details,
  lines: z.array(quoteLineBody).min(1).max(50),
});
export const quoteLine = quoteLineBody.safeExtend({
  id: uuidSchema,
  total: totalAmount,
});
export const quotation = z.object({
  id: uuidSchema,
  invitationId: uuidSchema,
  code: z.string(),
  supplier: z.string(),
  version: z.number().int().positive(),
  currency,
  total: totalAmount,
  validUntil: z.iso.datetime(),
  terms: z.string(),
  rowVersion: rowVersionSchema,
  status: z.enum([
    "emitida",
    "reemplazada",
    "aceptada",
    "rechazada",
    "vencida",
  ]),
  lines: z.array(quoteLine),
});
export const rfqDetail = rfqRecord.extend({
  invitations: z.array(invitationRecord),
  quotations: z.array(quotation),
});
export const receivedRfq = invitationRecord.extend({
  quotations: z.array(quotation),
});
export const purchaseList = pageQuerySchema.extend({
  cursor: uuidSchema.optional(),
});

export const offerSelection = z.strictObject({
  listingSlug: slug,
  offerId: uuidSchema,
  quantity: decimalQuantity,
  days,
  slotId: uuidSchema.nullable().default(null),
});
export const cartItemBody = z.discriminatedUnion("source", [
  offerSelection.extend({ source: z.literal("offer") }),
  z.strictObject({ source: z.literal("quotation"), quotationId: uuidSchema }),
]);
export const cartAmount = z.object({
  id: uuidSchema,
  listingId: uuidSchema.nullable(),
  listingSlug: slug.nullable(),
  sellerId: uuidSchema,
  quotationId: uuidSchema.nullable(),
  slotId: uuidSchema.nullable(),
  supplier: z.string(),
  description: z.string(),
  quantity: decimalQuantity,
  days: z.number().int().nullable(),
  price: listingPrice.nullable(),
  total: totalAmount,
});
export const cart = z.object({
  id: uuidSchema,
  currency,
  rowVersion: rowVersionSchema,
  total: totalAmount,
  items: z.array(cartAmount),
});
export const priceUpdate = z.strictObject({
  offerId: uuidSchema,
  quantity: decimalQuantity,
  days,
  slotId: uuidSchema.nullable().default(null),
});
export const confirmBody = z.strictObject({
  cartId: uuidSchema,
  rowVersion: rowVersionSchema,
});

export const orderStatus = z.enum([
  "confirmado",
  "en_ejecucion",
  "cumplido",
  "cancelado",
]);
export const orderLine = z.object({
  id: uuidSchema,
  description: z.string(),
  executor: z.string(),
  chargeBasis,
  quantity: decimalQuantity,
  days: z.number().int().nullable(),
  uom: z.string().nullable(),
  unitPrice: unitAmount,
  total: totalAmount,
});
export const sellerOrder = z.object({
  id: uuidSchema,
  code: z.string(),
  supplier: z.string(),
  customer: z.string(),
  currency,
  total: totalAmount,
  status: orderStatus,
  cancelReason: z.string().nullable(),
  rowVersion: rowVersionSchema,
  items: z.array(orderLine),
  payment: z.literal("pendiente"),
  custody: z.enum(["sin_iniciar", "no_aplica"]),
  customs: z.enum(["sin_iniciar", "no_aplica"]),
});
export const order = z.object({
  id: uuidSchema,
  code: z.string(),
  currency,
  total: totalAmount,
  status: orderStatus,
  confirmedAt: z.iso.datetime(),
  sellerOrders: z.array(sellerOrder),
});
