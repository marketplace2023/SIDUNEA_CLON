import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
export const comparisonNames = {
  wms_agd: "Inventario y custodia",
  tos_agd: "Terminal y recepción",
  agd_erp: "Cargos y facturación",
  market_erp: "Ejecuciones y facturación",
  fiscal_erp: "Libros fiscales y facturas",
  bitacora: "Integridad de la bitácora",
};
const kind = z.enum(
  Object.keys(comparisonNames) as (keyof typeof comparisonNames)[],
);
export const explanation = z.strictObject({
  explanation: z.string().trim().min(3).max(1500),
});
export const reconciliations = z.object({
  checks: z.array(z.object({ kind, checkedAt: z.string() })),
  items: z.array(
    z.object({
      id: z.uuid(),
      kind,
      entityId: z.uuid(),
      reference: z.string(),
      expected: z.string(),
      found: z.string(),
      detectedAt: z.string(),
      lastSeen: z.string(),
      status: z.enum(["abierta", "explicada", "corregida"]),
      explanation: z.string().nullable(),
      author: z.string().nullable(),
      explainedAt: z.string().nullable(),
      correctedAt: z.string().nullable(),
    }),
  ),
});
export const explained = z.object({
  id: z.uuid(),
  status: z.literal("explicada"),
});
const access = {
  access: "permission",
  permission: "ops.reconcile.manage",
  errors: [400, 401, 403, 404, 409],
} as const;
export const reconciliationRoutes = [
  {
    ...access,
    method: "get",
    path: "/v1/reconciliation-items",
    response: reconciliations,
    status: 200,
  },
  {
    ...access,
    method: "post",
    path: "/v1/reconciliation-items/{id}/explain",
    params: sessionParams,
    request: explanation,
    response: explained,
    status: 201,
  },
] as const;
