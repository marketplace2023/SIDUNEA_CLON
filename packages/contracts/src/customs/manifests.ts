import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { positiveQty as qty } from "../agd/setup.js";
import { billInput } from "./cases.js";
export { saved } from "./cases.js";
const label = z.string().trim().min(1).max(180);
const code = label.toUpperCase();
export const office = z.string().regex(/^\d{4}$/);
export const mode = z.enum(["maritimo", "aereo", "terrestre"]);
export const manifestInput = z.strictObject({
  mode,
  office,
  reference: code,
  vehicle: label,
  imo: z
    .string()
    .regex(/^\d{7}$/)
    .optional(),
  flag: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/),
  voyage: code,
  master: label.optional(),
  loading: billInput.shape.loading,
  discharge: billInput.shape.discharge,
  eta: z.iso.datetime(),
  packages: qty,
  weight: qty,
  terminalId: id.optional(),
});
export const container = z.strictObject({
  number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}\d{7}$/),
  seal: code,
  weight: qty,
  /** Tamaño y tipo ISO 6346. La terminal lo necesita para la lista de descarga. */
  isoType: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[24L][A-Z0-9]{3}$/)
    .optional(),
  cargoClass: code.default("GENERAL"),
});
export const houseInput = z.strictObject({
  number: code,
  issuer: label,
  issuedOn: z.iso.date(),
  consignee: label,
  taxId: code,
  goods: label,
  packages: qty,
  uom: code,
  weight: qty,
  containers: z.array(container).max(200).default([]),
});
export const masterInput = houseInput.extend({ consolidatorId: id.optional() });
export const arrivalInput = z.strictObject({ arrivedAt: z.iso.datetime() });
export const voidInput = z.strictObject({
  reason: z.string().trim().min(5).max(500),
});
export const reshipmentInput = z.strictObject({
  goods: label,
  packages: qty,
  uom: z.string().trim().toUpperCase().min(1).max(12),
  weight: qty,
  foundOn: z.iso.date(),
});
export const shippedInput = z.strictObject({
  shippedOn: z.iso.date(),
  voyage: code,
});

const s = z.string();
const option = z.object({ id: s, title: s });
const bill = z.object({
  id,
  manifestId: id,
  parentId: id.nullable(),
  number: s,
  issuer: s,
  consignee: s,
  taxId: s,
  goods: s,
  packages: s,
  uom: s,
  weight: s,
  consolidator: s.nullable(),
  containers: z.array(
    z.object({ number: s, seal: s, weight: s, isoType: s.nullable() }),
  ),
});
export const reshipment = z.object({
  id,
  manifestId: id,
  number: s,
  goods: s,
  packages: s,
  uom: s,
  weight: s,
  foundOn: s,
  dueOn: s,
  late: z.boolean(),
  status: s,
  requester: s.nullable(),
  requestedByUs: z.boolean(),
  note: s.nullable(),
  shippedOn: s.nullable(),
  voyage: s.nullable(),
});
export const manifestWorkspace = z.object({
  reshipments: z.array(reshipment),
  offices: z.array(option),
  terminals: z.array(option),
  consolidators: z.array(option),
  manifests: z.array(
    z.object({
      id,
      role: z.enum(["naviera", "terminal", "consolidador"]),
      reference: s,
      registry: s.nullable(),
      status: s,
      mode,
      office: s,
      carrier: s,
      vehicle: s,
      voyage: s,
      loading: s,
      discharge: s,
      eta: s,
      dueAt: s.nullable(),
      transmittedAt: s.nullable(),
      late: z.boolean().nullable(),
      arrivedAt: s.nullable(),
      packages: s,
      weight: s,
      terminal: s.nullable(),
    }),
  ),
  bills: z.array(bill),
  differences: z.array(z.object({ manifestId: id, title: s, detail: s })),
});
