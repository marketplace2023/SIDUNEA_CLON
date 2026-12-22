import { z } from "zod";
const id = z.uuid(),
  name = z.string().trim().min(2).max(180),
  currency = z.string().regex(/^[A-Z]{3}$/),
  day = z.iso.date(),
  empty = z.strictObject({});
const positive = (pattern: RegExp) =>
  z
    .string()
    .regex(pattern)
    .refine((v) => Number(v) > 0);
const amount = positive(/^\d{1,15}(\.\d{1,2})?$/),
  quantity = positive(/^\d{1,13}(\.\d{1,4})?$/),
  price = positive(/^\d{1,13}(\.\d{1,6})?$/);
const line = z.strictObject({ description: name, quantity, price });
export const inputs = {
  limit: z.strictObject({
    roleId: id,
    operation: z.enum(["compra", "pago"]),
    currency,
    amount,
  }),
  supplier: z.strictObject({
    name,
    taxId: name.toUpperCase(),
    country: z.string().regex(/^[A-Z]{2}$/),
  }),
  request: z.strictObject({
    centerId: id,
    justification: z.string().trim().min(5).max(500),
    currency,
    lines: z.array(line).min(1).max(100),
  }),
  order: z.strictObject({ requestId: id, supplierId: id }),
  approve: empty,
  receive: z.strictObject({ versionId: id, lineId: id, quantity }),
  bill: z.strictObject({
    orderId: id,
    supplierId: id,
    number: name.toUpperCase(),
    currency,
    subtotal: amount,
    tax: z
      .string()
      .regex(/^\d{1,15}(\.\d{1,2})?$/)
      .default("0"),
    dueOn: day,
    versionId: id,
    lines: z
      .array(z.strictObject({ lineId: id, quantity, price }))
      .min(1)
      .max(100),
  }),
  approveBill: empty,
  prepare: z.strictObject({ billId: id, amount }),
  authorize: empty,
  execute: z.strictObject({
    bankId: id,
    reference: name,
    date: day,
    versionId: id,
  }),
  budget: z
    .strictObject({
      centerId: id,
      accountId: id,
      currency,
      from: day,
      until: day,
      amount,
    })
    .refine((v) => v.from <= v.until),
  approveBudget: empty,
};
export type Command = {
  [K in keyof typeof inputs]: {
    kind: K;
    body: z.output<(typeof inputs)[K]>;
    id: string;
  };
}[keyof typeof inputs];
const row = z.object({
  id,
  title: z.string(),
  status: z.string().nullish(),
  detail: z.string().nullish(),
  parent: id.nullish(),
  supplier: id.nullish(),
  currency: z.string().nullish(),
  amount: z.string().nullish(),
  quantity: z.string().nullish(),
  price: z.string().nullish(),
  received: z.string().nullish(),
  actual: z.string().nullish(),
  variance: z.string().nullish(),
});
export const overview = z.object({
  centers: z.array(row),
  roles: z.array(row),
  limits: z.array(row),
  accounts: z.array(row),
  banks: z.array(row),
  documents: z.array(row),
  suppliers: z.array(row),
  requests: z.array(row),
  orders: z.array(row),
  lines: z.array(row),
  bills: z.array(row),
  payments: z.array(row),
  budgets: z.array(row),
});
export type Overview = z.output<typeof overview>;
export const paths = {
  overview: "/v1/erp/procurement",
  mine: "/v1/erp/purchase-requests",
  limit: "/v1/erp/approval-limits",
  supplier: "/v1/erp/suppliers",
  request: "/v1/erp/purchase-requests",
  order: "/v1/erp/purchase-orders",
  approve: "/v1/erp/purchase-orders/:id/approve",
  receive: "/v1/erp/purchase-orders/:id/acceptances",
  bill: "/v1/erp/vendor-bills",
  approveBill: "/v1/erp/vendor-bills/:id/approve",
  prepare: "/v1/erp/payment-orders",
  authorize: "/v1/erp/payment-orders/:id/authorize",
  execute: "/v1/erp/payment-orders/:id/execute",
  budget: "/v1/erp/budgets",
  approveBudget: "/v1/erp/budgets/:id/approve",
} as const;
