"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@repo/ui/components/button";
import { auditSeal, queueEntry } from "@repo/contracts/ops/operations";
import { pageOf } from "@repo/contracts/common/page";
import { api } from "@/lib/api/client";
import { FormError, inputStyle, statusText } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { SystemStatus } from "@/components/system-status";

function Queue({
  kind,
  scope,
}: {
  kind: "jobs" | "events";
  scope: (string | null)[];
}) {
  const jobs = kind === "jobs";
  const [status, setStatus] = useState("fallido");
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const filters = new URLSearchParams({ status });
  if (cursor) filters.set("cursor", cursor);
  const query = useQuery({
    queryKey: [...scope, "queue", kind, status, cursor],
    queryFn: ({ signal }) =>
      api(`/v1/platform/${kind}?${filters}`, {
        schema: pageOf(queueEntry),
        signal,
      }),
  });

  async function retry(id: string) {
    setBusy(id);
    setError("");
    try {
      await api(`/v1/platform/${kind}/${id}/retry`, {
        method: "POST",
        schema: z.void(),
      });
      await query.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <section className="space-y-3 rounded-xl border p-5">
      <h2 className="font-semibold">{jobs ? "Trabajos" : "Eventos"}</h2>
      <label className="grid gap-1 text-sm">
        Estado
        <select
          className={inputStyle}
          value={status}
          onChange={(event) => {
            setCursor(undefined);
            setStatus(event.target.value);
          }}
        >
          <option value="fallido">Fallidos</option>
          <option value="pendiente">Pendientes</option>
          {jobs ? (
            <>
              <option value="en_curso">En curso</option>
              <option value="hecho">Completados</option>
            </>
          ) : (
            <option value="entregado">Entregados</option>
          )}
        </select>
      </label>
      <FormError
        error={error || (query.error ? statusText(query.error) : "")}
      />
      {query.isPending && <p role="status">Cargando…</p>}
      {query.data?.items.length === 0 && (
        <p className="text-sm">No hay registros en este estado.</p>
      )}
      <ul className="divide-y">
        {query.data?.items.map((item) => (
          <li className="space-y-2 py-3 text-sm" key={item.id}>
            <p className="break-words font-medium">{item.name}</p>
            <p>
              {item.status} · Intentos {item.attempts}
            </p>
            {item.lastError && (
              <p className="text-muted-foreground">{item.lastError}</p>
            )}
            {item.status === "fallido" && (
              <Button
                variant="outline"
                disabled={!!busy}
                onClick={() => void retry(item.id)}
              >
                Reintentar
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {cursor && (
          <Button variant="outline" onClick={() => setCursor(undefined)}>
            Volver al inicio
          </Button>
        )}
        {query.data?.nextCursor && (
          <Button
            variant="outline"
            onClick={() => setCursor(query.data?.nextCursor ?? undefined)}
          >
            Siguiente página
          </Button>
        )}
      </div>
    </section>
  );
}

export default function InternalOperations() {
  const profile = useWorkspace();
  const scope = [
    profile.active?.organizationId ?? null,
    profile.active?.recintoId ?? null,
  ];
  const platform = profile.memberships.some(
    (member) =>
      member.organizationId === profile.active?.organizationId &&
      member.kind === "plataforma",
  );
  const manage = platform && profile.permissions.includes("ops.job.manage");
  const readAudit = platform && profile.permissions.includes("ops.audit.read");
  const seals = useQuery({
    queryKey: [...scope, "audit-seals"],
    enabled: readAudit,
    queryFn: ({ signal }) =>
      api("/v1/platform/audit-seals", { schema: z.array(auditSeal), signal }),
  });
  return (
    <section className="space-y-5">
      <ModuleTitle>Operación interna</ModuleTitle>
      {!manage && !readAudit && (
        <p>Tu cuenta no tiene acceso a la operación interna.</p>
      )}
      {manage && (
        <>
          <SystemStatus />
          <div className="grid gap-4 lg:grid-cols-2">
            <Queue kind="events" scope={scope} />
            <Queue kind="jobs" scope={scope} />
          </div>
        </>
      )}
      {readAudit && (
        <section className="space-y-3 rounded-xl border p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Sellos de bitácora</h2>
            <Link href="/app/agd/auditoria" className="text-sm underline">
              Consultar bitácora
            </Link>
          </div>
          <FormError error={seals.error ? statusText(seals.error) : ""} />
          {seals.isPending && <p role="status">Verificando sellos…</p>}
          {seals.data?.length === 0 && <p>Aún no se han generado sellos.</p>}
          <ul className="divide-y">
            {seals.data?.map((seal) => (
              <li key={seal.seq} className="space-y-1 py-3 text-sm">
                <p>
                  Sello {seal.seq} ·{" "}
                  {seal.intact ? "Íntegro" : "Requiere investigación"} ·{" "}
                  {seal.rowCount} registros
                </p>
                <p className="break-all font-mono text-xs text-muted-foreground">
                  {seal.digest}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
