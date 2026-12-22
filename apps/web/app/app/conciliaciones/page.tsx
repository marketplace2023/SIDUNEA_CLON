"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  comparisonNames,
  reconciliations,
  explained,
} from "@repo/contracts/ops/reconciliation";
import { Button } from "@repo/ui/components/button";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";
import { FormError, inputStyle, statusText } from "@/components/forms/fields";
const local = (date: string) =>
  new Date(date).toLocaleString("es-VE", { timeZone: "America/Caracas" });
const filters = [
  ["abierta", "Abiertas"],
  ["explicada", "Explicadas"],
  ["corregida", "Corregidas"],
] as const;
export default function ReconciliationPage() {
  const profile = useWorkspace();
  if (!profile.permissions.includes("ops.reconcile.manage") || !profile.active)
    return <p>No tienes acceso a las conciliaciones en esta organización.</p>;
  return (
    <Inbox
      key={[
        profile.user.id,
        profile.active.organizationId,
        profile.active.recintoId,
      ].join("/")}
    />
  );
}
function Inbox() {
  const profile = useWorkspace();
  const [kind, setKind] = useState("");
  const [tab, setTab] = useState("abierta");
  const q = useQuery({
    queryKey: ["reconciliation", profile.user.id, profile.active],
    queryFn: ({ signal }) =>
      api("/v1/reconciliation-items", { signal, schema: reconciliations }),
  });
  const mutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api(`/v1/reconciliation-items/${id}/explain`, {
        method: "POST",
        schema: explained,
        body: { explanation: reason },
      }),
    onSuccess: async () => {
      await q.refetch();
      setTab("explicada");
    },
  });
  const items = q.data?.items.filter((i) => !kind || kind === i.kind) ?? [];
  const visible = items.filter((i) => i.status === tab);
  return (
    <section className="grid min-w-0 gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <ModuleTitle>Conciliaciones</ModuleTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            Comparación nocturna · 02:10, hora de Caracas
          </p>
        </div>
        <Button
          variant="outline"
          disabled={q.isFetching}
          onClick={() => q.refetch()}
        >
          Actualizar lista
        </Button>
      </header>
      {q.data && (
        <>
          <details className="rounded-xl border p-4 text-sm">
            <summary className="cursor-pointer font-medium">
              Últimas comprobaciones
            </summary>
            {!q.data.checks.length && (
              <p className="mt-3">
                Todavía no se ha ejecutado la primera comprobación.
              </p>
            )}
            {q.data.checks.map((c) => (
              <p
                className="mt-3 flex flex-wrap justify-between gap-2"
                key={c.kind}
              >
                {comparisonNames[c.kind]} <time>{local(c.checkedAt)}</time>
              </p>
            ))}
          </details>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="text-sm">
              Comparación
              <select
                className={inputStyle}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">Todas las comparaciones</option>
                {Object.entries(comparisonNames).map(([k, title]) => (
                  <option key={k} value={k}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              {filters.map(([status, label]) => (
                <Button
                  key={status}
                  aria-pressed={tab === status}
                  variant={tab === status ? "default" : "outline"}
                  onClick={() => setTab(status)}
                >
                  {label} ({items.filter((i) => i.status === status).length})
                </Button>
              ))}
            </div>
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {tab === "corregida"
              ? "Diferencias que dejaron de detectarse en los últimos 30 días."
              : "La explicación queda registrada. La siguiente comprobación confirmará si persiste la diferencia."}
          </p>
          {!visible.length && q.data.checks.length > 0 && (
            <p className="rounded-xl border p-6">
              No hay diferencias en esta vista.
            </p>
          )}
          {visible.map((i) => (
            <article
              key={i.id}
              className="grid min-w-0 gap-3 rounded-xl border bg-card p-5 text-sm wrap-anywhere"
            >
              <p className="text-muted-foreground">
                {comparisonNames[i.kind]} · {i.status}
              </p>
              <h2 className="text-lg font-semibold">{i.reference}</h2>
              <p className="font-mono text-xs">{i.entityId}</p>
              <dl className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Esperado", i.expected],
                  ["Encontrado", i.found],
                ].map(([label, v]) => (
                  <div key={label} className="rounded-lg bg-muted p-3">
                    <dt>{label}</dt>
                    <dd className="text-base font-semibold tabular-nums">
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>
              <p>
                Detectada el {local(i.detectedAt)} · Última detección el{" "}
                {local(i.lastSeen)}
              </p>
              {i.explanation && (
                <div className="border-l-2 pl-3">
                  <p className="whitespace-pre-wrap">{i.explanation}</p>
                  <small>
                    {i.author} · {i.explainedAt && local(i.explainedAt)}
                  </small>
                </div>
              )}
              {i.correctedAt && (
                <p>Corrección comprobada el {local(i.correctedAt)}</p>
              )}
              {i.status === "abierta" && (
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = String(
                      new FormData(e.currentTarget).get("reason"),
                    ).trim();
                    mutation.mutate({ id: i.id, reason });
                  }}
                >
                  <label>
                    Explicación
                    <textarea
                      name="reason"
                      className={inputStyle + " min-h-24"}
                      required
                      minLength={3}
                      maxLength={1500}
                    />
                  </label>
                  <Button
                    className="justify-self-start"
                    disabled={mutation.isPending}
                  >
                    Registrar explicación
                  </Button>
                  {mutation.variables?.id === i.id && mutation.error && (
                    <FormError error={statusText(mutation.error)} />
                  )}
                </form>
              )}
            </article>
          ))}
        </>
      )}
      {q.isLoading && <p role="status">Consultando diferencias…</p>}
      {q.error && <FormError error={statusText(q.error)} />}
    </section>
  );
}
