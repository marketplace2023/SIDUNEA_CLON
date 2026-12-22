import { z } from "zod";
const id = z.uuid(),
  name = z.string().trim().min(2).max(120),
  reason = z.string().trim().min(5).max(500),
  code = z.string().trim().min(1).max(48).toUpperCase(),
  date = z.iso.datetime({ offset: true });
const vehicle = { plate: code, driverId: code },
  crossing = { appointmentId: id, ...vehicle };
const weight = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,4})?$/)
  .refine((x) => Number(x) > 0);
export const inputs = {
  window: z
    .strictObject({
      from: date,
      until: date,
      capacity: z.coerce.number().int().positive().max(10000),
    })
    .refine((x) => Date.parse(x.from) < Date.parse(x.until)),
  assign: z.strictObject({ visitId: id, carrierId: id }),
  delivery: z.strictObject({
    carrierId: id,
    number: code,
    isoType: code.regex(/^[24L][A-Z0-9]{3}$/),
    seal: code,
    cargoClass: code,
    bl: code,
  }),
  book: z.strictObject({
    assignmentId: id,
    windowId: id,
    driver: name,
    ...vehicle,
  }),
  cancel: z.strictObject({}),
  enter: z.strictObject(crossing),
  exit: z.strictObject({ ...crossing, seal: code }),
  weigh: z
    .strictObject({
      appointmentId: id,
      equipmentId: id,
      gross: weight,
      tare: weight,
    })
    .refine((x) => Number(x.gross) >= Number(x.tare)),
  eir: z
    .strictObject({
      appointmentId: id,
      seal: code,
      condition: z.enum(["bueno", "danado"]),
      damages: z.string().trim().max(600),
      representative: name,
    })
    .refine((x) => x.condition === "bueno" || x.damages.length > 0),
  hold: z.strictObject({
    origin: z.enum(["aduana", "seguridad", "hse", "comercial"]),
    reason,
  }),
  lift: z.strictObject({ reason }),
};
export type Command = {
  [K in keyof typeof inputs]: {
    kind: K;
    body: z.output<(typeof inputs)[K]>;
    id: string;
  };
}[keyof typeof inputs];
const row = z.object({
  id,
  title: z.string(),
  status: z.string().nullish(),
  detail: z.string().nullish(),
  parent: id.nullish(),
  visit: id.nullish(),
  start: z.string().nullish(),
  finish: z.string().nullish(),
  entered: z.boolean().optional(),
  weighed: z.boolean().optional(),
  inspected: z.boolean().optional(),
  available: z.number().optional(),
  purpose: z.string().optional(),
  codecoReference: z.string().nullish(),
  messageId: id.nullish(),
});
export type Row = z.output<typeof row>;
export const gate = z.object({
  windows: z.array(row),
  carriers: z.array(row),
  visits: z.array(row),
  assignments: z.array(row),
  bookings: z.array(row),
  scales: z.array(row),
  holds: z.array(row),
  events: z.array(row),
  weights: z.array(row),
  records: z.array(row),
});
export const paths = {
  desk: "tos/gate",
  agenda: "tos/gate/agenda",
  controls: "tos/gate/controls",
  window: "tos/gate-windows",
  assign: "tos/gate-assignments",
  delivery: "tos/gate-deliveries",
  book: "tos/gate-appointments",
  cancel: "tos/gate-appointments/:id/cancel",
  enter: "tos/gate/in",
  exit: "tos/gate/out",
  weigh: "tos/weighings",
  eir: "tos/eir-records",
  hold: "tos/container-visits/:id/holds",
  lift: "tos/container-holds/:id/lift",
} as const;
