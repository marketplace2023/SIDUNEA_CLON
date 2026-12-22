"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  createDocumentGrant,
  grantResult,
} from "@repo/contracts/identity/grants";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";

export function DocumentGrants({ documentId }: { documentId?: string }) {
  const profile = useWorkspace();
  const allowed = profile.permissions.includes("identity.grant.manage");
  const [source, setSource] = useState("soporte");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const grants = useQuery({
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "grants",
    ],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const items = await api("/v1/access-grants", {
        schema: z.array(grantResult),
        signal,
      });
      const now = Date.now();
      return items.filter(
        (item) => !item.revokedAt && Date.parse(item.validUntil) > now,
      );
    },
  });
  if (!allowed) return null;

  async function run(operation: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await operation();
      await grants.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const inputs = new FormData(form);
    const expiry = value(inputs, "until");
    if (!documentId || !expiry) return;
    const input = createDocumentGrant.safeParse({
      resourceType: "document",
      resourceId: documentId,
      granteeOrgId: value(inputs, "receiver"),
      scope: value(inputs, "scope"),
      sourceType: source,
      reason: value(inputs, "reason"),
      validUntil: new Date(`${expiry}:00-04:00`).toISOString(),
    });
    if (!input.success) {
      setError(
        "Comprueba la organización destinataria, el motivo y la vigencia.",
      );
      return;
    }
    void run(async () => {
      await api("/v1/access-grants", {
        method: "POST",
        schema: grantResult,
        body: input.data,
      });
      form.reset();
      setSource("soporte");
    });
  }

  const items = grants.data?.filter(
    (item) => !documentId || item.resourceId === documentId,
  );
  return (
    <section className="space-y-3 rounded-xl border p-5">
      <h2 className="font-medium">Concesiones de acceso</h2>
      <FormError
        error={error || (grants.error ? statusText(grants.error) : "")}
      />
      {grants.isPending && <p role="status">Cargando concesiones…</p>}
      {items?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No hay accesos temporales vigentes.
        </p>
      )}
      <ul className="divide-y">
        {items?.map((item) => (
          <li className="space-y-2 py-3 text-sm" key={item.id}>
            <p>
              {item.sourceType} ·{" "}
              {item.scope === "read" ? "Lectura" : "Escritura"} · Hasta{" "}
              {new Date(item.validUntil).toLocaleString("es-VE", {
                timeZone: "America/Caracas",
              })}
            </p>
            <p className="break-all text-muted-foreground">
              Organización destinataria {item.granteeOrgId}
            </p>
            <p>{item.reason}</p>
            {item.sourceType !== "revision" && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    api(`/v1/access-grants/${item.id}/revoke`, {
                      method: "POST",
                      schema: z.void(),
                      ifMatch: item.rowVersion,
                    }),
                  )
                }
              >
                Revocar acceso
              </Button>
            )}
          </li>
        ))}
      </ul>
      {documentId && (
        <form
          onSubmit={create}
          className="grid gap-3 border-t pt-4 sm:grid-cols-2"
        >
          <Field
            name="receiver"
            label="Identificador de la organización destinataria"
            required
          />
          <Field
            name="until"
            label="Válido hasta (Caracas)"
            type="datetime-local"
            required
          />
          <label className="grid gap-1 text-sm">
            Origen
            <select
              className={inputStyle}
              value={source}
              onChange={(event) => setSource(event.target.value)}
            >
              <option value="soporte">Soporte</option>
              <option value="mandato">Mandato</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Alcance
            <select
              className={inputStyle}
              name="scope"
              key={source}
              defaultValue="read"
            >
              <option value="read">Lectura</option>
              {source === "mandato" && <option value="write">Escritura</option>}
            </select>
          </label>
          <Field
            name="reason"
            label="Motivo del acceso"
            required
            minLength={3}
            maxLength={1000}
          />
          <Button type="submit" disabled={busy}>
            Conceder acceso
          </Button>
        </form>
      )}
    </section>
  );
}
