import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { sessionParams } from "../identity/auth.js";

/** Qué es cada mensaje y quién lo produce. Los nombres técnicos se muestran siempre junto a su explicación. */
export const messageTypes = {
  CALINF: "Aviso de escala",
  COPRAR: "Lista de carga o descarga",
  COARRI: "Reporte de carga o descarga",
  CODECO: "Paso por la puerta de la terminal",
  CUSRES: "Levante de aduana",
  "940": "Orden de despacho",
  "943": "Aviso de envío al almacén",
  "944": "Aviso de recepción en almacén",
  "945": "Aviso de despacho",
  "846": "Existencias",
  "856": "Aviso de embarque",
  "810": "Factura",
} as const;
export const messageType = z.enum(
  Object.keys(messageTypes) as [
    keyof typeof messageTypes,
    ...(keyof typeof messageTypes)[],
  ],
);
export type MessageType = z.output<typeof messageType>;
/** Los que se responden con una acción propia, no con «conforme» o «rechazar». */
export const actionTypes: readonly string[] = ["CALINF", "COPRAR"];
export const messageStatus = z.enum([
  "entregado",
  "aceptado",
  "rechazado",
  "sustituido",
]);
export const messageQuery = z.object({
  box: z.enum(["recibidos", "enviados"]).default("recibidos"),
  type: messageType.optional(),
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const summary = z.object({
  id,
  standard: z.enum(["edifact", "x12", "xml"]),
  type: messageType,
  reference: z.string(),
  replaces: z.boolean(),
  title: z.string(),
  status: messageStatus,
  mine: z.boolean(),
  partner: z.string(),
  sentAt: z.iso.datetime(),
  answeredAt: z.iso.datetime().nullable(),
  reason: z.string().nullable(),
});
export const messagePage = z.object({
  items: z.array(summary),
  nextCursor: id.nullable(),
});
export const messageDetail = summary.extend({
  body: z.string(),
  data: z.record(z.string(), z.unknown()),
  /** Acuse técnico (CONTRL o 997) que corresponde a este mensaje. */
  receipt: z.string(),
});
export type Message = z.output<typeof summary>;
export type MessageDetail = z.output<typeof messageDetail>;
export const answerInput = z
  .strictObject({
    accept: z.boolean(),
    reason: z.string().trim().min(5).max(500).optional(),
  })
  .refine((b) => b.accept || !!b.reason);
export const saved = z.object({ id });
/** Archivo recibido de otro sistema. */
export const fileInput = z.strictObject({
  message: z.string().trim().min(1).max(500_000),
});

const access = {
  access: "permission",
  permission: "ops.message.read",
} as const;
export const messageRoutes = [
  {
    ...access,
    method: "get",
    path: "/v1/messages",
    status: 200,
    query: messageQuery,
    response: messagePage,
    errors: [400, 401, 403],
  },
  {
    ...access,
    method: "get",
    path: "/v1/messages/{id}",
    status: 200,
    params: sessionParams,
    response: messageDetail,
    errors: [400, 401, 403, 404],
  },
  {
    ...access,
    method: "post",
    path: "/v1/messages/{id}/answer",
    status: 200,
    params: sessionParams,
    request: answerInput,
    response: saved,
    errors: [400, 401, 403, 404, 409, 422],
  },
] as const;
