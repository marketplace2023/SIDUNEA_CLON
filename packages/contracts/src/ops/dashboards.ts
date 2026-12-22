import { z } from "zod";
export const panels = [
  ["cliente", "Cliente", "market.order.confirm"],
  ["gerencia", "Gerencia AGD", "agd.site.manage", "agd"],
  ["operaciones", "Operaciones AGD", "agd.inbound.authorize", "agd"],
  ["wms", "Supervisor WMS", "wms.count.manage", "agd"],
  ["aduana", "Aduana", "customs.case.review", "agd"],
  ["despacho", "Despacho", "agd.dispatch.execute", "agd"],
  ["finanzas", "Finanzas", "payments.payment.review"],
  ["tos", "Terminal TOS", "tos.operation.read", "terminal"],
  ["formacion", "Formación", "lms.competency.validate"],
  ["ti", "Tecnología", "ops.job.manage", "plataforma"],
] as const;
export type Panel = (typeof panels)[number][0];
export function visiblePanels(permissions: readonly string[], kind?: string) {
  return panels.filter(
    ([code, , permission, required]) =>
      (!required || kind === required) &&
      (permissions.includes(permission) ||
        (code === "formacion" && permissions.includes("lms.course.publish"))) &&
      (code !== "gerencia" || permissions.includes("agd.contract.approve")),
  );
}
export const dashboardParams = z.strictObject({
  code: z.enum(panels.map((p) => p[0])),
});
export const metricSections = [
  "blocked",
  "due",
  "approval",
  "overview",
] as const;
export type MetricSection = (typeof metricSections)[number];
export const dashboard = z.object({
  asOf: z.iso.datetime(),
  metrics: z.array(
    z.object({
      label: z.string(),
      section: z.enum(metricSections).default("overview"),
      unit: z.string(),
      value: z.string().nullable(),
      note: z.string(),
      rows: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          amount: z.string(),
          base: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export const dashboardRoutes = [
  {
    method: "get",
    path: "/v1/dashboards/{code}",
    access: "session",
    params: dashboardParams,
    response: dashboard,
    status: 200,
    errors: [400, 401, 403],
  },
] as const;
