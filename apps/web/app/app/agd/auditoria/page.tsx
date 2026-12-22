"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import { accepted, history } from "@repo/contracts/ops/reports";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@repo/ui/components/button";
import { auditEvent, auditQuery } from "@repo/contracts/ops/operations";
import { pageOf } from "@repo/contracts/common/page";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";

export default function AuditPage() {
  const profile = useWorkspace();
  const allowed = profile.permissions.includes("ops.audit.read");
  const [filter, setFilter] = useState("");
  const [cursor, setCursor] = useState<string>();
  const [error, setError] = useState("");
  const query = new URLSearchParams(filter);
  if (cursor) query.set("cursor", cursor);
  const events = useQuery({
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "audit",
      filter,
      cursor,
    ],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api(`/v1/audit-events?${query}`, { schema: pageOf(auditEvent), signal }),
  });
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const filters = new URLSearchParams();
    for (const name of ["entityType", "entityId", "userId", "action"]) {
      const input = value(data, name).trim();
      if (input) filters.set(name, input);
    }
    for (const name of ["from", "to"]) {
      const input = value(data, name);
      if (input)
        filters.set(
          name,
          new Date(
            `${input}T${name === "from" ? "00:00:00.000" : "23:59:59.999"}-04:00`,
          ).toISOString(),
        );
    }
    if (!auditQuery.safeParse(Object.fromEntries(filters)).success) {
      setError("Revisa el usuario, la entidad y las fechas.");
      return;
    }
    setError("");
    setCursor(undefined);
    setFilter(filters.toString());
  }

  return (
    <section className="space-y-5">
      <ModuleTitle>Bitácora</ModuleTitle>
      {!allowed ? (
        <p>Tu cuenta no tiene permiso para consultar la bitácora.</p>
      ) : (
        <>
          <form
            onSubmit={applyFilters}
            className="grid gap-3 rounded-xl border p-5 md:grid-cols-3"
          >
            <Field name="action" label="Acción" maxLength={120} />
            <Field name="entityType" label="Tipo de entidad" maxLength={80} />
            <Field name="entityId" label="Identificador de entidad" />
            <Field name="userId" label="Identificador de usuario" />
            <Field name="from" label="Desde (Caracas)" type="date" />
            <Field name="to" label="Hasta (Caracas)" type="date" />
            <Button type="submit">Aplicar filtros</Button>
            <Button asChild variant="outline">
              <a href={`/v1/audit-events?format=csv&${filter}`}>Exportar CSV</a>
            </Button>
          </form>
          <FormError
            error={error || (events.error ? statusText(events.error) : "")}
          />
          <Reports filter={filter} />
          {events.isPending && <p role="status">Cargando bitácora…</p>}
          {events.data?.items.length === 0 && (
            <p>No hay eventos con estos filtros.</p>
          )}
          <ol className="divide-y rounded-xl border [&:empty]:hidden">
            {events.data?.items.map((event) => (
              <li key={event.id} className="space-y-1 p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-medium">
                    {event.action} · {event.result}
                  </h2>
                  <time dateTime={event.occurredAt}>
                    {new Date(event.occurredAt).toLocaleString("es-VE", {
                      timeZone: "America/Caracas",
                    })}
                  </time>
                </div>
                <p className="break-all text-muted-foreground">
                  {event.entityType}
                  {event.entityId ? ` · ${event.entityId}` : ""}
                </p>
                {event.reason && <p>{event.reason}</p>}
                <p className="break-all text-xs text-muted-foreground">
                  Referencia {event.traceId}
                </p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            {cursor && (
              <Button variant="outline" onClick={() => setCursor(undefined)}>
                Volver al inicio
              </Button>
            )}
            {events.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() => setCursor(events.data?.nextCursor ?? undefined)}
              >
                Siguiente página
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Reports({ filter }: { filter: string }) {
  const profile = useWorkspace();
  const [code, setCode] = useState("bitacora");
  const runs = useQuery({
    queryKey: [
      "reports",
      profile.active?.organizationId,
      profile.active?.recintoId,
      profile.user.id,
    ],
    queryFn: ({ signal }) =>
      api("/v1/reports/runs", { signal, schema: history }),
    refetchInterval: (q) =>
      q.state.data?.some((r) => r.status === "pendiente") ? 3000 : false,
  });
  const request = useMutation({
    mutationFn: (body: object) =>
      api("/v1/reports/runs", { method: "POST", body, schema: accepted }),
    onSuccess: () => runs.refetch(),
  });
  const format = (date: string) =>
    new Date(date).toLocaleString("es-VE", { timeZone: "America/Caracas" });
  const params = Object.fromEntries(new URLSearchParams(filter));
  const issue = () =>
    request.mutate({
      ...params,
      code,
      to:
        params.to && Date.parse(params.to) < Date.now() ? params.to : undefined,
    });
  return (
    <section className="grid min-w-0 gap-4 rounded-xl border bg-card p-5 text-sm">
      <div>
        <h2 className="text-lg font-semibold">Informes con fecha de corte</h2>
        <p>
          Usa los filtros aplicados arriba. El corte será el final del período o
          la hora actual, lo que ocurra primero. Los archivos duran 30 días.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <select
          className="rounded-md border bg-background p-2"
          aria-label="Tipo de reporte"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        >
          <option value="bitacora">Detalle de eventos</option>
          <option value="acciones">Resumen por acción y resultado</option>
        </select>
        <Button disabled={request.isPending} onClick={issue}>
          Generar informe
        </Button>
        <Button variant="outline" onClick={() => runs.refetch()}>
          Actualizar informes
        </Button>
      </div>
      <FormError
        error={
          request.error || runs.error
            ? statusText(request.error ?? runs.error)
            : ""
        }
      />
      <div className="max-h-96 divide-y overflow-auto" aria-live="polite">
        {runs.data?.map((r) => (
          <article key={r.id} className="grid gap-2 py-3">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>
                {r.parameters.code === "acciones" ? "Resumen" : "Detalle"} ·{" "}
                {format(r.cutoff)} (Caracas)
              </strong>
              <span>
                {r.status} {r.count !== null ? "· " + r.count + " filas" : ""}
              </span>
            </div>
            {r.error && <p role="alert">{r.error}</p>}
            {r.hash && (
              <details>
                <summary className="cursor-pointer">
                  Integridad y filtros · v{r.version}
                </summary>
                <p className="break-all font-mono text-xs">SHA-256 {r.hash}</p>
                <p className="break-all">
                  {Object.entries(r.parameters)
                    .filter(([key]) => !["code", "to"].includes(key))
                    .map(([k, v]) => k + " = " + v)
                    .join(" · ") || "Sin filtros adicionales"}
                </p>
              </details>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {r.files.map((f) => (
                <a
                  className="font-medium underline underline-offset-4"
                  key={f.id}
                  href={"/v1/reports/exports/" + f.id + "/content"}
                >
                  {f.format.toUpperCase()}
                </a>
              ))}
              {r.files[0] && (
                <small>Caduca el {format(r.files[0].expires)}</small>
              )}
              {r.status !== "pendiente" && (
                <Button
                  variant="outline"
                  disabled={request.isPending}
                  onClick={() => request.mutate(r.parameters)}
                >
                  Repetir corte
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
