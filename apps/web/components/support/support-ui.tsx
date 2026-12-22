"use client";

import { useWorkspace } from "@/components/shell/workspace";
import { inputStyle } from "@/components/forms/fields";

export {
  QueryFeedback,
  Pagination,
  localTime,
} from "@/components/market/purchase-ui";

export const ticketStates = {
  abierto: "Abierto",
  asignado: "Asignado",
  en_atencion: "En atención",
  en_espera: "En espera",
  resuelto: "Resuelto",
  cerrado: "Cerrado",
};
export const categories = {
  cuenta: "Cuenta y acceso",
  marketplace: "Marketplace",
  documentos: "Documentos",
  operacion: "Operación",
  otro: "Otro",
};
export const priorities = {
  P1: "P1 · Crítica",
  P2: "P2 · Alta",
  P3: "P3 · Normal",
  P4: "P4 · Baja",
};
export const articleStates = {
  borrador: "Borrador",
  publicado: "Publicado",
  retirado: "Retirado",
};

export function useSupportScope() {
  const profile = useWorkspace();
  const org = profile.active?.organizationId;
  const platform = profile.memberships.some(
    (member) => member.organizationId === org && member.kind === "plataforma",
  );
  return {
    scope: [org ?? null, profile.active?.recintoId ?? null, profile.user.id],
    manage: platform && profile.permissions.includes("ops.ticket.manage"),
    publish: platform && profile.permissions.includes("ops.help.manage"),
  };
}

export function Select({
  label,
  options,
  children,
  ...props
}: React.ComponentProps<"select"> & {
  label: string;
  options: Record<string, string>;
}) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <select {...props} className={inputStyle}>
        {children}
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TextArea({
  label,
  ...props
}: React.ComponentProps<"textarea"> & { label: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <textarea {...props} className={inputStyle + " resize-y"} />
    </label>
  );
}
