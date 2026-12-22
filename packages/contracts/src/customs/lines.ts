import { z } from "zod";
import { positiveQty as qty } from "../agd/setup.js";
const label = z.string().trim().min(1).max(180);
const money = z.string().regex(/^\d{1,14}(\.\d{1,2})?$/);
export const country = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/);
export const totals = { fob: money, freight: money, insurance: money };
export const line = z.strictObject({
  ...totals,
  description: label,
  quantity: qty,
  uom: label.toUpperCase(),
  weight: qty,
  tariff: z.string().regex(/^\d{8,10}$/),
});
