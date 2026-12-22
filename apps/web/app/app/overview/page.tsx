"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import {
  organizationKind,
  organizationResult,
} from "@repo/contracts/identity/organizations";
import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { api } from "@/lib/api/client";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";

const labels: Record<z.output<typeof organizationKind>, string> = {
  agd: "Almacén general de depósito",
  terminal: "Terminal",
  transportista: "Transportista",
  agente_aduanal: "Agente aduanal",
  operador_logistico: "Operador logístico",
  proveedor: "Proveedor",
  aseguradora: "Aseguradora",
  academia: "Academia",
  cliente: "Cliente",
  naviera: "Naviera",
  financiera: "Financiera",
};
export default function Overview() {
  const profile = useWorkspace();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await api("/v1/organizations", {
        method: "POST",
        schema: organizationResult,
        body: {
          legalName: value(data, "legal"),
          tradeName: value(data, "trade"),
          taxId: value(data, "rif").toUpperCase(),
          kind: value(data, "kind"),
        },
      });
      window.location.assign(
        new URL("/app/organizacion", window.location.origin),
      );
    } catch (error) {
      setError(statusText(error));
      setBusy(false);
    }
  }
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/v1/invitations/accept", {
        method: "POST",
        schema: z.void(),
        body: { code: value(new FormData(event.currentTarget), "code").trim() },
      });
      window.location.reload();
    } catch (error) {
      setError(statusText(error));
      setBusy(false);
    }
  }
  return (
    <section className="space-y-6">
      <ModuleTitle>Espacio de trabajo</ModuleTitle>
      {profile.active ? (
        <p>
          Estás trabajando en{" "}
          <Link className="underline" href="/app/organizacion">
            {profile.memberships.find(
              (member) =>
                member.organizationId === profile.active?.organizationId,
            )?.organizationName ?? "tu organización"}
          </Link>
          .
        </p>
      ) : (
        profile.memberships.length > 0 && (
          <p>
            Selecciona una organización en el encabezado para empezar a
            trabajar.
          </p>
        )
      )}
      <FormError error={error} />
      <div className="grid max-w-5xl gap-5 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Crear organización</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={create} className="grid gap-4">
              <Field
                label="Razón social"
                name="legal"
                required
                maxLength={160}
              />
              <Field
                label="Nombre comercial"
                name="trade"
                required
                maxLength={160}
              />
              <Field
                label="RIF"
                name="rif"
                required
                placeholder="J-00000000-0"
              />
              <label className="grid gap-1.5 text-sm font-medium">
                Tipo
                <select name="kind" className={inputStyle}>
                  {organizationKind.options.map((kind) => (
                    <option key={kind} value={kind}>
                      {labels[kind]}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" disabled={busy}>
                Crear organización
              </Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Aceptar invitación</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={join} className="grid gap-4">
              <Field
                label="Código de invitación"
                name="code"
                required
                minLength={43}
                maxLength={43}
              />
              <Button variant="outline" type="submit" disabled={busy}>
                Aceptar invitación
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
