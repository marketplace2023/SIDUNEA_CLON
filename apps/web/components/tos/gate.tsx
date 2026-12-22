"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { inputs, paths, gate, type Row } from "@repo/contracts/tos/gate";
import { saved } from "@repo/contracts/tos/plan";
import { messageDetail } from "@repo/contracts/ops/messages";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  inputStyle,
  statusText,
  FormError,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { saveFile } from "@/lib/files";

type Action = keyof typeof inputs;
const field = (
  name: string,
  label: string,
  type = "text",
  defaultValue?: string,
) => <Field required {...{ name, label, type, defaultValue }} />;
const hidden = (name: string, value: string) => (
  <input type="hidden" name={name} value={value} />
);
const truck = (
  <>
    {field("plate", "Placa")}
    {field("driverId", "Identificación del conductor")}
  </>
);
const date = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString("es-VE", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "";
function pick(name: string, label: string, items: Row[]) {
  return (
    <label className="grid min-w-0 gap-1 text-sm">
      {label}
      <select name={name} className={inputStyle} required defaultValue="">
        <option value="" disabled>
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
function panel(title: string, body: ReactNode) {
  return (
    <section className="grid min-w-0 gap-4 rounded-xl border bg-card p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {body}
    </section>
  );
}
function list(rows: Row[], actions?: (x: Row) => ReactNode) {
  return rows.length ? (
    rows.map((x) => (
      <article key={x.id} className="grid min-w-0 gap-2 border-t pt-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{x.title}</strong>
          {x.status && (
            <span
              className={
                "rounded-md px-2 py-1 " +
                (x.status === "rechazo" || x.status === "activa"
                  ? "bg-destructive/10 text-destructive"
                  : "bg-muted")
              }
            >
              {x.status.replaceAll("_", " ")}
            </span>
          )}
        </div>
        {x.detail && <p>{x.detail}</p>}
        {x.start && (
          <p className="text-muted-foreground">
            {date(x.start)} {x.finish && "— " + date(x.finish)}
          </p>
        )}
        {actions?.(x)}
      </article>
    ))
  ) : (
    <p className="text-sm text-muted-foreground">Sin registros</p>
  );
}
function CodecoDownload({ id, reference }: { id: string; reference: string }) {
  const download = useMutation({
    mutationFn: () => api(`/v1/messages/${id}`, { schema: messageDetail }),
    onSuccess: (item) => saveFile(`CODECO-${reference}.edi`, item.body),
  });
  return (
    <div className="grid gap-2">
      <p className="break-all">
        CODECO enviado · <span className="font-mono text-xs">{reference}</span>
      </p>
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={download.isPending}
        onClick={() => download.mutate()}
      >
        Descargar CODECO
      </Button>
      <FormError error={download.error ? statusText(download.error) : ""} />
    </div>
  );
}
export function Gate({ transport = false }: { transport?: boolean }) {
  const { scope, profile } = usePurchasingScope();
  const can = (p: string) => profile.permissions.includes("tos." + p);
  const planner = can("call.manage") && !transport;
  const modes = [
    ...(can("gate.operate") && !transport ? ["desk" as const] : []),
    ...(can("gate.book") ? ["agenda" as const] : []),
    ...(can("hold.place") && !transport ? ["controls" as const] : []),
  ];
  const [chosen, setMode] = useState<(typeof modes)[number]>();
  const mode = chosen && modes.includes(chosen) ? chosen : modes[0];
  const client = useQueryClient();
  const [error, setError] = useState("");
  const query = useQuery({
    queryKey: [...scope, "gate", mode],
    enabled: !!mode,
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(`/v1/${paths[mode!]}`, { schema: gate, signal }),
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
  function form(action: Action, label: string, children?: ReactNode, id = "") {
    return (
      <form
        aria-label={label}
        className="grid min-w-0 items-end gap-3 rounded-lg bg-muted/40 p-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            body = Object.fromEntries(new FormData(form));
          for (const key of ["from", "until"])
            if (body[key])
              body[key] = new Date(String(body[key])).toISOString();
          const target = action === "hold" ? String(body.visitId) : id;
          if (action === "hold") delete body.visitId;
          const parsed = inputs[action].safeParse(body);
          mutation.reset();
          if (!parsed.success) {
            setError(
              action === "weigh"
                ? "Revisa los pesos en kg. El bruto debe ser igual o superior a la tara."
                : "Revisa los datos, las fechas y los motivos. Describe los daños si los hay.",
            );
            return;
          }
          setError("");
          mutation.mutate({ action, id: target, body: parsed.data, form });
        }}
      >
        {children}
        <Button className="w-fit" type="submit" disabled={mutation.isPending}>
          {label}
        </Button>
      </form>
    );
  }
  if (!mode) return <p>Selecciona un perfil autorizado para esta operación.</p>;
  const d = query.data;
  if (!d)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando turnos…</p>
    );
  const active = d.bookings.filter((x) => x.status === "confirmada");
  const carrier = pick("carrierId", "Transportista", d.carriers);
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <ModuleTitle>
          {transport ? "Mis viajes" : "Puerta de terminal"}
        </ModuleTitle>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Actualizar turnos
        </Button>
      </header>
      {modes.length > 1 && (
        <nav className="flex flex-wrap gap-2">
          {modes.map((m) => (
            <Button
              key={m}
              variant={m === mode ? "default" : "outline"}
              onClick={() => {
                setMode(m);
                setError("");
                mutation.reset();
              }}
            >
              {{ desk: "Puerta", agenda: "Citas", controls: "Retenciones" }[m]}
            </Button>
          ))}
        </nav>
      )}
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
            Registro guardado · {mutation.data.status.replaceAll("_", " ")}
          </p>
        )}
      </div>

      {mode === "agenda" && (
        <>
          {panel(
            "Franjas de atención",
            <>
              <p className="text-sm text-muted-foreground">
                Horarios del dispositivo. La cita reserva el turno. La salida
                requiere verificación en puerta.
              </p>
              {planner &&
                form(
                  "window",
                  "Publicar franja",
                  <>
                    {field("from", "Inicio", "datetime-local")}
                    {field("until", "Fin", "datetime-local")}
                    {field("capacity", "Cupos", "number")}
                  </>,
                )}
              {list(d.windows)}
            </>,
          )}
          {planner &&
            panel(
              "Asignar transporte",
              <>
                <details>
                  <summary className="cursor-pointer">
                    Retiro desde patio
                  </summary>
                  {form(
                    "assign",
                    "Asignar retiro",
                    <>
                      {pick("visitId", "Contenedor", d.visits)}
                      {carrier}
                    </>,
                  )}
                </details>
                <details>
                  <summary className="cursor-pointer">
                    Entrega en terminal
                  </summary>
                  {form(
                    "delivery",
                    "Anunciar entrega",
                    <>
                      {carrier}
                      {field("number", "Contenedor ISO 6346")}
                      {field("isoType", "Tipo ISO", "text", "22G1")}
                      {field("cargoClass", "Clase", "text", "GENERAL")}
                      {field("seal", "Precinto")}
                      {field("bl", "BL")}
                    </>,
                  )}
                </details>
              </>,
            )}
          {panel(
            "Viajes por reservar",
            list(d.assignments, (a) =>
              form(
                "book",
                "Reservar cita",
                <>
                  {hidden("assignmentId", a.id)}
                  {pick(
                    "windowId",
                    "Franja disponible",
                    d.windows
                      .filter(
                        (w) => w.parent === a.parent && Number(w.available) > 0,
                      )
                      .map((w) => ({
                        ...w,
                        title:
                          w.title +
                          " · " +
                          date(w.start) +
                          " — " +
                          date(w.finish),
                      })),
                  )}
                  {field("driver", "Nombre del conductor")}
                  {truck}
                </>,
              ),
            ),
          )}
          {panel(
            "Citas y entregas",
            list(d.bookings, (a) => (
              <>
                <p>
                  {a.purpose}{" "}
                  {a.entered && a.status === "confirmada" && "· En terminal"}
                </p>
                {a.status === "confirmada" &&
                  !a.entered &&
                  form("cancel", "Cancelar cita", null, a.id)}
              </>
            )),
          )}
        </>
      )}
      {mode === "controls" && (
        <>
          {panel(
            "Retener contenedor",
            form(
              "hold",
              "Registrar retención",
              <>
                {pick(
                  "visitId",
                  "Visita",
                  d.visits.map((v) => ({
                    ...v,
                    title: v.detail + " · " + v.title,
                  })),
                )}
                {pick(
                  "origin",
                  "Origen",
                  ["aduana", "seguridad", "hse", "comercial"].map((id) => ({
                    id,
                    title: id.toUpperCase(),
                  })),
                )}
                {field("reason", "Motivo de retención")}
              </>,
            ),
          )}
          {panel(
            "Retenciones",
            list(
              d.holds,
              (h) =>
                h.status === "activa" &&
                form(
                  "lift",
                  "Levantar retención",
                  field("reason", "Motivo del levantamiento"),
                  h.id,
                ),
            ),
          )}
        </>
      )}
      {mode === "desk" &&
        panel(
          "Citas confirmadas",
          list(active, (a) => {
            const appointment = hidden("appointmentId", a.id);
            return (
              <>
                <p>
                  {a.purpose} ·{" "}
                  {a.entered ? "Camión en terminal" : "Entrada pendiente"}
                </p>
                {d.holds
                  .filter((h) => h.visit === a.visit && h.status === "activa")
                  .map((h) => (
                    <p className="font-semibold text-destructive" key={h.id}>
                      Retención activa · {h.detail}
                    </p>
                  ))}
                {!a.entered ? (
                  form(
                    "enter",
                    "Registrar entrada",
                    <>
                      {appointment}
                      {truck}
                    </>,
                  )
                ) : (
                  <>
                    {a.weighed ? (
                      <p>Pesaje registrado</p>
                    ) : (
                      form(
                        "weigh",
                        "Registrar pesaje",
                        <>
                          {appointment}
                          {pick("equipmentId", "Báscula habilitada", d.scales)}
                          {field("gross", "Peso bruto (kg)")}
                          {field("tare", "Tara (kg)")}
                        </>,
                      )
                    )}
                    {a.inspected ? (
                      <p>EIR registrado</p>
                    ) : (
                      form(
                        "eir",
                        "Emitir EIR",
                        <>
                          {appointment}
                          {field("seal", "Precinto inspeccionado")}
                          {field(
                            "representative",
                            "Representante del transportista",
                          )}
                          {pick("condition", "Estado del contenedor", [
                            { id: "bueno", title: "Bueno" },
                            { id: "danado", title: "Dañado" },
                          ])}
                          <Field label="Daños observados" name="damages" />
                        </>,
                      )
                    )}
                    {form(
                      "exit",
                      "Verificar salida",
                      <>
                        {appointment}
                        {truck}
                        {field("seal", "Precinto observado")}
                      </>,
                    )}
                  </>
                )}
              </>
            );
          }),
        )}
      {mode !== "controls" && (
        <>
          {panel(
            "Historial de puerta",
            list(d.events, (event) =>
              mode === "desk" && event.messageId && event.codecoReference ? (
                <CodecoDownload
                  id={event.messageId}
                  reference={event.codecoReference}
                />
              ) : null,
            ),
          )}
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {panel("Comprobantes de pesaje", list(d.weights))}
            {panel("Actas de intercambio (EIR)", list(d.records))}
          </div>
        </>
      )}
    </div>
  );
}
