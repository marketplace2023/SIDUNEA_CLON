import { sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type { reportInput } from "@repo/contracts/ops/reports";
type Input = z.output<typeof reportInput>;
interface Definition {
  version: number;
  title: string;
  columns: string[];
  query: (filter: SQL) => SQL;
}
export const definitions: Record<Input["code"], Definition> = {
  bitacora: {
    version: 1,
    title: "Bitácora de eventos",
    columns: [
      "Evento",
      "Fecha UTC",
      "Usuario",
      "Acción",
      "Entidad",
      "Identificador",
      "Resultado",
      "Traza",
    ],
    query: (filter) =>
      sql`select array[id::text,to_char(occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),coalesce(user_id::text,''),action,entity_type,coalesce(entity_id::text,''),result,trace_id] cells from ops.audit_events where ${filter} order by occurred_at,id limit 10001`,
  },
  acciones: {
    version: 1,
    title: "Resumen de acciones",
    columns: ["Acción", "Resultado", "Total"],
    query: (filter) =>
      sql`select array[action,result,count(*)::text] cells from ops.audit_events where ${filter} group by action,result order by action,result limit 10001`,
  },
};
export function auditFilter(p: Input, site: string | null) {
  const filter = sql`organization_id=core.current_org() and (${site}::uuid is null or recinto_id=${site}) and occurred_at<=${p.to!} and (${p.from ?? null}::timestamptz is null or occurred_at>=${p.from ?? null}) and (${p.action ?? null}::text is null or action=${p.action ?? null}) and (${p.userId ?? null}::uuid is null or user_id=${p.userId ?? null}) and (${p.entityType ?? null}::text is null or entity_type=${p.entityType ?? null}) and (${p.entityId ?? null}::uuid is null or entity_id=${p.entityId ?? null})`;

  return filter;
}
