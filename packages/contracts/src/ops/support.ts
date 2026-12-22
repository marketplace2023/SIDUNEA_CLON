import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";

const label = z.string().trim().min(3).max(150);
const messageText = z.string().trim().min(3).max(6000);
export const priority = z.enum(["P1", "P2", "P3", "P4"]);
export const ticketStatus = z.enum([
  "abierto",
  "asignado",
  "en_atencion",
  "en_espera",
  "resuelto",
  "cerrado",
]);
export const ticketCategory = z.enum([
  "cuenta",
  "marketplace",
  "documentos",
  "operacion",
  "otro",
]);
export const ticketDraft = z.strictObject({
  subject: label,
  category: ticketCategory,
  priority: priority.default("P3"),
  body: messageText,
});
export const ticketReply = z.strictObject({
  body: messageText,
  internal: z.boolean().default(false),
});
export const ticketUpdate = z
  .strictObject({
    assigneeId: uuidSchema.nullable().optional(),
    priority: priority.optional(),
    status: ticketStatus.optional(),
    resolution: messageText.optional(),
  })
  .refine((value) => Object.keys(value).length > 0);
export const ticketQueue = pageQuerySchema.extend({
  cursor: uuidSchema.optional(),
  status: ticketStatus.optional(),
  priority: priority.optional(),
});
export const agent = z.object({ id: uuidSchema, name: z.string() });
export const ticket = z.object({
  id: uuidSchema,
  code: z.string(),
  subject: z.string(),
  category: z.string(),
  priority,
  status: ticketStatus,
  createdAt: z.iso.datetime(),
  firstResponseDue: z.iso.datetime(),
  firstResponseAt: z.iso.datetime().nullable(),
  assigneeId: uuidSchema.nullable(),
  resolution: z.string().nullable(),
  rowVersion: rowVersionSchema,
});
export const threadMessage = z.object({
  id: uuidSchema,
  body: z.string(),
  internal: z.boolean(),
  createdAt: z.iso.datetime(),
  author: z.enum(["solicitante", "soporte"]),
});
export const messageQuery = pageQuerySchema.extend({
  cursor: uuidSchema.optional(),
});
export const ticketDetail = ticket.extend({
  messages: z.array(threadMessage),
  previousCursor: uuidSchema.nullable(),
});

export const helpStage = z.enum([
  "E0",
  "E1",
  "E2",
  "E3",
  "E4",
  "E5",
  "E6",
  "E7",
  "E8",
]);
export const helpStatus = z.enum(["borrador", "publicado", "retirado"]);
const slug = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const articleParams = z.object({ slug });
export const articleDraft = z.strictObject({
  slug,
  category: label,
  title: label,
  body: z.string().trim().min(10).max(24000),
  stage: helpStage,
});
export const articleEdit = articleDraft
  .omit({ slug: true })
  .partial()
  .extend({ status: helpStatus.optional() })
  .refine((value) => Object.keys(value).length > 0);
export const helpQuery = pageQuerySchema.extend({
  cursor: uuidSchema.optional(),
  q: z.string().trim().max(150).optional(),
  stage: helpStage.optional(),
  category: z.string().trim().max(150).optional(),
});
export const editorialQuery = helpQuery.extend({
  status: helpStatus.optional(),
});
export const articleSummary = z.object({
  ...articleDraft.pick({ slug: true, title: true, category: true, stage: true })
    .shape,
  summary: z.string(),
});
export const publicArticle = articleSummary.extend({ body: z.string() });
export const articleRecord = publicArticle.extend({
  status: helpStatus,
  rowVersion: rowVersionSchema,
});
