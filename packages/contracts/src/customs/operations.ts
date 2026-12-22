import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { positiveQty as qty } from "../agd/setup.js";
import { mode, office } from "./manifests.js";
import { country, line, totals } from "./lines.js";
import { exitPass } from "./payments.js";
import { act, bulletin, fine } from "./recognition.js";
import { declaredChannel } from "./selectivity.js";
export { saved, decision } from "./cases.js";
const label = z.string().trim().min(1).max(180);
const code = label.toUpperCase();
const date = z.iso.date();
const rule = { code, source: label, from: date, until: date.optional() };
export const empty = z.strictObject({});
export const requirement = z.strictObject({
  type: code,
  critical: z.boolean(),
  stage: z.enum(["declaracion", "liberacion", "cierre"]),
});
export const regime = z.strictObject({
  ...rule,
  name: label,
  direction: z.enum(["importacion", "exportacion", "transito", "suspensivo"]),
  requirements: z.array(requirement).max(100),
});
export const permit = z.strictObject({
  ...rule,
  prefix: z.string().regex(/^\d{1,15}$/),
  regime: code.optional(),
  type: code,
});
export const selection = z.strictObject({ ruleId: id });
export const incoterms = [
  "EXW",
  "FCA",
  "FAS",
  "FOB",
  "CFR",
  "CIF",
  "CPT",
  "CIP",
  "DAP",
  "DPU",
  "DDP",
] as const;
export const daiExemptions = [
  "equipaje",
  "bultos_postales",
  "courier",
  "zona_franca",
  "diplomatico",
] as const;
export const procedures = [
  "importacion",
  "exportacion",
  "transito",
  "deposito",
  "nacionalizacion",
  "reexportacion",
  "reimportacion",
] as const;
const declared = z.strictObject({
  ...totals,
  kind: z.enum(["DAI", "DUA"]),
  blId: id,
  office,
  mode,
  arrivalOn: date,
  packages: qty,
  weight: qty,
  incoterm: z.enum(incoterms),
  valuationMethod: z.coerce.number().int().min(1).max(6),
  valuationNote: label.optional(),
  daiExemption: z.enum(daiExemptions).optional(),
  invoice: label,
  origin: country,
  provenance: country,
  currency: code,
  lines: z.array(line).min(1).max(500),
});
// Sin destino propio, la declaración sigue el régimen del expediente. Un expediente de importación también puede
// devolver la mercancía al exterior o traer de vuelta lo que se exportó con una DUA anterior.
export const declaration = declared
  .extend({
    procedure: z.enum(["reexportacion", "reimportacion"]).optional(),
    previousId: id.optional(),
  })
  .refine(
    (b) =>
      (b.valuationMethod === 1 || !!b.valuationNote) &&
      (b.kind === "DUA" || (!b.daiExemption && !b.procedure)) &&
      (b.procedure === "reimportacion") === !!b.previousId,
  );
export const officialNumber = z.strictObject({ number: code, versionId: id });
export const evidence = z.strictObject({ versionId: id });
export const reason = z.strictObject({
  reason: z.string().trim().min(5).max(1000),
});
export const event = evidence.extend({
  reference: label,
  occurredAt: z.iso.datetime(),
});
export const hold = reason
  .extend({
    caseId: id.optional(),
    custodyId: id.optional(),
    origin: z.enum(["interna", "juridica", "oficial"]),
    versionId: id.optional(),
    quantity: qty.optional(),
  })
  .refine(
    (b) =>
      !!b.caseId !== !!b.custodyId && (b.origin !== "oficial" || !!b.versionId),
  );
export const lift = z.strictObject({ versionId: id.optional() });
const row = z.object({
  id,
  title: z.string(),
  status: z.string(),
  note: z.string().nullish(),
  versionId: id.nullish(),
});
const rows = z.array(row);
export const catalog = z.object({
  rules: rows,
  permits: rows,
  documents: rows,
  stock: rows,
  holds: rows,
  types: z.array(z.object({ id: z.string(), title: z.string() })),
});
const s = z.string();
export const check = z.object({
  title: s,
  ok: z.boolean(),
  detail: s.nullable(),
});
export const declarationRecord = declared.extend({
  id,
  number: s,
  procedure: z.enum(procedures),
  // DUA de la que esta descuenta: la entrada In Bond o la exportación que regresa.
  previous: s.nullable(),
  exWarehouse: z.boolean(),
  version: z.number(),
  status: s,
  cif: s,
  registry: s.nullable(),
  registeredAt: s.nullable(),
  dueOn: s.nullable(),
  late: z.boolean().nullable(),
  dai: s.nullable(),
  official: s.nullable(),
  valuationNote: s.nullable(),
  daiExemption: s.nullable(),
  // Se rellena en los borradores: es la verificación local previa al registro.
  checks: z.array(check),
  selectivity: declaredChannel.nullable(),
  act: act.nullable(),
  fines: z.array(fine),
  bulletins: z.array(bulletin),
  exitPass: exitPass.nullable(),
  // Tras un acta no conforme son los tributos reconocidos; `declared` guarda el total que resultaba de lo declarado.
  assessment: z
    .object({
      code: s,
      total: s,
      declared: s,
      lines: z.array(
        z.object({
          concept: s,
          code: s,
          base: s,
          rate: s.nullable(),
          amount: s,
        }),
      ),
    })
    .nullable(),
});
export const detail = z.object({
  status: z.string(),
  regime: z.string().nullable(),
  phase: z.number(),
  transport: rows,
  deadlines: rows,
  offices: z.array(z.object({ id: s, title: s })),
  requirements: rows,
  declarations: z.array(declarationRecord),
  events: rows,
  holds: rows,
  issues: rows,
  history: rows,
  direction: z.string().nullable(),
  // DUA de exportación validadas del mismo cliente, para una reimportación.
  exports: z.array(z.object({ id, title: s })),
});
