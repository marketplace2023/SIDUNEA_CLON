import { positiveQty } from "../agd/setup.js";
import { z } from "zod";
const id = z.uuid(),
  day = z.iso.date(),
  name = z.string().trim().min(2).max(170),
  code = z.string().trim().min(1).max(40).toUpperCase(),
  currency = z.string().regex(/^[A-Z]{3}$/),
  amount = z
    .string()
    .regex(/^\d{1,15}(\.\d{1,2})?$/)
    .refine((x) => Number(x) > 0),
  reason = z.string().trim().min(5).max(500);
const range = z
  .strictObject({ from: day, until: day })
  .refine((x) => x.from <= x.until);
const source = z
  .strictObject({ ids: z.array(id).min(1).max(200) })
  .refine((x) => new Set(x.ids).size === x.ids.length);
const decision = z
  .strictObject({ approve: z.boolean(), reason: reason.optional() })
  .refine((x) => x.approve || x.reason);
const note = z.strictObject({ amount, reason });
const empty = z.strictObject({});
export const movement = z.strictObject({
  date: day,
  reference: name,
  amount,
  description: name.optional(),
});
export const inputs = {
  withhold: z.strictObject({
    invoiceId: id,
    number: code,
    concept: z.enum(["iva", "islr"]),
    base: amount,
    rate: z.string().regex(/^(0(\.\d{1,6})?|1(\.0{1,6})?)$/),
    date: day,
    versionId: id,
  }),
  book: z
    .strictObject({
      kind: z.enum(["compras", "ventas"]),
      from: day,
      until: day,
    })
    .refine((x) => x.until >= x.from),
  seal: z.strictObject({ reason: reason.optional() }),
  file: z.strictObject({
    bookId: id,
    obligationId: id,
    versionId: id,
    date: day,
    total: z.string().regex(/^\d{1,15}(\.\d{1,2})?$/),
  }),
  certificate: z.strictObject({
    custodyId: id,
    quantity: positiveQty,
    until: day,
  }),
  issueCertificate: z.strictObject({ versionId: id }),
  pledge: z.strictObject({
    certificateId: id,
    creditorId: id,
    quantity: positiveQty,
    amount,
    currency,
    due: day,
  }),
  activate: z.strictObject({ versionId: id }),
  release: z.strictObject({ versionId: id }),
  rating: z.strictObject({
    rating: z.number().int().min(1).max(5),
    comment: name,
  }),
  dispute: z.strictObject({ reason, amount }),
  resolve: z.strictObject({ reason }),
  moderate: decision,
  period: range,
  account: z.strictObject({
    code,
    name,
    kind: z.enum([
      "activo",
      "pasivo",
      "patrimonio",
      "ingreso",
      "gasto",
      "orden",
    ]),
  }),
  center: z.strictObject({ code, name }),
  rule: z
    .strictObject({
      event: z.enum([
        "factura",
        "cobro",
        "nota_credito",
        "nota_debito",
        "comision",
        "factura_proveedor",
        "pago_proveedor",
      ]),
      debit: id,
      credit: id,
      center: id.optional(),
    })
    .refine((x) => x.debit !== x.credit),
  bank: z.strictObject({
    name,
    currency,
    ending: z.string().regex(/^\d{4}$/),
    account: id,
  }),
  rate: z
    .strictObject({
      from: day,
      until: day,
      rate: z.string().regex(/^(0(\.\d{1,6})?|1(\.0{1,6})?)$/),
    })
    .refine((x) => x.from <= x.until),
  execute: z.strictObject({
    itemId: id,
    quantity: z
      .string()
      .regex(/^\d{1,14}(\.\d{1,4})?$/)
      .refine((x) => Number(x) > 0),
    date: day,
    versionId: id,
  }),
  accept: decision,
  charges: source,
  executions: source,
  issue: z.strictObject({ due: day, versionId: id.optional() }),
  credit: note,
  debit: note,
  payment: z.strictObject({
    requestId: id,
    invoiceId: id,
    bank: name,
    reference: name,
    currency,
    amount,
    date: day,
    versionId: id,
  }),
  review: decision,
  statement: z.strictObject({
    bankId: id,
    versionId: id,
    lines: z.array(movement).min(1).max(500),
  }),
  reconcile: z.strictObject({
    lineId: id,
    paymentId: id,
    reason: reason.optional(),
  }),
  post: empty,
  reverse: z.strictObject({ reason }),
  close: empty,
  settle: z
    .strictObject({ from: day, until: day, currency })
    .refine((x) => x.from <= x.until),
  confirm: empty,
};
export type Action = keyof typeof inputs;
export type Command = {
  [K in Action]: { kind: K; body: z.output<(typeof inputs)[K]>; id: string };
}[Action];
export const saved = z.object({ id, status: z.string() });
export const row = z.object({
  id,
  title: z.string(),
  detail: z.string().nullish(),
  status: z.string().nullish(),
  currency: z.string().nullish(),
  amount: z.string().nullish(),
  balance: z.string().nullish(),
  parent: z.string().nullish(),
  doc: id.nullish(),
  kind: z.string().nullish(),
  mine: z.boolean().optional(),
});
export const extras = z.object({
  books: z.array(row),
  entriesFiscal: z.array(row),
  withholdings: z.array(row),
  returns: z.array(row),
  obligations: z.array(row),
  certificates: z.array(row),
  pledges: z.array(row),
  custodys: z.array(row),
  creditors: z.array(row),
  sellers: z.array(row),
  reviews: z.array(row),
  disputes: z.array(row),
  documents: z.array(row),
});
export const workspace = z.object({
  extra: extras,
  lots: z.array(row),
  documents: z.array(row),
  invoices: z.array(row),
  payments: z.array(row),
  accounts: z.array(row),
  centers: z.array(row),
  rules: z.array(row),
  periods: z.array(row),
  entries: z.array(row),
  trial: z.array(row),
  banks: z.array(row),
  statements: z.array(row),
  commissions: z.array(row),
  settlements: z.array(row),
  orders: z.array(row),
  executions: z.array(row),
  rates: z.array(row),
});
