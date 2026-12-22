"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  inputs,
  paths,
  agenda,
  saved,
  equipmentKinds,
  type Row,
} from "@repo/contracts/tos/plan";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  inputStyle,
  statusText,
  FormError,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { Answer } from "@/components/messages/mailbox";
import { api } from "@/lib/api/client";
type Action = keyof typeof inputs;
const field = (label: string, name: string, type = "text") => (
  <Field label={label} name={name} type={type} required />
);
function pick(label: string, name: string, items: Row[]) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <select required className={inputStyle} name={name} defaultValue="">
        <option disabled value="">
          {items.length ? "Selecciona…" : "Sin opciones disponibles"}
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
const kind = pick(
  "Tipo de equipo",
  "kind",
  equipmentKinds.map((id) => ({ id, title: id.replaceAll("_", " ") })),
);
const dates = (
  <>
    {field("Inicio", "from", "datetime-local")}
    {field("Fin", "until", "datetime-local")}
  </>
);
const dimensions = (
  <>
    {field("Eslora (m)", "length")}
    {field("Calado (m)", "draft")}
  </>
);
function time(value?: string | null) {
  return value
    ? new Date(value).toLocaleString("es-VE", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "";
}
function rows(items: Row[], actions?: (x: Row) => ReactNode) {
  return items.length ? (
    items.map((x) => (
      <article key={x.id} className="grid gap-2 border-t py-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2">
          <strong>{x.title}</strong>
          {x.status && (
            <span className="rounded-md bg-muted px-2">{x.status}</span>
          )}
        </div>
        {x.detail && <span>{x.detail}</span>}
        {x.finish && (
          <span className="text-muted-foreground">
            {x.start ? time(x.start) + " — " : "Vence "}
            {time(x.finish)}
          </span>
        )}
        {actions?.(x)}
      </article>
    ))
  ) : (
    <p className="text-sm text-muted-foreground">Sin registros</p>
  );
}
function panel(title: string, body: ReactNode) {
  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {body}
    </section>
  );
}
export default function Page() {
  const { scope, profile } = usePurchasingScope();
  const planner =
    profile.permissions.includes("tos.call.manage") &&
    !!profile.active?.recintoId;
  const admin = profile.permissions.includes("tos.berth.approve");
  const [error, setError] = useState("");
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...scope, "tos", planner],
    enabled: planner || admin,
    queryFn: ({ signal }) =>
      api(planner ? "/v1/tos/plan" : "/v1/tos/approvals", {
        schema: agenda,
        signal,
      }),
  });
  const save = useMutation({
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
  function form(action: Action, label: string, fields: ReactNode, id = "") {
    return (
      <form
        aria-label={label}
        className="grid items-end gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const values = Object.fromEntries(new FormData(form));
          for (const key of ["from", "until"])
            if (values[key])
              values[key] = new Date(String(values[key])).toISOString();
          const parsed = inputs[action].safeParse(values);
          save.reset();
          if (!parsed.success) {
            setError(
              "Revisa los datos, los decimales y el orden de las fechas.",
            );
            return;
          }
          setError("");
          save.mutate({ action, id, body: parsed.data, form });
        }}
      >
        {fields}
        <Button type="submit" className="w-fit" disabled={save.isPending}>
          {label}
        </Button>
      </form>
    );
  }
  const d = query.data;
  if (!planner && !admin)
    return (
      <p>Selecciona un perfil de planificación o aprobación de terminal.</p>
    );
  if (!d)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando agenda…</p>
    );
  const operators = pick("Operador", "operatorId", d.operators);
  const training = d.documents.filter(
    (x) => x.detail === "AGD-LMS-DOC-INF-014",
  );
  const ready = d.sites.some((s) => s.parent);
  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <header className="flex flex-wrap justify-between gap-3">
        <div>
          <ModuleTitle>Plan de terminal</ModuleTitle>
          <p className="text-sm text-muted-foreground">
            Horarios en la zona del dispositivo · Eslora y calado en metros
          </p>
        </div>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Actualizar agenda
        </Button>
      </header>
      <div className="sticky top-2 z-10 bg-background">
        <FormError
          error={
            error ||
            (save.error
              ? statusText(save.error)
              : query.error
                ? statusText(query.error)
                : "")
          }
        />
        {save.isSuccess && (
          <p role="status" className="rounded-lg bg-muted p-3">
            Registro guardado · {save.data.status}
          </p>
        )}
      </div>
      {!d.sites.length ? (
        <p>
          Se requiere un recinto terminal activo con habilitación vigente y
          documento aprobado.
        </p>
      ) : (
        rows(d.sites)
      )}
      {planner &&
        d.sites.length > 0 &&
        !ready &&
        panel(
          "Configurar terminal",
          form(
            "site",
            "Guardar capacidad",
            field("Capacidad (TEU)", "capacity", "number"),
          ),
        )}
      {ready && (
        <>
          {d.plans.some((p) => p.status === "reemplazado") && (
            <p className="rounded-lg border p-3 text-sm">
              Hay planes reemplazados. Revisa los horarios y vuelve a asignar
              los trabajos cancelados.
            </p>
          )}
          {panel(
            "Agenda de muelles",
            <div className="grid gap-4 md:grid-cols-2">
              {d.berths.map((b) => (
                <div key={b.id} className="rounded-lg border p-4">
                  <h3 className="font-semibold">{b.title}</h3>
                  <p className="mb-2 text-sm">{b.detail}</p>
                  {rows(
                    d.plans.filter((p) => p.parent === b.id),
                    (p) =>
                      admin &&
                      p.status === "propuesto" &&
                      form("approve", "Aprobar atraque", null, p.id),
                  )}
                </div>
              ))}
              {!d.berths.length && <p>Sin muelles configurados</p>}
            </div>,
          )}
          {planner &&
            panel(
              "Avisos de escala por contestar",
              <>
                <p className="text-sm text-muted-foreground">
                  La naviera anuncia cada buque. Aceptar un aviso crea la
                  escala. Si cambia el horario de una que ya existe, invalida
                  sus planes y cancela los trabajos pendientes.
                </p>
                {rows(d.announcements, (item) => (
                  <>
                    {form("announcement", "Aceptar aviso", null, item.id)}
                    <Answer
                      item={{ id: item.id, type: "CALINF" }}
                      done={() => query.refetch()}
                    />
                  </>
                ))}
              </>,
            )}
          {panel(
            "Escalas",
            rows(
              d.calls,
              (c) =>
                planner && (
                  <details>
                    <summary className="cursor-pointer font-medium">
                      Planificar atraque
                    </summary>
                    <div className="grid gap-4 py-3">
                      {form(
                        "plan",
                        "Proponer atraque",
                        <>
                          {pick("Muelle", "berthId", d.berths)}
                          {dates}
                        </>,
                        c.id,
                      )}
                    </div>
                  </details>
                ),
            ),
          )}
          {admin &&
            panel(
              "Competencias verificadas",
              form(
                "qualify",
                "Vincular constancia",
                <>
                  {operators}
                  {kind}
                  {pick(
                    "Constancia de formación",
                    "versionId",
                    training.filter((x) => !x.parent),
                  )}
                </>,
              ),
            )}
          {planner && (
            <>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {panel(
                  "Nuevo muelle",
                  form(
                    "berth",
                    "Registrar muelle",
                    <>
                      {field("Código de muelle", "code")}
                      {dimensions}
                    </>,
                  ),
                )}
                {panel(
                  "Nuevo equipo",
                  form(
                    "equipment",
                    "Registrar equipo",
                    <>
                      {field("Código de equipo", "code")}
                      {kind}
                    </>,
                  ),
                )}
              </div>
              {panel(
                "Equipos e inspecciones",
                rows(d.equipment, (e) => (
                  <details>
                    <summary className="cursor-pointer">
                      Nueva inspección
                    </summary>
                    {form(
                      "inspect",
                      "Registrar inspección",
                      <>
                        {pick("Resultado", "result", [
                          { id: "apto", title: "Apto" },
                          { id: "no_apto", title: "No apto" },
                        ])}
                        {pick(
                          "Inspección aprobada",
                          "versionId",
                          d.documents.filter(
                            (x) => x.detail === "AGD-TOS-DOC-INF-010",
                          ),
                        )}
                        {field("Válida hasta", "until", "datetime-local")}
                        <Field name="findings" label="Hallazgos" />
                      </>,
                      e.id,
                    )}
                  </details>
                )),
              )}
              {panel(
                "Trabajos",
                <>
                  {rows(d.jobs)}
                  {form(
                    "job",
                    "Programar trabajo",
                    <>
                      {pick(
                        "Escala",
                        "callId",
                        d.calls.filter((c) => c.status === "planificada"),
                      )}
                      {pick(
                        "Equipo",
                        "equipmentId",
                        d.equipment.filter((e) => e.detail === "apto"),
                      )}
                      {operators}
                      {pick(
                        "Constancia vinculada",
                        "credentialId",
                        training.filter((x) => x.parent),
                      )}
                      {field("Actividad", "kind")}
                      {dates}
                    </>,
                  )}
                </>,
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
