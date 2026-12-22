import { z } from "zod";
import { uuidSchema as id } from "../common/ids.js";
import { sessionParams } from "../identity/auth.js";
import { fileInput, saved } from "../ops/messages.js";
import { container, manifestInput } from "./manifests.js";

const label = z.string().trim().min(1).max(100);
const code = label.toUpperCase();
const positive = (pattern: RegExp) =>
  z
    .string()
    .regex(pattern)
    .refine((value) => Number(value) > 0);
const ship = {
  length: positive(/^\d{1,3}(\.\d{1,2})?$/),
  draft: positive(/^\d{1,2}(\.\d{1,2})?$/),
  etd: z.iso.datetime({ offset: true }),
};
/** Lo que el manifiesto no dice y la terminal necesita para asignar muelle. */
export const announceInput = z.strictObject(ship);
/** Buque que llega sin carga para descargar: solo viene a cargar. */
export const callInput = z
  .strictObject({
    terminalId: id,
    imo: z.string().regex(/^\d{7}$/),
    name: label,
    flag: manifestInput.shape.flag,
    voyage: code,
    eta: z.iso.datetime({ offset: true }),
    ...ship,
  })
  .refine((b) => Date.parse(b.eta) < Date.parse(b.etd));
export const loadInput = z.strictObject({
  containers: z
    .array(
      z.strictObject({
        number: container.shape.number,
        isoType: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[24L][A-Z0-9]{3}$/),
        seal: code,
        booking: code,
        cargoClass: code.default("GENERAL"),
      }),
    )
    .min(1)
    .max(2000)
    .refine((list) => new Set(list.map((c) => c.number)).size === list.length),
});
export const manifestFile = fileInput.extend({
  reference: manifestInput.shape.reference,
  terminalId: id.optional(),
});
/** Archivo listo para descargar. */
export const fileOutput = z.object({ name: z.string(), body: z.string() });

const errors = [400, 401, 403, 404, 409, 422] as const;
const file = {
  access: "permission",
  permission: "customs.manifest.file",
  method: "post",
  status: 201,
  response: saved,
  errors,
} as const;
const read = {
  access: "permission",
  method: "get",
  status: 200,
  params: sessionParams,
  response: fileOutput,
  errors: [400, 401, 403, 404, 422],
} as const;
export const exchangeRoutes = [
  {
    ...file,
    path: "/v1/customs/manifests/{id}/announce",
    params: sessionParams,
    request: announceInput,
  },
  { ...file, path: "/v1/customs/vessel-calls", request: callInput },
  {
    ...file,
    path: "/v1/customs/vessel-calls/{id}/load-list",
    params: sessionParams,
    request: loadInput,
  },
  { ...file, path: "/v1/customs/manifests/import", request: manifestFile },
  {
    ...file,
    permission: "customs.manifest.house",
    path: "/v1/customs/manifest-bills/{id}/houses/import",
    params: sessionParams,
    request: fileInput,
  },
  {
    ...read,
    permission: "customs.manifest.read",
    path: "/v1/customs/manifests/{id}/xml",
  },
  {
    ...read,
    permission: "customs.manifest.read",
    path: "/v1/customs/manifest-bills/{id}/xml",
  },
  {
    ...read,
    permission: "customs.case.read",
    path: "/v1/customs/declarations/{id}/xml",
  },
] as const;
