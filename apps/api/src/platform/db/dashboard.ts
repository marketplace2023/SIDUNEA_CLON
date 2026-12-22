import { sql, type SQL } from "drizzle-orm";
import type { MetricSection, Panel } from "@repo/contracts/ops/dashboards";
import type { SessionContext } from "../http/request-context.js";
export type Metric = {
  label: string;
  section?: MetricSection;
  query?: SQL;
  unit?: string;
  note?: string;
  mode?: "sum" | "average" | "ratio" | "max";
};
export type DashboardSource = (
  panel: Panel,
  ctx: SessionContext,
) => Metric[] | Promise<Metric[]>;
export const sources = Symbol("dashboards");
export const today = sql`(now() at time zone 'America/Caracas')::date`;
export const site = (column: SQL, ctx: SessionContext) =>
  ctx.recintoId ? sql`${column}=${ctx.recintoId}` : sql`true`;
