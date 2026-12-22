import { z } from "zod";

export const pageQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z
    .union([z.string().regex(/^\d+$/).transform(Number), z.number()])
    .pipe(z.number().int().min(1).max(200))
    .default(50),
});

export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() });
}
