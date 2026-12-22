import { z } from "zod";
import { rowVersionSchema, uuidSchema } from "../common/ids.js";
import { pageQuerySchema } from "../common/page.js";

export const slug = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const slugParams = z.object({ slug });
const title = z.string().trim().min(3).max(160);
const description = z.string().trim().min(10).max(4000);
const currency = z.string().regex(/^[A-Z]{2,3}$/);
const amount = z.string().regex(/^\d{1,14}(?:\.\d{1,6})?$/);
const quantity = z
  .string()
  .regex(/^\d{1,14}(?:\.\d{1,4})?$/)
  .refine((value) => Number(value) > 0);
const capacity = z.string().regex(/^\d{1,14}(?:\.\d{1,4})?$/);
export const chargeBasis = z.enum(["unidad", "unidad_dia", "servicio", "peso"]);
export const listingMode = z.enum(["tarifa", "cotizacion"]);
export const listingStatus = z.enum([
  "borrador",
  "en_moderacion",
  "publicada",
  "rechazada",
  "suspendida",
]);
export const executor = z.enum([
  "agd",
  "wms",
  "tos",
  "lms",
  "customs",
  "fiscal",
  "externo",
]);
export const categoryBody = z.strictObject({
  slug,
  name: title,
  engine: executor,
  sort: z.number().int().min(0).max(1000).default(0),
});
export const category = categoryBody.extend({
  id: uuidSchema,
  rowVersion: rowVersionSchema,
});
export const sellerBody = z.strictObject({
  slug,
  headline: title,
  description,
  coverage: z.array(z.string().trim().min(2).max(100)).min(1).max(12),
});
export const sellerProfile = sellerBody.extend({
  id: uuidSchema,
  rowVersion: rowVersionSchema,
});
export const publicSeller = sellerBody.extend({
  rating: z.string().nullable(),
  ratingCount: z.number().int().nonnegative(),
});
export const tariffBody = z
  .strictObject({
    currency,
    amount,
    chargeBasis,
    minimum: quantity.default("1"),
    validFrom: z.iso.date(),
    validUntil: z.iso.date().nullable().default(null),
  })
  .refine((row) => !row.validUntil || row.validUntil >= row.validFrom, {
    path: ["validUntil"],
    message: "El fin de vigencia debe ser posterior o igual a su inicio.",
  });
export const tariff = z.object({
  id: uuidSchema,
  version: z.number().int(),
  rowVersion: rowVersionSchema,
  currency,
  amount,
  chargeBasis,
  minimum: quantity,
  validFrom: z.iso.date(),
  validUntil: z.iso.date().nullable(),
  status: z.enum(["borrador", "vigente", "reemplazada"]),
});
export const listingBody = z
  .strictObject({
    slug,
    title,
    description,
    categoryId: uuidSchema,
    kind: z.enum(["servicio", "producto", "curso"]).default("servicio"),
    recintoId: uuidSchema.nullable().default(null),
    mode: listingMode,
    uomCode: z.string().trim().min(1).max(12),
    tariff: tariffBody.optional(),
  })
  .refine((row) => row.mode === "tarifa" || !row.tariff, {
    path: ["tariff"],
    message: "La tarifa se indica para publicaciones con precio fijo.",
  });
export const listing = z.object({
  id: uuidSchema,
  slug,
  title,
  description,
  mode: listingMode,
  status: listingStatus,
  kind: z.enum(["servicio", "producto", "curso"]),
  category: category,
  recintoId: uuidSchema.nullable(),
  uomCode: z.string(),
  tariffs: z.array(tariff),
  seller: publicSeller,
  rowVersion: rowVersionSchema,
  moderationReason: z.string().nullable(),
  canResume: z.boolean(),
});
export const publicListing = listing
  .pick({
    slug: true,
    title: true,
    description: true,
    mode: true,
    kind: true,
    category: true,
    uomCode: true,
    seller: true,
  })
  .extend({
    facility: z
      .object({
        id: uuidSchema,
        name: z.string(),
        kind: z.enum(["almacen", "terminal", "oficina", "aula"]),
        portId: uuidSchema.nullable(),
        portName: z.string().nullable(),
      })
      .nullable()
      .optional(),
    tariff: tariff
      .pick({
        currency: true,
        amount: true,
        chargeBasis: true,
        minimum: true,
        validFrom: true,
        validUntil: true,
      })
      .extend({ offerId: uuidSchema })
      .nullable(),
  });
export const manageQuery = pageQuerySchema.extend({
  cursor: uuidSchema.optional(),
  status: listingStatus.optional(),
});
export const searchQuery = pageQuerySchema
  .extend({
    cursor: uuidSchema.optional(),
    q: z.string().trim().max(140).optional(),
    category: slug.optional(),
    seller: slug.optional(),
    recintoId: uuidSchema.optional(),
    currency: currency.optional(),
    minPrice: amount.optional(),
    maxPrice: amount.optional(),
    rating: z.enum(["1", "2", "3", "4", "5"]).optional(),
  })
  .refine(
    (query) => (!query.minPrice && !query.maxPrice) || Boolean(query.currency),
    {
      path: ["currency"],
      message: "Selecciona una moneda para comparar precios.",
    },
  )
  .refine(
    (query) =>
      !query.minPrice ||
      !query.maxPrice ||
      Number(query.minPrice) <= Number(query.maxPrice),
    {
      path: ["maxPrice"],
      message: "El precio máximo debe ser mayor o igual al mínimo.",
    },
  );
export const moderateBody = z
  .strictObject({
    action: z.enum(["approve", "reject", "suspend", "resume"]),
    reason: z.string().trim().min(3).max(1000).optional(),
  })
  .refine(
    (row) => !["reject", "suspend"].includes(row.action) || Boolean(row.reason),
    {
      path: ["reason"],
      message: "Indica un motivo.",
    },
  );
export const availabilityBody = z
  .strictObject({
    start: z.iso.datetime(),
    end: z.iso.datetime(),
    capacity,
  })
  .refine((row) => Date.parse(row.start) < Date.parse(row.end), {
    path: ["end"],
    message: "La franja debe terminar después del inicio.",
  });
export const availabilitySlot = availabilityBody.safeExtend({
  id: uuidSchema,
  committed: capacity,
});
export const availabilityReplace = z.strictObject({
  slots: z.array(availabilityBody).max(50),
});
