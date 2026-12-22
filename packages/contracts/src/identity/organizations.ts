import { z } from "zod";
import { uuidSchema, rowVersionSchema } from "../common/ids.js";

const name = z.string().trim().min(1).max(160);
const taxId = z.string().regex(/^[VEJPGC]-[0-9]{8}-[0-9]$/);
export const organizationKind = z.enum([
  "agd",
  "terminal",
  "transportista",
  "agente_aduanal",
  "operador_logistico",
  "proveedor",
  "aseguradora",
  "academia",
  "cliente",
  "naviera",
  "financiera",
]);
export const createOrganization = z.strictObject({
  legalName: name,
  tradeName: name,
  taxId,
  kind: organizationKind,
});
export const updateOrganization = z
  .strictObject({
    legalName: name.optional(),
    tradeName: name.optional(),
    taxId: taxId.optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const organizationResult = z.object({
  id: uuidSchema,
  legalName: name,
  tradeName: name,
  taxId,
  kind: z.union([organizationKind, z.literal("plataforma")]),
  status: z.enum([
    "borrador",
    "en_revision",
    "observada",
    "verificada",
    "suspendida",
  ]),
  rowVersion: rowVersionSchema,
});
