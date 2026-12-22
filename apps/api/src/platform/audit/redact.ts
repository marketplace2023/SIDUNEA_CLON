type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type AuditChanges = Record<string, Json>;

function redactValue(value: Json): Json {
  if (Array.isArray(value)) return value.map(redactValue);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key]) =>
          !/(password|contrasena|token|secret|secreto|code|codigo|hash)/.test(
            key
              .toLowerCase()
              .normalize("NFD")
              .replace(/\p{Mark}/gu, ""),
          ),
      )
      .map(([key, child]) => [key, redactValue(child)]),
  );
}

export function redact(changes: AuditChanges): Json {
  return redactValue(changes);
}
