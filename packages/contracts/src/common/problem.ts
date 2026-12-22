import { z } from "zod";
import { uuidSchema } from "./ids.js";

const priceReference = z.object({
  offerId: uuidSchema,
  currency: z.string(),
  amount: z.string(),
  chargeBasis: z.string(),
});

export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int().min(400).max(599),
  code: z.string(),
  detail: z.string().optional(),
  traceId: z.string(),
  errors: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional(),
  documentId: uuidSchema.optional(),
  priceChanges: z
    .array(
      z.object({
        itemId: uuidSchema,
        previous: priceReference,
        current: priceReference.nullable(),
      }),
    )
    .optional(),
});

export type Problem = z.infer<typeof problemSchema>;
