import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { act, pendingFine, recognizedLine } from "./recognition.js";
export { saved } from "./cases.js";
export const channels = ["verde", "azul", "amarillo", "rojo"] as const;
export const channel = z.enum(channels);
// Qué dato acompaña a cada criterio; null si se cumple o no por sí solo.
export const criteria = {
  arancel: { label: "Código arancelario que empieza por", value: "digits" },
  origen: { label: "País de origen", value: "country" },
  procedencia: { label: "País de procedencia", value: "country" },
  consignatario: { label: "RIF del consignatario", value: "tax" },
  agente: { label: "RIF del agente aduanal", value: "tax" },
  valor: { label: "Valor CIF desde", value: "money" },
  aleatorio: { label: "Selección al azar (%)", value: "percent" },
  valoracion: { label: "No usa el valor de transacción", value: null },
  extemporanea: { label: "DAI o DUA fuera de plazo", value: null },
  sin_dai: { label: "Mercancía sin DAI", value: null },
  permiso: { label: "Requiere permiso de otro organismo", value: null },
  primera: { label: "Primera importación del consignatario", value: null },
  discrepancia: { label: "Expediente con diferencias", value: null },
} as const;
export type Criterion = keyof typeof criteria;
const patterns = {
  digits: /^\d{2,10}$/,
  country: /^[A-Z]{2}$/,
  tax: /^[A-Z]-?\d{7,9}-?\d?$/,
  money: /^\d{1,14}(\.\d{1,2})?$/,
  percent: /^(100|\d{1,2})(\.\d{1,2})?$/,
};
const criterion = z.enum(Object.keys(criteria) as [Criterion, ...Criterion[]]);
export const riskRule = z
  .strictObject({
    criterion,
    value: z.string().trim().toUpperCase().max(30).optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2,3}$/)
      .optional(),
    points: z.coerce.number().int().min(0).max(100),
    minChannel: z.enum(["azul", "amarillo", "rojo"]).optional(),
  })
  .refine((r) => {
    const kind = criteria[r.criterion].value;
    return (
      (kind ? patterns[kind].test(r.value ?? "") : r.value === undefined) &&
      (kind === "money") === !!r.currency &&
      (r.points > 0 || !!r.minChannel)
    );
  });
const threshold = z.coerce.number().int().min(1).max(1000);
export const matrixInput = z
  .strictObject({
    blueFrom: threshold,
    yellowFrom: threshold,
    redFrom: threshold,
    source: z.string().trim().min(5).max(500),
    rules: z.array(riskRule).min(1).max(100),
  })
  .refine((m) => m.blueFrom < m.yellowFrom && m.yellowFrom < m.redFrom);
const note = z.string().trim().min(5).max(1000);
export const inspectorInput = z.strictObject({ userId: id });
export const auditInput = z.strictObject({
  result: z.enum(["conforme", "hallazgo"]),
  note,
});
export const officialChannel = z.strictObject({ channel, versionId: id });
const s = z.string();
const shownRule = z.object({
  criterion,
  value: s.nullable(),
  currency: s.nullable(),
  points: z.number(),
  minChannel: channel.nullable(),
});
const matrix = z.object({
  id,
  version: z.number(),
  status: s,
  blueFrom: z.number(),
  yellowFrom: z.number(),
  redFrom: z.number(),
  source: s,
  mine: z.boolean(),
  approvedAt: s.nullable(),
  rules: z.array(shownRule),
});
export const assignment = z.object({
  id,
  caseId: id,
  case: s,
  declaration: s,
  bill: s,
  consignee: s,
  reference: s,
  channel,
  assignedAt: s,
  inspector: s.nullable(),
  mine: z.boolean(),
  releasedAt: s.nullable(),
  confrontDue: s.nullable(),
  confrontedAt: s.nullable(),
  inspectOn: s.nullable(),
  official: channel.nullable(),
  origin: s,
  lines: z.array(recognizedLine),
  act: act.pick({ number: true, result: true, findings: true }).nullable(),
  cif: s,
  currency: s,
  score: z.number(),
  reasons: z.array(shownRule),
  tariffs: s,
  packages: s,
  weight: s,
  audit: z.object({ result: s, note: s, at: s }).nullable(),
});
export const profile = z.object({
  id,
  case: s,
  declaration: s,
  bill: s,
  channel,
  score: z.number(),
  reasons: z.array(shownRule),
});
export const selectivityWorkspace = z.object({
  matrix: matrix.nullable(),
  draft: matrix.nullable(),
  assignments: z.array(assignment),
  // Perfil previo de las DAI cuya DUA todavía no tiene canal.
  profiles: z.array(profile),
  fines: z.array(pendingFine),
  inspectors: z.array(z.object({ id, name: s, pending: z.number() })),
});
// Lo que ve el declarante: nunca el puntaje ni los motivos.
export const declaredChannel = z.object({
  id,
  channel,
  reference: s,
  inspector: s.nullable(),
  releasedAt: s.nullable(),
  confrontDue: s.nullable(),
  confrontedAt: s.nullable(),
  inspectOn: s.nullable(),
  sets: z.number().nullable(),
  official: channel.nullable(),
});
