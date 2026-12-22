import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
export { saved } from "./cases.js";
const label = z.string().trim().min(2).max(120);
const code = label.toUpperCase();
const note = z.string().trim().min(5).max(1000);
const s = z.string();
// Comprobante bancario del boletín: planilla de pago o comprobante de SIDUNEA.
export const receiptTypes = [
  "AGD-SID-DOC-INF-016",
  "AGD-SEN-DOC-INF-008",
] as const;
export const paymentInput = z.strictObject({
  bank: code,
  operation: code,
  securityCode: code,
  paidOn: z.iso.date(),
  amount: s.regex(/^\d{1,16}(\.\d{1,2})?$/).refine((x) => Number(x) > 0),
  currency: s
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
  officialNumber: code.optional(),
  versionId: id,
});
export const paymentDecision = z
  .strictObject({ confirm: z.boolean(), note: note.optional() })
  .refine((b) => b.confirm || !!b.note);
export const payment = z.object({
  id,
  bank: s,
  operation: s,
  securityCode: s,
  paidOn: s,
  amount: s,
  currency: s,
  equivalent: s,
  // Equivalente pagado menos el total del boletín interno.
  difference: s,
  officialNumber: s.nullable(),
  status: z.enum(["por_confirmar", "confirmado", "rechazado"]),
  note: s.nullable(),
  mine: z.boolean(),
  versionId: id,
});
export const exitPass = z.object({
  id,
  number: s,
  quantity: s,
  used: s,
  uom: s,
  issuedAt: s,
  official: s.nullable(),
  // Solo en exportación.
  validation: s.nullable(),
  valid: z.boolean(),
});
export const pendingBulletin = z.object({
  id,
  number: s,
  kind: s,
  currency: s,
  total: s,
  issuedAt: s,
  case: s,
  caseId: id,
  declaration: s,
  bill: s,
  payment: payment.nullable(),
});
export const bulletinList = z.object({ bulletins: z.array(pendingBulletin) });
