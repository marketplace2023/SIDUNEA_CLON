import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";
const summary = z.string().trim().min(3).max(1000);
const status = z.enum(["abierto", "contenido", "resuelto", "cerrado"]);
export const incidentBody = z.strictObject({
  kind: z.enum(["seguridad", "operativo", "hse", "datos"]),
  severity: z.enum(["baja", "media", "alta", "critica"]),
  summary,
});
export const incidentPatch = z
  .strictObject({
    status,
    correctiveAction: summary.optional(),
    ownerId: uuidSchema.nullable().optional(),
  })
  .refine(
    (value) => value.status !== "cerrado" || Boolean(value.correctiveAction),
  );
export const incidentQuery = pageQuerySchema.extend({
  status: status.optional(),
});
export const auditQuery = pageQuerySchema.extend({
  entityType: z.string().trim().max(80).optional(),
  entityId: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  action: z.string().trim().max(120).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  format: z.enum(["json", "csv"]).default("json"),
});
export const queueQuery = pageQuerySchema.extend({
  status: z
    .enum(["pendiente", "hecho", "entregado", "en_curso", "fallido"])
    .default("fallido"),
});
export const auditEvent = z.object({
  id: uuidSchema,
  occurredAt: z.iso.datetime(),
  userId: uuidSchema.nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: uuidSchema.nullable(),
  result: z.enum(["ok", "denegado", "error"]),
  traceId: z.string(),
  reason: z.string().nullable(),
  changes: z.json().nullable(),
});
export const queueEntry = z.object({
  id: uuidSchema,
  name: z.string(),
  status: z.string(),
  attempts: z.number().int(),
  lastError: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export const auditSeal = z.object({
  seq: z.string(),
  fromAt: z.iso.datetime(),
  toAt: z.iso.datetime(),
  rowCount: z.string(),
  digest: z.string(),
  intact: z.boolean(),
});
export const incidentRecord = incidentBody.extend({
  id: uuidSchema,
  code: z.string(),
  status,
  correctiveAction: z.string().nullable(),
  ownerId: uuidSchema.nullable(),
  rowVersion: rowVersionSchema,
});
export const notificationRecord = z.object({
  id: uuidSchema,
  title: z.string(),
  body: z.string(),
  severity: z.enum(["info", "aviso", "critico"]),
  entityType: z.string().nullable(),
  entityId: uuidSchema.nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
