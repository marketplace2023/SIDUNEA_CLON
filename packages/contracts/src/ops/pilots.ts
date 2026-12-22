import { z } from "zod";
import { sessionParams } from "../identity/auth.js";
const name = z.string().trim().min(2).max(120);
export const scopePlan = z.strictObject({
  name,
  sites: z.array(z.uuid()).min(1).max(100),
  from: z.iso.datetime(),
  until: z.iso.datetime(),
  requirementsVersion: name,
  eventsVersion: name,
});
export const kinds = [
  "faltante",
  "sobrante",
  "dano",
  "peso",
  "identidad",
] as const;
const truth = z.array(
  z.strictObject({ id: z.uuid(), real: z.array(z.enum(kinds)).max(5) }),
);
const reason = z.string().trim().min(3).max(2000);
export const pilotAction = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("agree") }),
  z.strictObject({ action: z.literal("capture") }),
  z.strictObject({ action: z.literal("issue"), truth, reason }),
  z.strictObject({
    action: z.literal("decide"),
    accepted: z.boolean(),
    reason,
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);
export const evidence = z.object({
  documents: z.array(
    z.object({
      operation: z.string(),
      code: z.string(),
      critical: z.boolean(),
      covered: z.boolean(),
      conforming: z.boolean(),
      detail: z.string(),
    }),
  ),
  events: z.array(
    z.object({
      operation: z.string(),
      code: z.string(),
      ok: z.boolean(),
      detail: z.string(),
    }),
  ),
  lines: z.array(
    z.object({
      id: z.uuid(),
      reference: z.string(),
      detail: z.string(),
      alerts: z.array(z.enum(kinds)),
      unexplained: z.boolean(),
    }),
  ),
  exits: z.array(
    z.object({ operation: z.string(), ok: z.boolean(), detail: z.string() }),
  ),
});
const metric = z.object({
  name: z.string(),
  criterion: z.string(),
  numerator: z.number(),
  denominator: z.number(),
  value: z.number().nullable(),
  goal: z.string(),
  met: z.boolean().nullable(),
  exceptions: z.array(z.string()),
});
const site = z.object({ id: z.uuid(), name: z.string() });
export const pilotPlan = scopePlan.extend({
  locations: z.array(site),
  method: z.string(),
});
export const pilotReport = z.object({
  pilotId: z.uuid(),
  organization: z.uuid(),
  plan: pilotPlan,
  operations: z.uuid(),
  legal: z.uuid(),
  agreedAt: z.string(),
  capturedAt: z.string(),
  evidence,
  truth,
  reason,
  metrics: z.array(metric),
});
const summary = z.object({
  id: z.uuid(),
  plan: pilotPlan,
  operations: z.uuid(),
  legal: z.uuid().nullable(),
  agreedAt: z.string().nullable(),
  capturedAt: z.string().nullable(),
  digest: z.string().nullable(),
});
export const pilotList = z.object({
  sites: z.array(site),
  items: z.array(summary),
});
export const pilotDetail = summary.extend({
  snapshot: evidence.nullable(),
  report: pilotReport.nullable(),
  decisions: z.array(
    z.object({
      responsibility: z.string(),
      author: z.uuid(),
      accepted: z.boolean(),
      reason: z.string(),
      digest: z.string(),
      at: z.string(),
    }),
  ),
});
export const savedPilot = z.object({ id: z.uuid() });
const access = {
  access: "permission",
  permission: "agd.custody.read",
  errors: [400, 401, 403, 404, 409, 422],
} as const;
export const exportQuery = z.strictObject({
  format: z.enum(["json", "csv", "xlsx", "pdf"]).default("json"),
});
export const pilotRoutes = [
  {
    ...access,
    method: "get",
    path: "/v1/pilots",
    response: pilotList,
    status: 200,
  },
  {
    ...access,
    method: "post",
    path: "/v1/pilots",
    request: scopePlan,
    response: savedPilot,
    status: 201,
  },
  {
    ...access,
    method: "get",
    path: "/v1/pilots/{id}",
    params: sessionParams,
    response: pilotDetail,
    status: 200,
  },
  {
    ...access,
    method: "post",
    path: "/v1/pilots/{id}",
    params: sessionParams,
    request: pilotAction,
    response: savedPilot,
    status: 201,
  },
  {
    ...access,
    method: "get",
    path: "/v1/pilots/{id}/report",
    params: sessionParams,
    query: exportQuery,
    content: "pilot",
    status: 200,
  },
] as const;
