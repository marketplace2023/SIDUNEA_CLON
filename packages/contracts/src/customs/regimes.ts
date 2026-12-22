import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { positiveQty as qty } from "../agd/setup.js";
import { office } from "./manifests.js";
export { saved } from "./cases.js";
const label = z.string().trim().min(2).max(180);
const code = label.toUpperCase();
const note = z.string().trim().min(5).max(1000);
const date = z.iso.date();
const s = z.string();
const currency = s
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);
const money = s
  .regex(/^\d{1,14}(\.\d{1,2})?$/)
  .refine((x) => Number(x) > 0, "Escribe un importe mayor que cero.");

// Quien aprueba explica siempre un rechazo.
export const decisionInput = z
  .strictObject({ approve: z.boolean(), note: note.optional() })
  .refine((b) => b.approve || !!b.note);

export const guaranteeInput = z.strictObject({
  mandateId: id,
  kind: z.enum(["fianza", "deposito"]),
  issuer: label,
  number: code,
  amount: money,
  currency,
  until: date,
  versionId: id,
});
export const transitInput = z.strictObject({
  destination: office,
  guaranteeId: id,
  carrier: label,
  plate: code,
  driver: label,
  driverId: code,
  route: label,
});
export const departureInput = z.strictObject({
  seal: code,
  dueAt: z.iso.datetime(),
});
export const arrivalInput = z.strictObject({
  seal: code,
  packages: qty,
  weight: qty,
  note: note.optional(),
});
export const resolutionInput = z.strictObject({ execute: z.boolean(), note });

export const withdrawalInput = z.strictObject({
  procedure: z.enum(["nacionalizacion", "reexportacion"]),
  packages: qty,
  lines: z
    .array(z.strictObject({ line: z.number().int().positive(), quantity: qty }))
    .min(1)
    .max(500),
});

export const exporterDocuments = [
  "acta_constitutiva",
  "rif",
  "cedula",
  "poder",
] as const;
export const exporterInput = z.strictObject({
  mandateId: id,
  activity: label,
  documents: z.strictObject({
    acta_constitutiva: id,
    rif: id,
    cedula: id,
    poder: id,
  }),
});
export const productInput = z.strictObject({
  name: label,
  tariff: s.regex(/^\d{8,10}$/),
  uom: s.trim().toUpperCase().min(1).max(12),
  versionId: id,
});
export const inspectionRequestInput = z.strictObject({
  blId: id,
  shipmentOn: date,
  place: label,
  securityVersionId: id,
  requestVersionId: id,
  permits: z
    .array(z.strictObject({ agency: label, name: label, express: z.boolean() }))
    .max(20),
});
export const permitDecision = z
  .strictObject({
    approve: z.boolean(),
    note: note.optional(),
    versionId: id.optional(),
  })
  .refine((b) => b.approve || !!b.note);
export const scheduleInput = z.strictObject({ at: z.iso.datetime() });
export const voidRequest = z.strictObject({ reason: note });
export const conformityInput = z
  .strictObject({
    result: z.enum(["conforme", "no_conforme"]),
    packages: qty,
    weight: qty,
    seal: code,
    guard: label,
    guardId: code,
    notes: note.optional(),
    photos: z
      .array(z.strictObject({ versionId: id, caption: label }))
      .min(1)
      .max(30),
  })
  .refine((b) => b.result === "conforme" || !!b.notes);

const review = {
  status: s,
  note: s.nullable(),
  // Quien registró no puede aprobar.
  mine: z.boolean(),
};
export const guarantee = z.object({
  id,
  kind: s,
  issuer: s,
  number: s,
  amount: s,
  currency: s,
  until: s,
  company: s,
  companyId: id,
  versionId: id,
  available: s,
  usable: z.boolean(),
  movements: z.array(
    z.object({ kind: s, amount: s, reference: s, at: s, transit: s }),
  ),
  ...review,
});
export const transit = z.object({
  id,
  caseId: id,
  case: s,
  declarationId: id,
  declaration: s.nullable(),
  bill: s,
  number: s.nullable(),
  status: s,
  origin: s,
  destination: s,
  guarantee: s,
  carrier: s,
  plate: s,
  driver: s,
  driverId: s,
  route: s,
  packages: s,
  weight: s,
  // La mercancía ya puede salir: pase de salida vigente y, si estaba en el almacén, entregada y fuera de la puerta.
  ready: z.boolean(),
  overdue: z.boolean(),
  departure: z.object({ seal: s, at: s, dueAt: s, by: s }).nullable(),
  arrival: z
    .object({
      seal: s,
      packages: s,
      weight: s,
      at: s,
      by: s,
      note: s.nullable(),
    })
    .nullable(),
  // Quien validó la salida no valida la llegada, y quien validó la llegada no resuelve sus diferencias.
  departedByMe: z.boolean(),
  arrivedByMe: z.boolean(),
  differences: z.array(s),
  resolution: s.nullable(),
  message: z
    .object({ kind: s, reference: s, amount: s, currency: s })
    .nullable(),
});
export const bondedAccount = z.object({
  id,
  caseId: id,
  case: s,
  number: s,
  bill: s,
  entry: s,
  uom: s,
  packages: s,
  committed: s,
  dispatched: s,
  balance: s,
  available: s,
  suspended: s.nullable(),
  currency: s,
  openedOn: s,
  dueOn: s,
  daysLeft: z.number(),
  lines: z.array(
    z.object({
      line: z.number(),
      description: s,
      tariff: s,
      uom: s,
      quantity: s,
      available: s,
    }),
  ),
  movements: z.array(z.object({ kind: s, reference: s, packages: s, at: s })),
});
export const exporter = z.object({
  id,
  company: s,
  companyId: id,
  taxId: s,
  activity: s,
  documents: z.array(z.object({ kind: s, versionId: id })),
  products: z.array(
    z.object({
      id,
      name: s,
      tariff: s,
      uom: s,
      versionId: id,
      ...review,
    }),
  ),
  ...review,
});
export const inspectionRequest = z.object({
  id,
  caseId: id,
  case: s,
  bill: s,
  number: s,
  status: s,
  requestedOn: s,
  shipmentOn: s,
  place: s,
  scheduledAt: s.nullable(),
  dueAt: s.nullable(),
  reason: s.nullable(),
  securityVersionId: id,
  requestVersionId: id,
  permits: z.array(
    z.object({
      id,
      agency: s,
      name: s,
      express: z.boolean(),
      dueOn: s,
      status: s,
      note: s.nullable(),
    }),
  ),
  act: z
    .object({
      number: s,
      result: s,
      packages: s,
      weight: s,
      seal: s,
      guard: s,
      notes: s.nullable(),
      late: z.boolean(),
      by: s,
      at: s,
      declareBy: s,
      chainClosedAt: s.nullable(),
      photos: z.array(z.object({ versionId: id, caption: s })),
    })
    .nullable(),
});
export const specialRegimes = z.object({
  guarantees: z.array(guarantee),
  transits: z.array(transit),
  accounts: z.array(bondedAccount),
  exporters: z.array(exporter),
  requests: z.array(inspectionRequest),
  // Empresas con mandato que el usuario puede representar.
  mandates: z.array(z.object({ id, title: s, companyId: id })),
  offices: z.array(z.object({ id: s, title: s })),
});
