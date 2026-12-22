import { z } from "zod";

export const uuidSchema = z.uuid();
export const rowVersionSchema = z.number().int().min(1);
