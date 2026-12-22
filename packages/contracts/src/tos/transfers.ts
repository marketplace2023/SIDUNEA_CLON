import { z } from "zod";
const id = z.uuid();
export const inputs = {
  intake: z
    .strictObject({
      terminalId: id,
      number: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{3}[UJZ]\d{7}$/),
      contractId: id.optional(),
      orderId: id.optional(),
      expectedAt: z.iso.datetime({ offset: true }).optional(),
    })
    .refine((x) =>
      x.orderId
        ? !x.contractId && !x.expectedAt
        : !!x.contractId && !!x.expectedAt,
    ),
  prepare: z.strictObject({
    intakeId: id,
    visitId: id,
    packages: z.string().regex(/^[1-9]\d{0,12}$/),
  }),
  depart: z.strictObject({}),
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
  detail: z.string().nullish(),
  number: z.string().optional(),
  status: z.string().optional(),
  expected: z.string().optional(),
  received: z.string().nullish(),
  seal: z.string().optional(),
  observed: z.string().nullish(),
  difference: z.string().nullish(),
  responsible: z.string().nullish(),
  custody: z.boolean().optional(),
  departable: z.boolean().optional(),
  uom: z.string().optional(),
  order: z.string().nullish(),
  act: z.string().nullish(),
  coarri: z
    .object({
      reference: z.string(),
      voyage: z.string(),
      seal: z.string().nullable(),
    })
    .nullish(),
  codecoReference: z.string().nullish(),
});
export type Item = z.output<typeof row>;
export const transfers = z.object({
  terminals: z.array(row),
  contracts: z.array(row),
  orders: z.array(row),
  visits: z.array(row),
  intakes: z.array(row),
  transfers: z.array(row),
});
export const paths = {
  terminal: "tos/transfer-orders",
  receiving: "agd/terminal-intakes",
  intake: "agd/terminal-intakes",
  prepare: "tos/transfer-orders",
  depart: "tos/transfer-orders/:id/depart",
} as const;
