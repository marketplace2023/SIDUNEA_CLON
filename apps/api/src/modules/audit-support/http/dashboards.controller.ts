import { Controller, Get, Param, Header, Inject } from "@nestjs/common";
import { sql } from "drizzle-orm";
import {
  dashboard,
  dashboardParams,
  visiblePanels,
  type Panel,
} from "@repo/contracts/ops/dashboards";
import { SessionOnly } from "../../../platform/http/access.js";
import {
  CurrentSession,
  type SessionContext,
} from "../../../platform/http/request-context.js";
import { ZodPipe } from "../../../platform/http/zod.pipe.js";
import { AppError } from "../../../platform/http/app-error.js";
import { Database } from "../../../platform/db/database.js";
import {
  sources,
  type DashboardSource,
  type Metric,
} from "../../../platform/db/dashboard.js";
@Controller("dashboards")
export class DashboardsController {
  constructor(
    private readonly db: Database,
    @Inject(sources) private readonly providers: DashboardSource[],
  ) {}
  @Get(":code")
  @SessionOnly()
  @Header("Cache-Control", "private, no-store")
  read(
    @CurrentSession() ctx: SessionContext,
    @Param(new ZodPipe(dashboardParams)) { code }: { code: Panel },
  ) {
    if (
      !ctx.orgId ||
      !visiblePanels([...ctx.permissions], ctx.orgKind).some(
        (p) => p[0] === code,
      )
    )
      throw new AppError(403, "FORBIDDEN");
    return this.db.run(
      { ...ctx, mode: code === "ti" ? "platform" : "tenant" },
      async () => {
        const stamp = await this.db
          .tx()
          .execute<{ time: string }>(
            sql`select to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') time`,
          );
        const metrics = [];
        for (const source of this.providers)
          for (const item of await source(code, ctx))
            metrics.push(...(await this.measure(item)));
        return dashboard.parse({ asOf: stamp.rows[0]!.time, metrics });
      },
      true,
    );
  }
  private async measure({
    label,
    section = "overview",
    query,
    unit = "",
    note = "",
    mode = "sum",
  }: Metric) {
    if (!query) return [{ label, section, note, unit, value: null, rows: [] }];
    // Each source supplies id, title, optional amount, denominator and grouping label.
    const aggregate =
      mode === "ratio"
        ? sql`round(100*sum(amount)/nullif(sum(base),0),2)`
        : mode === "average"
          ? sql`round(avg(amount),2)`
          : mode === "max"
            ? sql`max(amount)`
            : sql`sum(amount)`;
    const { rows } = await this.db.tx()
      .execute(sql`with data as (select to_jsonb(t) j from (${query}) t), items as (
select j->>'id' id,j->>'title' title,coalesce((j->>'amount')::numeric,1) amount,(j->>'base')::numeric base,j->>'bucket' bucket from data)
select concat_ws(' · ',${label}::text,bucket) label,${unit}::text unit,${note}::text note,trim_scale(${aggregate})::text value,
jsonb_agg(jsonb_build_object('id',id,'title',title,'amount',trim_scale(amount)::text,'base',trim_scale(base)::text) order by title,id) rows
from items group by bucket order by count(*) desc,bucket`);
    return rows.length
      ? rows.map((row) => ({ ...row, section }))
      : [
          {
            label,
            section,
            note,
            unit,
            value: mode === "sum" ? "0" : null,
            rows: [],
          },
        ];
  }
}
