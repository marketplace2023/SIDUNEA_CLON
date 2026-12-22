"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { inputs, paths, yard, type Item } from "@repo/contracts/tos/yard";
import { saved } from "@repo/contracts/tos/plan";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  inputStyle,
  statusText,
  FormError,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { Answer } from "@/components/messages/mailbox";
type Action = keyof typeof inputs;
const field = (name: string, label: string, defaultValue?: string) => (
  <Field required {...{ name, label, defaultValue }} />
);
function pick(name: string, label: string, items: Item[]) {
  return (
    <label className="grid min-w-0 gap-1 text-sm">
      {label}
      <select name={name} className={inputStyle} required defaultValue="">
        <option value="" disabled>
          {items.length ? "Selecciona…" : "Sin opciones"}
        </option>
        {items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.title}
          </option>
        ))}
      </select>
    </label>
  );
}
function panel(title: string, body: ReactNode) {
  return (
    <section className="grid min-w-0 gap-4 rounded-xl border bg-card p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {body}
    </section>
  );
}
export default function Page() {
  const { scope, profile } = usePurchasingScope();
  const can = (p: string) => profile.permissions.includes("tos." + p);
  const planner = can("call.manage") && !!profile.active?.recintoId,
    operator = can("yard.operate"),
    admin = can("berth.approve");
  const tabs = [
    ...(!operator || planner || admin ? ["Estiba"] : []),
    ...(planner || operator ? ["Patio", "Movimientos"] : []),
  ];
  const [selected, select] = useState("");
  const tab = tabs.includes(selected)
    ? selected
    : operator
      ? "Patio"
      : "Estiba";
  const mode = operator ? "yard" : planner ? "planning" : "review";
  const [blockId, setBlock] = useState("");
  const [error, setError] = useState("");
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...scope, "yard", mode],
    enabled: planner || operator || admin,
    queryFn: ({ signal }) =>
      api(`/v1/${paths[mode]}`, { schema: yard, signal }),
  });
  const mutation = useMutation({
    mutationFn: ({
      action,
      id,
      body,
    }: {
      action: Action;
      id: string;
      body: object;
      form: HTMLFormElement;
    }) =>
      api(`/v1/${paths[action].replace(":id", id)}`, {
        method: "POST",
        schema: saved,
        body,
      }),
    onSuccess: (_, v) => v.form.reset(),
    onSettled: () => client.invalidateQueries({ queryKey: scope }),
  });
  function form(
    action: Action,
    label: string,
    id: string,
    children?: ReactNode,
  ) {
    return (
      <form
        aria-label={label}
        className="grid min-w-0 items-end gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const parsed = inputs[action].safeParse(
            Object.fromEntries(new FormData(form)),
          );
          mutation.reset();
          if (!parsed.success) {
            setError(
              "Revisa los datos. Un bloque admite hasta 2.000 ubicaciones.",
            );
            return;
          }
          setError("");
          mutation.mutate({ action, id, body: parsed.data, form });
        }}
      >
        {children}
        <Button className="w-fit" type="submit" disabled={mutation.isPending}>
          {label}
        </Button>
      </form>
    );
  }
  if (!planner && !operator && !admin)
    return <p>Selecciona un perfil de terminal.</p>;
  const d = query.data;
  if (!d)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando terminal…</p>
    );
  const block = d.blocks.find((x) => x.id === blockId) ?? d.blocks[0];
  const slots = d.slots.filter((s) => s.parent === block?.id);
  const placed = new Map(
    d.slots.filter((s) => s.visit).map((s) => [s.visit, s]),
  );
  const waiting = d.visits.filter(
    (v) => v.status === "en_patio" && !placed.has(v.id),
  );
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTitle>Estiba y patio</ModuleTitle>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Actualizar terminal
        </Button>
      </header>
      {d.capacity === 0 && (
        <p>Configura primero una terminal habilitada en Plan de terminal.</p>
      )}
      <nav className="flex flex-wrap gap-2">
        {tabs.map((x) => (
          <Button
            key={x}
            variant={x === tab ? "default" : "outline"}
            aria-pressed={x === tab}
            onClick={() => {
              select(x);
              setError("");
              mutation.reset();
            }}
          >
            {x}
          </Button>
        ))}
      </nav>
      <div className="sticky top-2 z-10 bg-background">
        <FormError
          error={
            error ||
            (mutation.error
              ? statusText(mutation.error)
              : query.error
                ? statusText(query.error)
                : "")
          }
        />
        {mutation.isSuccess && (
          <p role="status" className="rounded-lg bg-muted p-3">
            Registro guardado · {mutation.data.status}
          </p>
        )}
      </div>
      {tab === "Estiba" && (
        <>
          {!!d.lists.length &&
            panel(
              "Listas de la naviera por contestar",
              <>
                <p className="text-sm text-muted-foreground">
                  Al aceptar una lista se propone una nueva versión de la
                  estiba. El buque no atraca con listas sin contestar.
                </p>
                {d.lists.map((item) => (
                  <article
                    key={item.id}
                    aria-label={item.title}
                    className="grid gap-3 border-t pt-3 text-sm"
                  >
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                    {form("list", "Aceptar lista", item.id)}
                    <Answer
                      item={{ id: item.id, type: "COPRAR" }}
                      done={() => query.refetch()}
                    />
                  </article>
                ))}
              </>,
            )}
          {!d.calls.length && <p>Sin escalas programadas.</p>}
          {d.calls.map((c) => {
            const plans = d.plans.filter((x) => x.parent === c.id);
            return (
              <div key={c.id}>
                {panel(
                  c.title,
                  <>
                    <p className="text-sm capitalize">{c.status}</p>
                    {plans.map((p, i) => (
                      <details key={p.id} open={i === 0}>
                        <summary className="cursor-pointer text-sm font-medium">
                          {p.title} · {p.status}
                          {i === 0 ? " · última versión" : ""}
                        </summary>
                        {p.positions?.map((x) => (
                          <p
                            className="border-b py-2 text-sm"
                            key={x.operation + x.slot}
                          >
                            {x.slot} · {x.operation} · {x.number} · {x.isoType}{" "}
                            · {x.cargoClass} ·{" "}
                            {x.operation === "carga" ? "Reserva" : "BL"} {x.bl}{" "}
                            · Precinto {x.seal}
                          </p>
                        ))}
                        {admin &&
                          i === 0 &&
                          p.status === "propuesta" &&
                          c.status === "planificada" &&
                          form("approve", "Aprobar estiba", p.id)}
                      </details>
                    ))}
                    {!plans.length && (
                      <p className="text-sm text-muted-foreground">
                        La estiba nace de la lista que envía la naviera.
                      </p>
                    )}
                    {planner &&
                      c.status === "planificada" &&
                      plans[0]?.status === "aprobada" &&
                      form("dock", "Registrar atraque", c.id)}
                  </>,
                )}
              </div>
            );
          })}
        </>
      )}

      {tab === "Patio" && (
        <>
          <div className="grid gap-4 rounded-xl bg-slate-900 p-5 text-white sm:grid-cols-3">
            <div className="grid gap-2">
              <span className="text-sm">Ocupación de terminal</span>
              <strong className="text-xl">
                {d.occupied} / {d.capacity} TEU
              </strong>
              <progress
                aria-label="TEU ocupados"
                className="h-2 w-full accent-teal-400"
                max={d.capacity || 1}
                value={d.occupied}
              />
            </div>
            <div className="grid gap-2">
              <span className="text-sm">Posiciones ocupadas</span>
              <strong className="text-xl">
                {placed.size} / {d.slots.length}
              </strong>
            </div>
            <div className="grid gap-2">
              <span className="text-sm">Pendientes de ubicación</span>
              <strong className="text-xl">{waiting.length}</strong>
            </div>
          </div>
          {planner && (
            <details className="rounded-xl border p-4">
              <summary className="cursor-pointer font-semibold">
                Nuevo bloque
              </summary>
              {form(
                "block",
                "Crear bloque",
                "",
                <>
                  {field("code", "Código de bloque")}
                  {field("cargoClass", "Clase admitida", "GENERAL")}
                  {field("bays", "Bahías", "2")}
                  {field("rows", "Filas", "2")}
                  {field("tiers", "Niveles", "2")}
                  {pick(
                    "maxTeu",
                    "TEU por posición",
                    ["1", "2", "2.25"].map((id) => ({ id, title: id })),
                  )}
                </>,
              )}
            </details>
          )}
          {panel(
            "Mapa de posiciones",
            block ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {d.blocks.map((b) => (
                    <Button
                      key={b.id}
                      variant={b.id === block.id ? "default" : "outline"}
                      onClick={() => setBlock(b.id)}
                    >
                      Bloque {b.title}
                    </Button>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  {block.detail} · Bahía, fila y nivel · Los niveles superiores
                  aparecen primero.
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {slots.map((s) => (
                    <article
                      key={s.id}
                      className={
                        "grid gap-1 rounded-lg border p-3 text-sm " +
                        (s.visit
                          ? "border-teal-500 bg-teal-500/10"
                          : "bg-muted/40")
                      }
                    >
                      <span>{s.title}</span>
                      <strong>{s.detail ?? s.status}</strong>
                      <span className="text-xs">Máx. {s.teu} TEU</span>
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <p>Sin bloques registrados.</p>
            ),
          )}
          {panel(
            "Contenedores",
            d.visits.length ? (
              d.visits.map((v) => {
                const aboard = v.status === "a_bordo";
                const location = placed.get(v.id);
                const jobs = d.jobs.filter(
                  (j) => !aboard || j.parent === v.parent,
                );
                return (
                  <article
                    key={v.id}
                    className="grid gap-3 border-t py-3 text-sm"
                  >
                    <strong>
                      {v.title} · {v.teu} TEU ·{" "}
                      {aboard ? "A bordo" : (location?.title ?? "Sin posición")}
                    </strong>
                    <p>{v.detail}</p>
                    {operator &&
                      !aboard &&
                      form(
                        "place",
                        location ? "Mover" : "Ubicar",
                        v.id,
                        pick(
                          "slotId",
                          "Posición libre",
                          d.slots.filter(
                            (s) =>
                              s.status === "libre" &&
                              Number(s.teu) >= Number(v.teu),
                          ),
                        ),
                      )}
                    {can("cargo.operate") &&
                      (aboard || location) &&
                      (jobs.length ? (
                        form(
                          aboard ? "discharge" : "load",
                          aboard ? "Confirmar descarga" : "Confirmar carga",
                          v.id,
                          pick("jobId", "Trabajo de muelle", jobs),
                        )
                      ) : (
                        <p>Sin turnos vigentes asignados.</p>
                      ))}
                  </article>
                );
              })
            ) : (
              <p>Sin visitas abiertas.</p>
            ),
          )}
          {operator &&
            d.jobs.some((j) => j.status === "en_curso") &&
            panel(
              "Trabajos en curso",
              d.jobs
                .filter((j) => j.status === "en_curso")
                .map((j) => (
                  <div key={j.id}>
                    {form(
                      "finish",
                      "Terminar trabajo",
                      j.id,
                      <span>{j.title}</span>,
                    )}
                  </div>
                )),
            )}
        </>
      )}
      {tab === "Movimientos" &&
        panel(
          "Últimas 100 maniobras · Caracas",
          d.moves.length ? (
            d.moves.map((m) => (
              <article key={m.id} className="grid gap-1 border-t pt-3 text-sm">
                <strong>{m.title}</strong>
                {m.detail}
                <span>{m.status}</span>
              </article>
            ))
          ) : (
            <p>Sin maniobras registradas.</p>
          ),
        )}
    </div>
  );
}
