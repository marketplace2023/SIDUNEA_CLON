export const conditions = {
  A: ["Identidad y habilitación", "Operaciones"],
  P: ["Permisos vigentes", "Aduana"],
  C: ["Régimen y pase de salida", "Aduana"],
  J: ["Ausencia de retenciones", "Jurídico"],
  F: ["Cobertura fiscal", "Contabilidad"],
  S: ["Existencia y reserva", "Almacén"],
  V: ["Documentos de salida", "Revisión documental"],
  R: ["Autorización independiente", "Gerencia"],
} as const;
export type Result = "cumple" | "no_cumple" | "desconocido" | "no_aplica";
export function decision(
  values: Record<keyof typeof conditions, Result>,
  beforeApproval = false,
) {
  const results = Object.entries(values).filter(
    ([key]) => !beforeApproval || key !== "R",
  );
  if (
    results.some(
      ([k, v]) =>
        v === "no_cumple" || (v === "no_aplica" && "AJSR".includes(k)),
    )
  )
    return "bloqueada";
  if (results.some(([, v]) => v === "desconocido")) return "pendiente";
  return beforeApproval ? "elegible" : "autorizada";
}
