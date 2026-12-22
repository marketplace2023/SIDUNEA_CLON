import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
const label = z.string().trim().min(1).max(160);
const reference = label.toUpperCase();
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);
const amount = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const date = z.iso.date();
const note = z.string().trim().min(5).max(1200);
export const saved = z.object({ id });
export const decision = z
  .strictObject({ approve: z.boolean(), note: note.optional() })
  .refine((b) => b.approve || !!b.note);
export const reason = z.strictObject({ reason: note });
export const ruleInput = z
  .strictObject({
    code: reference,
    name: label,
    concept: z.enum(["tasa", "iva", "unidad_tributaria"]),
    formula: z.enum([
      "cif",
      "cif_mas_arancel",
      "cif_mas_arancel_y_tasa",
      "fijo",
    ]),
    rate: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,6})?$/)
      .optional(),
    fixed: amount.optional(),
    currency: currency.optional(),
    source: note,
    from: date,
    until: date.optional(),
  })
  .refine(
    (r) =>
      (!r.until || r.until >= r.from) &&
      (r.formula === "fijo"
        ? !!r.fixed && !!r.currency && !r.rate
        : !!r.rate && !r.fixed && !r.currency) &&
      (r.concept === "iva" || ["cif", "fijo"].includes(r.formula)) &&
      (r.concept !== "unidad_tributaria" ||
        (r.formula === "fijo" && Number(r.fixed) > 0)),
  );
export const evidenceInput = z
  .strictObject({
    obligationId: id,
    kind: z.enum(["comprobante_tributo", "acuse"]),
    reference,
    amount: amount.optional(),
    currency: currency.optional(),
    issuedOn: date,
    versionId: id,
  })
  .refine((b) =>
    b.kind === "acuse" ? !b.amount && !b.currency : !!b.amount && !!b.currency,
  );
export const obligationInput = z
  .strictObject({
    code: reference,
    concept: label,
    from: date,
    until: date,
    due: date,
  })
  .refine((b) => b.until >= b.from);
export const requestInput = z
  .strictObject({
    reference,
    received: date,
    due: date,
    subject: label,
    versionId: id,
  })
  .refine((b) => b.received <= b.due);
export const responseInput = z.strictObject({ versionId: id });
const s = z.string(),
  nullable = s.nullable();
const rule = z.object({
  id,
  owner: id,
  code: s,
  name: s,
  concept: s,
  formula: s,
  rate: nullable,
  fixed: nullable,
  currency: nullable,
  source: s,
  from: s,
  until: nullable,
  status: s,
  version: z.number(),
});
export const run = z.object({
  id,
  caseId: id,
  declarationId: id,
  code: s,
  currency: s,
  cif: s,
  total: s,
  on: s,
  lines: z.array(
    z.object({
      ruleId: id.nullable(),
      base: s,
      amount: s,
      rate: nullable,
      concept: s,
      version: z.number().nullable(),
      code: s,
    }),
  ),
});
const item = z.object({
  id,
  code: s,
  title: s,
  due: s,
  status: s,
  period: nullable,
  versionId: id.nullish(),
  responseId: id.nullish(),
});
export const workspace = z.object({
  cases: z.array(
    z.object({
      id,
      code: s,
      owner: id,
      condition: z.enum(["desconocido", "cumple", "no_cumple", "no_aplica"]),
    }),
  ),
  documents: z.array(z.object({ id, title: s, type: s })),
  rules: z.array(rule),
  runs: z.array(run),
  evidence: z.array(
    z.object({
      id,
      obligationId: id,
      kind: s,
      reference: s,
      amount: nullable,
      currency: nullable,
      issuedOn: s,
      versionId: id,
      status: s,
      note: nullable,
    }),
  ),
  obligations: z.array(item),
  requests: z.array(item),
});
