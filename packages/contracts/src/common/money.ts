import { z } from "zod";

export const moneySchema = z.object({
  amount: z.string().regex(/^-?\d+(?:\.\d+)?$/),
  currency: z.string().min(1),
});
