import { z } from "zod";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";

const currency = z.string().regex(/^[A-Z]{2,3}$/);
export const catalogs = z.enum([
  "uom",
  "currencies",
  "holidays",
  "exchange-rates",
]);
export const newRate = z
  .strictObject({
    fromCurrency: currency,
    toCurrency: currency,
    rate: z.string().regex(/^\d{1,10}(?:\.\d{1,10})?$/),
    validOn: z.iso.date(),
    source: z.string().trim().min(1).max(200),
    documentId: uuidSchema.optional(),
  })
  .refine(
    (value) =>
      value.fromCurrency !== value.toCurrency && Number(value.rate) > 0,
  );
export const rateResult = z.object({
  id: uuidSchema,
  fromCurrency: currency,
  toCurrency: currency,
  rate: z.string(),
  validOn: z.iso.date(),
  source: z.string(),
  documentId: uuidSchema.nullable(),
  approvedBy: uuidSchema.nullable(),
  rowVersion: rowVersionSchema,
});
