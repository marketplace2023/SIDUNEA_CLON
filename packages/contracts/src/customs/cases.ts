import { z } from "zod";
import { uuidSchema as id, rowVersionSchema } from "../common/ids.js";
import { positiveQty } from "../agd/setup.js";
const label = z.string().trim().min(1).max(120);
const port = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}[A-Z0-9]{3}$/);
const powers = z
  .array(z.enum(["crear", "editar"]))
  .min(1)
  .max(2);
export const mandateInput = z
  .strictObject({
    contractId: id,
    agentId: id,
    license: label,
    powers,
    versionId: id,
    from: z.iso.date(),
    until: z.iso.date(),
  })
  .refine((x) => x.from <= x.until);
export const caseInput = z.strictObject({
  mandateId: id,
  code: label.toUpperCase(),
});
export const billInput = z.strictObject({
  caseId: id,
  number: label.toUpperCase(),
  issuer: label,
  issuedOn: z.iso.date(),
  loading: port,
  discharge: port,
  goods: label,
  packages: positiveQty,
  weight: positiveQty,
  uom: z.string().trim().toUpperCase().min(1).max(12),
});
export const dossierInput = z.strictObject({
  custodyId: id,
  caseId: id,
  blId: id,
});
export const decision = z.strictObject({ approve: z.boolean() });
export const saved = z.object({ id });
const option = z.object({ id, label: z.string() });
export const options = z.object({
  contracts: z.array(option),
  agents: z.array(option),
  documents: z.array(option),
});
const version = { id, rowVersion: rowVersionSchema };
export const workspace = z.object({
  mandates: z.array(
    z.object({
      ...version,
      agent: z.string(),
      contract: z.string(),
      license: z.string(),
      powers,
      from: z.string(),
      until: z.string(),
      documentId: id,
      versionId: id,
      status: z.string(),
      active: z.boolean(),
    }),
  ),
  cases: z.array(
    z.object({ id, code: z.string(), mandateId: id, status: z.string() }),
  ),
  bills: z.array(billInput.extend({ id })),
  links: z.array(
    z.object({
      ...version,
      caseId: id,
      custody: z.string(),
      number: z.string(),
      status: z.string(),
      version: z.number(),
    }),
  ),
  stock: z.array(
    z.object({
      id,
      caseId: id,
      code: z.string(),
      reference: z.string().nullable(),
      uom: z.string(),
      balance: z.string(),
    }),
  ),
});
