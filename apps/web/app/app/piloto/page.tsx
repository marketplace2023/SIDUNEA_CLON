"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  pilotList,
  pilotDetail,
  savedPilot,
  kinds,
} from "@repo/contracts/ops/pilots";
import { Button } from "@repo/ui/components/button";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";
import {
  Field,
  inputStyle,
  FormError,
  statusText,
} from "@/components/forms/fields";

const box =
  "grid min-w-0 gap-3 rounded-xl border bg-card p-5 text-sm wrap-anywhere";
const date = (s: string) =>
  new Date(s).toLocaleString("es-VE", { timeZone: "America/Caracas" });
const instant = (v: FormDataEntryValue | null) =>
  new Date(String(v) + "-04:00").toISOString();
export default function PilotPage() {
  const profile = useWorkspace();
  return (
    <Workspace
      key={[
        profile.user.id,
        profile.active?.organizationId,
        profile.active?.recintoId,
      ].join("/")}
    />
  );
}
function Workspace() {
  const profile = useWorkspace();
  const scope = [profile.user.id, profile.active, "pilots"];
  const operations = profile.permissions.includes("agd.site.manage");
  const legal = profile.permissions.includes("agd.release.waive");
  const [selected, select] = useState("");
  const q = useQuery({
    queryKey: scope,
    queryFn: ({ signal }) => api("/v1/pilots", { signal, schema: pilotList }),
  });
  const id = selected || q.data?.items[0]?.id;
  const detail = useQuery({
    queryKey: [...scope, id],
    enabled: !!id,
    queryFn: ({ signal }) =>
      api(`/v1/pilots/${id}`, { signal, schema: pilotDetail }),
  });
  const action = useMutation({
    mutationFn: (body: object) =>
      api("action" in body ? `/v1/pilots/${id}` : "/v1/pilots", {
        method: "POST",
        body,
        schema: savedPilot,
      }),
    onSuccess: async (r) => {
      select(r.id);
      await q.refetch();
      if (id === r.id) await detail.refetch();
    },
  });
  const p = detail.data;
  const owner = operations && p?.operations === profile.user.id;
  const counsel = legal && p?.legal === profile.user.id;
  const error = q.error ?? detail.error ?? action.error;
  return (
    <section className="grid min-w-0 gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTitle>Informe del piloto</ModuleTitle>
        <Button
          variant="outline"
          onClick={() => {
            q.refetch();
            if (id) detail.refetch();
          }}
        >
          Actualizar
        </Button>
      </header>
      {operations && q.data && (
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer font-medium">
            Proponer alcance
          </summary>
          {q.data.sites.length === 0 ? (
            <p>Configura primero la capacidad de un recinto AGD.</p>
          ) : (
            <form
              className="mt-4 grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                action.mutate(
                  {
                    name: f.get("name"),
                    sites: f.getAll("sites"),
                    from: instant(f.get("from")),
                    until: instant(f.get("until")),
                    eventsVersion: f.get("eventsVersion"),
                    requirementsVersion: f.get("requirementsVersion"),
                  },
                  {
                    onSuccess: () => {
                      form.reset();
                      form.closest("details")?.removeAttribute("open");
                    },
                  },
                );
              }}
            >
              <p className="text-sm">
                Jurídico debe confirmar el alcance antes del inicio. Las fechas
                se interpretan en hora de Caracas.
              </p>
              <Field
                name="name"
                label="Nombre del piloto"
                required
                minLength={2}
                maxLength={120}
              />
              <fieldset className="grid gap-2">
                <legend>Recintos incluidos</legend>
                {q.data.sites.map((s) => (
                  <label key={s.id}>
                    <input type="checkbox" name="sites" value={s.id} /> {s.name}
                  </label>
                ))}
              </fieldset>
              <div className="grid gap-3 md:grid-cols-2">
                <Field
                  name="from"
                  label="Inicio"
                  type="datetime-local"
                  step="1"
                  required
                />
                <Field
                  name="until"
                  label="Corte"
                  type="datetime-local"
                  step="1"
                  required
                />
                <Field
                  name="requirementsVersion"
                  label="Versión de requisitos"
                  required
                  minLength={2}
                />
                <Field
                  name="eventsVersion"
                  label="Versión de hechos"
                  required
                  minLength={2}
                />
              </div>
              <Button disabled={action.isPending}>Enviar a Jurídico</Button>
            </form>
          )}
        </details>
      )}
      {error && <FormError error={statusText(error)} />}
      {q.isLoading && <p>Cargando pilotos…</p>}
      {q.data && !q.data.items.length && (
        <p>Aún no hay pilotos en este alcance.</p>
      )}
      {!!q.data?.items.length && (
        <label>
          Piloto
          <select
            className={inputStyle}
            value={id}
            onChange={(e) => {
              select(e.target.value);
              action.reset();
            }}
          >
            {q.data.items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.plan.name} · {date(i.plan.until)}
              </option>
            ))}
          </select>
        </label>
      )}
      {p && (
        <div key={p.id} className="grid min-w-0 gap-4">
          <article className={box}>
            <h2 className="text-xl font-semibold">{p.plan.name}</h2>
            <p>
              {date(p.plan.from)} — {date(p.plan.until)} · Caracas
            </p>
            <p>{p.plan.locations.map((l) => l.name).join(", ")}</p>
            <p>
              Requisitos {p.plan.requirementsVersion} · Hechos{" "}
              {p.plan.eventsVersion}
            </p>
            <p>{p.plan.method}</p>
            {!p.legal ? (
              <>
                <p>Pendiente de acuerdo jurídico</p>
                {legal && p.operations !== profile.user.id && (
                  <Button
                    disabled={action.isPending}
                    onClick={() => action.mutate({ action: "agree" })}
                  >
                    Confirmar alcance jurídico
                  </Button>
                )}
              </>
            ) : (
              <p>Alcance acordado el {date(p.agreedAt!)}</p>
            )}
            {p.legal && !p.snapshot && owner && (
              <Button
                disabled={action.isPending}
                onClick={() => action.mutate({ action: "capture" })}
              >
                Capturar datos al cierre
              </Button>
            )}
            {p.capturedAt && <p>Datos fijados el {date(p.capturedAt)}</p>}
          </article>
          {p.snapshot && (
            <details className="min-w-0 rounded-xl border p-4 text-sm wrap-anywhere">
              <summary className="cursor-pointer font-medium">
                Datos de cálculo y evidencias
              </summary>
              {Object.entries(p.snapshot).map(([key, rows]) => (
                <div key={key} className="mt-3">
                  <strong>
                    {
                      {
                        documents: "Requisitos",
                        events: "Hechos",
                        lines: "Conteos",
                        exits: "Cruces",
                      }[key]
                    }{" "}
                    ({rows.length})
                  </strong>
                  {rows.map((r, i) => (
                    <p key={i} className="border-t py-2">
                      {"reference" in r ? r.reference : r.operation}{" "}
                      {"code" in r ? r.code : ""} · {r.detail}{" "}
                      {"alerts" in r
                        ? " · Alertas " + (r.alerts.join(", ") || "ninguna")
                        : ""}
                    </p>
                  ))}
                </div>
              ))}
            </details>
          )}
          {p.snapshot && !p.report && owner && (
            <form
              className={box}
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action.mutate({
                  action: "issue",
                  truth: p.snapshot!.lines.map((l) => ({
                    id: l.id,
                    real: f.getAll(l.id),
                  })),
                  reason: f.get("reason"),
                });
              }}
            >
              <h2 className="font-semibold">Contraste con el conteo físico</h2>
              <p>
                Marca las discrepancias reales de cada línea según la evidencia.
                Si no hubo diferencias, confirma la revisión sin marcar tipos.
                La emisión fija el informe.
              </p>
              {p.snapshot.lines.map((l) => (
                <fieldset key={l.id} className="grid gap-2 border-t py-2">
                  <legend>{l.reference}</legend>
                  <p>{l.detail}</p>
                  <div className="flex flex-wrap gap-3">
                    {kinds.map((k) => (
                      <label key={k}>
                        <input type="checkbox" name={l.id} value={k} />{" "}
                        {k === "dano" ? "daño" : k}
                      </label>
                    ))}
                  </div>
                  <label>
                    <input type="checkbox" required /> Línea revisada
                  </label>
                </fieldset>
              ))}
              <Field
                label="Fundamento de la revisión"
                name="reason"
                required
                minLength={3}
                maxLength={2000}
              />
              <Button disabled={action.isPending}>
                Emitir informe definitivo
              </Button>
            </form>
          )}
          {p.report && (
            <>
              <div className={box}>
                <h2 className="text-lg font-semibold">Resultados del piloto</h2>
                <p>{p.report.reason}</p>
                <p className="break-all font-mono text-xs">
                  SHA-256 {p.digest}
                </p>
                <a className="underline" href={`/v1/pilots/${id}/report`}>
                  Descargar informe verificable (JSON)
                </a>
                <div className="flex flex-wrap gap-4">
                  <span>Informe con decisiones registradas</span>
                  {["pdf", "csv", "xlsx"].map((f) => (
                    <a
                      className="underline"
                      key={f}
                      href={`/v1/pilots/${id}/report?format=${f}`}
                    >
                      {f.toUpperCase()}
                    </a>
                  ))}
                </div>
              </div>
              <div className="grid min-w-0 gap-3 lg:grid-cols-2">
                {p.report.metrics.map((m) => (
                  <article key={m.name} className={box}>
                    <h3 className="font-semibold">{m.name}</h3>
                    <p className="text-2xl font-semibold tabular-nums">
                      {m.value === null
                        ? "Sin muestra"
                        : m.value.toLocaleString("es-VE") +
                          (m.goal === "0" ? "" : " %")}
                    </p>
                    <p>{m.criterion}</p>
                    <p>
                      {m.numerator} de {m.denominator} ·{" "}
                      {m.goal === "Se mide" ? m.goal : "Meta " + m.goal}
                      {m.met === null
                        ? ""
                        : m.met
                          ? " · Cumple"
                          : " · No cumple"}
                    </p>
                    {!!m.exceptions.length && (
                      <details>
                        <summary className="cursor-pointer">
                          Excepciones ({m.exceptions.length})
                        </summary>
                        {m.exceptions.map((x, i) => (
                          <p className="border-t py-2" key={i}>
                            {x}
                          </p>
                        ))}
                      </details>
                    )}
                  </article>
                ))}
              </div>
              <article className={box}>
                <h2 className="font-semibold">
                  Decisiones sobre las excepciones ({p.decisions.length}/2)
                </h2>
                {p.decisions.map((d) => (
                  <p key={d.author}>
                    {d.responsibility === "juridico"
                      ? "Jurídico"
                      : "Operaciones"}{" "}
                    · {d.accepted ? "Acepta" : "Rechaza"} · {date(d.at)} ·{" "}
                    {d.author}
                    <br />
                    {d.reason}
                  </p>
                ))}
                {(owner || counsel) &&
                  !p.decisions.some((d) => d.author === profile.user.id) && (
                    <form
                      className="grid gap-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        action.mutate({
                          action: "decide",
                          digest: p.digest,
                          reason: f.get("reason"),
                          accepted: f.get("choice") === "yes",
                        });
                      }}
                    >
                      <label>
                        Decisión de {owner ? "Operaciones" : "Jurídico"}
                        <select
                          className={inputStyle}
                          name="choice"
                          required
                          defaultValue=""
                        >
                          <option disabled value="">
                            Selecciona una decisión
                          </option>
                          <option value="yes">Aceptar</option>
                          <option value="no">Rechazar</option>
                        </select>
                      </label>
                      <Field
                        name="reason"
                        label="Justificación y tratamiento de excepciones"
                        required
                        minLength={3}
                        maxLength={2000}
                      />
                      <Button disabled={action.isPending}>
                        Registrar decisión sobre este hash
                      </Button>
                    </form>
                  )}
              </article>
            </>
          )}
        </div>
      )}
    </section>
  );
}
