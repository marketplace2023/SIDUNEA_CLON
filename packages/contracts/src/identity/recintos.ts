import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";

export const recintoResult = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
  address: z.string(),
  kind: z.enum(["almacen", "terminal", "oficina", "aula"]),
  active: z.boolean(),
  rowVersion: rowVersionSchema,
});
export const createRecinto = recintoResult
  .pick({ code: true, name: true, address: true, kind: true })
  .extend({
    code: z.string().trim().min(1).max(40),
    name: z.string().trim().min(1).max(120),
    address: z.string().trim().min(1).max(300),
  })
  .strict();
export const updateRecinto = createRecinto
  .extend({ active: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0);
