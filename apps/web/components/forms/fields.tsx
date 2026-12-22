"use client";

import { useId, type ComponentProps } from "react";
import { ApiError } from "@/lib/api/client";

export const inputStyle =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input {...props} id={id} className={inputStyle} />
    </div>
  );
}

const messages: Record<string, string> = {
  INVALID_CREDENTIALS:
    "Comprueba el usuario y la contraseña, o consulta si tu cuenta está activa.",
  INVALID_CODE: "Ese código no es válido o ya fue utilizado.",
  TOO_MANY_ATTEMPTS:
    "Se alcanzó el límite de intentos. Vuelve a intentarlo más tarde.",
  WEAK_PASSWORD:
    "Usa entre 12 y 128 caracteres y evita contraseñas comunes o que incluyan tu usuario.",
  VALIDATION: "Revisa los datos del formulario.",
  STALE_VERSION: "El registro cambió. Actualiza los datos antes de reenviar.",
  VALIDITY_REQUIRED:
    "Completa el emisor o la vigencia que exige este tipo documental.",
  FORBIDDEN: "Tu cuenta no tiene el permiso necesario.",
  RIF_REQUIRED:
    "Selecciona una versión del RIF en revisión y vinculada a tu empresa.",
  NOT_FOUND: "No se encontró el registro solicitado.",
};
export function statusText(error: unknown) {
  if (error instanceof ApiError) {
    const message =
      error.problem?.detail ??
      messages[error.problem?.code ?? ""] ??
      error.message;
    return error.problem?.traceId
      ? `${message} Referencia ${error.problem.traceId}`
      : message;
  }
  return "No se pudo completar la solicitud. Intenta de nuevo.";
}
export function FormError({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
    >
      {error}
    </p>
  );
}
export function value(data: FormData, key: string) {
  const entry = data.get(key);
  return typeof entry === "string" ? entry : "";
}
