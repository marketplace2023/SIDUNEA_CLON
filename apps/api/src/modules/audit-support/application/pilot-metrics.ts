import type { z } from "zod";
import type { pilotReport } from "@repo/contracts/ops/pilots";
import { AppError } from "../../../platform/http/app-error.js";
type Report = z.output<typeof pilotReport>;
export function measure(
  e: Report["evidence"],
  truth: Report["truth"],
): Report["metrics"] {
  const verified = new Map(truth.map((t) => [t.id, new Set(t.real)]));
  if (
    verified.size !== truth.length ||
    truth.length !== e.lines.length ||
    e.lines.some((l) => !verified.has(l.id))
  )
    throw new AppError(
      422,
      "INVALID_STATE",
      "Revisa todas las líneas del corte una sola vez.",
    );
  const missing: string[] = [],
    falseAlerts: string[] = [];
  let actual = 0,
    alerts = 0;
  for (const line of e.lines) {
    const real = verified.get(line.id)!;
    actual += real.size;
    alerts += line.alerts.length;
    for (const k of real)
      if (!line.alerts.includes(k)) missing.push(line.reference + " · " + k);
    for (const k of line.alerts)
      if (!real.has(k)) falseAlerts.push(line.reference + " · " + k);
  }
  const metrics: Report["metrics"] = [];
  function add(
    name: string,
    criterion: string,
    total: number,
    exceptions: string[],
    target: "95" | "100" | "observe" | "5" | "0",
  ) {
    const n =
      target === "5" || target === "0"
        ? exceptions.length
        : total - exceptions.length;
    const value = !total
      ? null
      : target === "0"
        ? n
        : Math.round((10000 * n) / total) / 100;
    const met =
      !total || target === "observe"
        ? null
        : target === "0"
          ? n === 0
          : target === "5"
            ? n * 100 <= 5 * total
            : n * 100 >= Number(target) * total;
    metrics.push({
      name,
      criterion,
      numerator: n,
      denominator: total,
      value,
      goal: {
        "95": "≥ 95 %",
        "100": "100 %",
        observe: "Se mide",
        "5": "≤ 5 %",
        "0": "0",
      }[target],
      met,
      exceptions,
    });
  }
  const docs = e.documents,
    critical = docs.filter((d) => d.critical);
  const gaps = (rows: typeof docs, key: "covered" | "conforming") =>
    rows.filter((r) => !r[key]).map((r) => r.operation + " · " + r.code);
  add(
    "Cobertura documental",
    "Requisitos con evidencia legible / exigidos",
    docs.length,
    gaps(docs, "covered"),
    "95",
  );
  add(
    "Cobertura de críticos",
    "Críticos con evidencia legible / críticos exigidos",
    critical.length,
    gaps(critical, "covered"),
    "100",
  );
  add(
    "Conformidad documental",
    "Requisitos conformes y vigentes / exigidos",
    docs.length,
    gaps(docs, "conforming"),
    "observe",
  );
  add(
    "Trazabilidad",
    "Hechos con evento, autor y evidencia exigida / previstos",
    e.events.length,
    e.events.filter((f) => !f.ok).map((f) => f.operation + " · " + f.code),
    "95",
  );
  add(
    "Discrepancias detectadas",
    "Detectadas / reales según revisión de operaciones",
    actual,
    missing,
    "95",
  );
  add(
    "Falsos positivos",
    "Alertas sin causa / alertas totales",
    alerts,
    falseAlerts,
    "5",
  );
  add(
    "Liberaciones críticas erróneas",
    "Cruces con alguna condición incumplida",
    e.exits.length,
    e.exits.filter((g) => !g.ok).map((g) => g.operation + " · " + g.detail),
    "0",
  );
  add(
    "Diferencias físicas sin explicar",
    "Líneas sin conteo o sin conciliación con el kardex",
    e.lines.length,
    e.lines
      .filter((l) => l.unexplained)
      .map((l) => l.reference + " · " + l.detail),
    "0",
  );
  return metrics;
}
