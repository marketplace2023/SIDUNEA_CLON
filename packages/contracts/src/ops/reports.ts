import { z } from "zod";
import { auditQuery } from "./operations.js";
import { sessionParams } from "../identity/auth.js";
export const reportInput = auditQuery
  .pick({
    from: true,
    to: true,
    entityType: true,
    entityId: true,
    userId: true,
    action: true,
  })
  .extend({ code: z.enum(["bitacora", "acciones"]) })
  .strict();
export const accepted = z.object({ id: z.uuid() });
export const history = z.array(
  accepted.extend({
    parameters: reportInput,
    version: z.number(),
    cutoff: z.iso.datetime(),
    status: z.enum(["pendiente", "listo", "fallido", "caducado"]),
    hash: z.string().nullable(),
    count: z.number().nullable(),
    error: z.string().nullable(),
    files: z.array(
      accepted.extend({
        format: z.enum(["csv", "pdf", "xlsx"]),
        expires: z.string(),
      }),
    ),
  }),
);
const access = {
  access: "permission",
  permission: "ops.audit.read",
  errors: [400, 401, 403, 404, 422],
} as const;
export const reportRoutes = [
  {
    ...access,
    method: "post",
    path: "/v1/reports/runs",
    request: reportInput,
    response: accepted,
    status: 202,
  },
  {
    ...access,
    method: "get",
    path: "/v1/reports/runs",
    response: history,
    status: 200,
  },
  {
    ...access,
    method: "get",
    path: "/v1/reports/exports/{id}/content",
    params: sessionParams,
    content: "report",
    status: 200,
  },
] as const;
