import { z } from "zod";
const id = z.uuid(),
  code = z.string().trim().min(1).max(48).toUpperCase(),
  empty = z.strictObject({}),
  size = z.coerce.number().int().min(1).max(50);
const position = z.strictObject({
  number: code,
  slot: code,
  operation: z.enum(["carga", "descarga"]),
  isoType: code.regex(/^[24L][A-Z0-9][A-Z0-9]{2}$/),
  cargoClass: code,
  seal: code,
  bl: code,
});
const cargo = z.strictObject({ jobId: id });
export const inputs = {
  block: z
    .strictObject({
      code,
      bays: size,
      rows: size,
      tiers: size.max(8),
      maxTeu: z.enum(["1", "2", "2.25"]),
      cargoClass: code,
    })
    .refine((x) => x.bays * x.rows * x.tiers <= 2000),
  /** Acepta la lista COPRAR de la naviera y propone la estiba. */
  list: empty,
  approve: empty,
  dock: empty,
  discharge: cargo,
  place: z.strictObject({ slotId: id }),
  load: cargo,
  finish: empty,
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
  visit: id.nullish(),
  positions: z.array(position).optional(),
  teu: z.number().optional(),
  tier: z.number().optional(),
  bay: z.number().optional(),
  row: z.number().optional(),
});
export type Item = z.output<typeof row>;
export const yard = z.object({
  capacity: z.number(),
  occupied: z.number(),
  lists: z.array(row),
  calls: z.array(row),
  plans: z.array(row),
  blocks: z.array(row),
  slots: z.array(row),
  visits: z.array(row),
  jobs: z.array(row),
  moves: z.array(row),
});
export const paths = {
  yard: "tos/yard",
  planning: "tos/yard/planning",
  review: "tos/yard/approvals",
  block: "tos/yard-blocks",
  list: "tos/cargo-lists/:id/accept",
  approve: "tos/stowage-plans/:id/approve",
  dock: "tos/vessel-calls/:id/dock",
  discharge: "tos/container-visits/:id/discharge",
  place: "tos/container-visits/:id/place",
  load: "tos/container-visits/:id/load",
  finish: "tos/equipment-jobs/:id/finish",
} as const;
