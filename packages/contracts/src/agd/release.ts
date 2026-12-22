import { z } from "zod";
import { positiveQty } from "./setup.js";
const id = z.uuid(),
  label = z.string().trim().min(2).max(140),
  reason = z.string().trim().min(5).max(500);
const empty = z.strictObject({});
const code = label.toUpperCase();
const vehicle = {
  plate: code,
  driverId: label,
  packages: z.number().int().positive().max(1000000),
};
const kilos = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,3})?$/)
  .refine((x) => Number(x) > 0);
export const request = z
  .strictObject({
    contractId: id,
    lines: z
      .array(z.strictObject({ custodyId: id, quantity: positiveQty }))
      .min(1)
      .max(50),
    receiverLogin: label,
    receiverId: label,
    versionId: id,
  })
  .refine(
    (b) => new Set(b.lines.map((l) => l.custodyId)).size === b.lines.length,
  );
export const waiver = z.strictObject({
  condition: z.enum(["P", "V"]),
  reason,
  versionId: id,
});
export const prepare = z.strictObject({
  ...vehicle,
  driver: label,
  weight: kilos,
});
export const deliver = z.strictObject({
  receiverId: label,
  seal: code.optional(),
  container: code.optional(),
});
export const declareExclusion = z.strictObject({
  custodyId: id,
  reason,
  versionId: id,
});
export const reviewExclusion = z.strictObject({ declarationId: id });
// La puerta solo reconoce el vehículo: el cotejo completo lo hizo el Resguardo.
export const exit = z.strictObject({ plate: code });
export const inspect = z
  .strictObject({
    gross: kilos,
    tare: kilos,
    scan: code,
    finding: z.enum(["sin_novedad", "anomalia"]),
    note: reason.optional(),
  })
  .refine(
    (b) =>
      Number(b.gross) > Number(b.tare) &&
      (b.finding === "sin_novedad" || !!b.note),
  );
export const control = z.strictObject({
  ...vehicle,
  seal: code.optional(),
  container: code.optional(),
  other: reason.optional(),
});
// Los datos corregidos sustituyen a los del pase; el control que lo retuvo se conserva.
export const resolve = z.strictObject({
  reason,
  plate: code.optional(),
  driverId: label.optional(),
  seal: code.optional(),
  container: code.optional(),
});
export const cancel = z.strictObject({ reason }),
  revert = cancel,
  authorize = empty,
  evaluate = empty,
  approve = empty;
export const saved = z.object({ id, status: z.string() });
export const pickingOrder = z.object({
  id,
  code: z.string(),
  total: z.number().int(),
  confirmed: z.number().int(),
});
export const pickingTask = z.object({
  id,
  lpn: z.string(),
  sscc: z.string().nullable(),
  location: z.string().nullable(),
  lot: z.string(),
  quantity: z.string(),
  uom: z.string(),
  picked: z.boolean(),
});
export const pickingScan = z.strictObject({
  label: z.string().trim().min(1).max(48),
});
const option = z.object({ id, title: z.string() });
export const workspace = z.object({
  lots: z.array(option.extend({ contractId: id })),
  documents: z.array(option.extend({ type: z.string() })),
  exclusions: z.array(option.extend({ documentId: id.nullable() })),
  orders: z.array(
    z.object({
      id,
      code: z.string(),
      status: z.string(),
      receiver: z.string(),
      documentId: id.nullable(),
      driver: z.string().nullable(),
      weight: z.string().nullable(),
      delivered: z.string().nullable(),
      seal: z.string().nullable(),
      observations: z.string().nullable(),
      lines: z.string(),
      until: z.string().nullable(),
      pass: id.nullable(),
      gate: z.string().nullable(),
      plate: z.string().nullable(),
      packages: z.number().nullable(),
      picking: z
        .object({ total: z.number().int(), confirmed: z.number().int() })
        .nullable()
        .optional(),
      act: z.string().nullable(),
      checks: z.array(
        z.object({
          condition: z.string(),
          result: z.string(),
          message: z.string(),
          role: z.string(),
          round: z.number(),
        }),
      ),
      waivers: z.array(option.extend({ documentId: id })),
    }),
  ),
});
const text = z.string(),
  nullable = text.nullable();
export const exitControls = z.object({
  passes: z.array(
    z.object({
      id,
      code: text,
      status: z.enum(["emitido", "retenido", "verificado", "salido"]),
      receiver: text,
      lines: text,
      plate: text,
      driver: nullable,
      driverId: text,
      packages: z.number(),
      weight: text,
      seal: nullable,
      container: nullable,
      issuedAt: text,
      exitedAt: nullable,
      observations: nullable,
      // Falso si toda la carga es mercancía no sujeta a control aduanero.
      customs: z.boolean(),
      exitPasses: z.array(
        z.object({
          number: text,
          bill: text,
          official: nullable,
          valid: z.boolean(),
        }),
      ),
      inspection: z
        .object({
          gross: text,
          tare: text,
          net: text,
          weightOk: z.boolean(),
          scan: text,
          finding: z.enum(["sin_novedad", "anomalia"]),
          note: nullable,
          by: text,
          at: text,
        })
        .nullable(),
      control: z
        .object({
          result: z.enum(["conforme", "retenido"]),
          inconsistencies: z.array(text),
          by: text,
          at: text,
          resolution: nullable,
        })
        .nullable(),
    }),
  ),
});
