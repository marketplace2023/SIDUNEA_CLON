import { z } from "zod";
const id = z.uuid(),
  name = z.string().trim().min(1).max(100),
  code = name.toUpperCase(),
  date = z.iso.datetime({ offset: true });
const dimensions = {
  length: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,2})?$/)
    .refine((x) => Number(x) > 0),
  draft: z
    .string()
    .regex(/^\d{1,4}(\.\d{1,2})?$/)
    .refine((x) => Number(x) > 0),
};
const period = { from: date, until: date };
const valid = (v: { from: string; until: string }) =>
  Date.parse(v.from) < Date.parse(v.until);
export const equipmentKinds = [
  "grua_muelle",
  "grua_patio",
  "reach_stacker",
  "tractor",
  "bascula",
] as const;
export const inputs = {
  qualify: z.strictObject({
    operatorId: id,
    versionId: id,
    kind: z.enum(equipmentKinds),
  }),
  site: z.strictObject({
    capacity: z.coerce.number().int().positive().max(10000000),
  }),
  berth: z.strictObject({ code, ...dimensions }),
  /** Acepta el aviso de escala (CALINF) de la naviera. */
  announcement: z.strictObject({}),
  plan: z.strictObject({ berthId: id, ...period }).refine(valid),
  approve: z.strictObject({}),
  equipment: z.strictObject({ code, kind: z.enum(equipmentKinds) }),
  inspect: z.strictObject({
    versionId: id,
    result: z.enum(["apto", "no_apto"]),
    findings: z.string().trim().max(600),
    until: date,
  }),
  job: z
    .strictObject({
      callId: id,
      equipmentId: id,
      operatorId: id,
      credentialId: id,
      kind: name,
      ...period,
    })
    .refine(valid),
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
  status: z.string().nullish(),
  start: z.string().nullish(),
  finish: z.string().nullish(),
  parent: id.nullish(),
});
export const agenda = z.object({
  sites: z.array(row),
  announcements: z.array(row),
  calls: z.array(row),
  berths: z.array(row),
  plans: z.array(row),
  equipment: z.array(row),
  operators: z.array(row),
  jobs: z.array(row),
  documents: z.array(row),
});
export type Row = z.output<typeof row>;
export const saved = z.object({ id, status: z.string() });
export const paths = {
  agenda: "tos/plan",
  review: "tos/approvals",
  qualify: "tos/qualifications",
  site: "tos/terminals",
  berth: "tos/berths",
  announcement: "tos/announcements/:id/accept",
  plan: "tos/vessel-calls/:id/berth-plans",
  approve: "tos/berth-plans/:id/approve",
  equipment: "tos/equipment",
  inspect: "tos/equipment/:id/inspections",
  job: "tos/equipment-jobs",
} as const;
