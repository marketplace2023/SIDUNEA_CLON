import { join } from "node:path";
import { z } from "zod";
import { readFile, statfs } from "node:fs/promises";
export function diskDashboard(root: string, backup?: string): DashboardSource {
  return async (code) => {
    if (code !== "ti") return [];
    const info = await statfs(root).catch(() => null);
    const evidence = backup
      ? await readFile(join(backup, "last-verified.json"), "utf8")
          .then((data) =>
            z
              .object({
                verifiedAt: z.iso.datetime(),
                seconds: z.number().int().nonnegative(),
                references: z.number().int().nonnegative(),
                point: z.string().regex(/^\d{8}T\d{15}Z$/),
              })
              .parse(JSON.parse(data)),
          )
          .catch(() => null)
      : null;
    return [
      {
        label: "Última copia verificada",
        unit: "días",
        ...(evidence
          ? {
              note: `${evidence.verifiedAt} · ${evidence.references} referencias · ${evidence.seconds} s${evidence.seconds > 14400 ? " · RTO excedido" : ""}`,
              query: sql`select 'backup' id, ${evidence.point}::text title, floor(extract(epoch from now()-${evidence.verifiedAt}::timestamptz)/86400) amount`,
            }
          : { note: "Sin evidencia de restauración verificada." }),
      },
      {
        label: "Disco disponible",
        unit: "GiB",
        ...(info
          ? {
              query: sql`select 'disk' id,'Volumen de documentos' title,${((info.bavail * info.bsize) / 1073741824).toFixed(2)}::numeric amount`,
            }
          : { note: "No se pudo consultar el volumen de documentos." }),
      },
    ];
  };
}
import { sql } from "drizzle-orm";
import { type DashboardSource } from "../../platform/db/dashboard.js";
export const opsDashboard: DashboardSource = (code) =>
  code === "ti"
    ? [
        {
          label: "Eventos fallidos",
          section: "blocked",
          query: sql`select id,concat_ws(' · ',name,created_at) title from ops.outbox_events where status='fallido'`,
        },
        {
          label: "Trabajos fallidos",
          section: "blocked",
          query: sql`select id,concat_ws(' · ',kind,run_at) title from ops.internal_jobs where status='fallido'`,
        },
        {
          label: "Retraso máximo del worker",
          unit: "s",
          mode: "max",
          note: "Tiempo desde la fecha de ejecución de los trabajos y eventos pendientes.",
          query: sql`select id,kind title,round(extract(epoch from now()-run_at)) amount from ops.internal_jobs where status='pendiente' and run_at<=now() union all select id,name title,round(extract(epoch from now()-next_attempt_at)) amount from ops.outbox_events where status='pendiente' and next_attempt_at<=now()`,
        },
      ]
    : [];
