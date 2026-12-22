import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { positiveQty as qty } from "../agd/setup.js";
import { country, line } from "./lines.js";
import { payment } from "./payments.js";
export { saved } from "./cases.js";
const note = z.string().trim().min(5).max(1000);
// Juegos del expediente físico que exige la Unidad de Confrontación según la vía.
export const dossierSets = { maritimo: 7, aereo: 5, terrestre: 1 } as const;
export const confrontationInput = z.strictObject({
  sets: z.coerce.number().int().min(1).max(20),
});
// `declared` es el número de partida de la DUA; sin él es mercancía no declarada.
// Una partida de la DUA que no se envía es mercancía que no se encontró.
export const actInput = z
  .strictObject({
    result: z.enum(["conforme", "no_conforme"]),
    findings: note,
    falseData: z.boolean().optional(),
    packages: qty.optional(),
    origin: country.optional(),
    lines: z
      .array(line.extend({ declared: z.number().int().min(1).optional() }))
      .min(1)
      .max(500)
      .optional(),
  })
  .refine((b) =>
    b.result === "no_conforme"
      ? !!b.lines && !!b.packages && !!b.origin
      : !b.lines && !b.packages && !b.origin && !b.falseData,
  );
export const fineDecision = z
  .strictObject({
    issue: z.boolean(),
    units: z.coerce.number().int().min(1).max(100).optional(),
    note: note.optional(),
  })
  .refine((b) => b.issue || !!b.note);
const s = z.string();
export const fineLetters = {
  a: "Clasificación arancelaria incorrecta",
  b: "Valor declarado distinto del valor en aduana",
  c: "Diferencia de peso mayor al 3 %",
  d: "Mercancía no declarada",
  e: "Marcas, cantidad, especie u origen falsos",
  f: "Declaración fuera de plazo",
} as const;
export const fine = z.object({
  id,
  letter: z.enum(["a", "b", "c", "d", "e", "f"]),
  line: z.number().nullable(),
  restricted: z.boolean(),
  base: s,
  amount: s.nullable(),
  currency: s,
  unitsMin: z.number().nullable(),
  unitsMax: z.number().nullable(),
  units: z.number().nullable(),
  unitValue: s.nullable(),
  unitCurrency: s.nullable(),
  status: z.enum(["propuesta", "emitida", "desestimada"]),
  number: s.nullable(),
  note: s.nullable(),
});
export const pendingFine = fine.extend({
  case: s,
  declaration: s,
  bill: s,
  consignee: s,
  act: s.nullable(),
  findings: s.nullable(),
});
export const recognizedLine = z.object({
  line: z.number(),
  declared: z.number().nullable(),
  description: s,
  quantity: s,
  uom: s,
  weight: s,
  tariff: s,
  fob: s,
  freight: s,
  insurance: s,
});
export const act = z.object({
  number: s,
  result: z.enum(["conforme", "no_conforme"]),
  findings: s,
  falseData: z.boolean(),
  by: s,
  at: s,
  packages: s,
  origin: s,
  lines: z.array(recognizedLine),
});
export const bulletin = z.object({
  id,
  number: s,
  kind: z.enum(["principal", "complementario"]),
  currency: s,
  taxes: s,
  fines: s,
  total: s,
  issuedAt: s,
  lines: z.array(z.object({ form: s, concept: s, amount: s })),
  payment: payment.nullable(),
});
