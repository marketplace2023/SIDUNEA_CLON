"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { exitControls, saved } from "@repo/contracts/agd/release";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { ModuleTitle } from "@/components/shell/module-title";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { moment } from "@/components/customs/format";
import { api } from "@/lib/api/client";

type Pass = z.output<typeof exitControls>["passes"][number];
type Send = (path: string, body: object, form: HTMLFormElement) => void;
const states: Record<Pass["status"], string> = {
  emitido: "En control",
  retenido: "Retenido",
  verificado: "Listo para salir",
  salido: "Salió",
};
const tones: Record<Pass["status"], string> = {
  emitido: "bg-amber-100 text-amber-950",
  retenido: "bg-red-100 text-red-900",
  verificado: "bg-teal-100 text-teal-950",
  salido: "bg-muted text-foreground",
};
const kilos = (value: string) => Number(value).toLocaleString("es-VE") + " kg";

function Form({
  path,
  label,
  title,
  send,
  children,
}: {
  path: string;
  label: string;
  title?: string;
  send: Send;
  children: ReactNode;
}) {
  return (
    <form
      aria-label={title ?? label}
      className="grid items-end gap-3 border-t pt-4 sm:grid-cols-2"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        const body: Record<string, unknown> = Object.fromEntries(
          [...new FormData(form)].filter(([, v]) => String(v).trim() !== ""),
        );
        if (body.packages) body.packages = Number(body.packages);
        send(path, body, form);
      }}
    >
      {title && <h4 className="font-semibold sm:col-span-2">{title}</h4>}
      {children}
      <Button className="justify-self-start sm:col-span-2">{label}</Button>
    </form>
  );
}
function Inspection({ path, send }: { path: string; send: Send }) {
  const [finding, setFinding] = useState("sin_novedad");
  return (
    <Form path={path} label="Guardar pesaje y escaneo" send={send}>
      <Field
        name="gross"
        label="Peso del vehículo cargado (kg)"
        type="number"
        min="0.001"
        step="0.001"
        required
      />
      <Field
        name="tare"
        label="Peso del vehículo vacío (kg)"
        type="number"
        min="0.001"
        step="0.001"
        required
      />
      <Field
        name="scan"
        label="Referencia del escaneo"
        minLength={2}
        required
      />
      <label className="grid gap-1.5 text-sm font-medium">
        Resultado de la imagen
        <select
          name="finding"
          className={inputStyle}
          value={finding}
          onChange={(event) => setFinding(event.target.value)}
        >
          <option value="sin_novedad">Sin novedad</option>
          <option value="anomalia">Anomalía</option>
        </select>
      </label>
      {finding === "anomalia" && (
        <div className="sm:col-span-2">
          <Field name="note" label="Qué se observa" minLength={5} required />
        </div>
      )}
    </Form>
  );
}
// El aviso interno sale solo; el correo oficial lo envía la persona desde su cuenta (art. 76).
function mail(item: Pass) {
  const lines = [
    "Se retiene preventivamente el vehículo " + item.plate + ".",
    "Pase de almacén: " + item.code,
    "Pase de salida de aduana: " +
      (item.exitPasses.map((x) => x.number).join(", ") || "No aplica"),
    "Carga: " + item.lines,
    "",
    "Inconsistencias:",
    ...(item.control?.inconsistencies ?? []).map((x) => "- " + x),
  ];
  if (item.control)
    lines.push(
      "",
      "Control de " + item.control.by + ", " + moment(item.control.at),
    );
  return (
    "mailto:?subject=" +
    encodeURIComponent("Retención preventiva · " + item.code) +
    "&body=" +
    encodeURIComponent(lines.join("\r\n"))
  );
}
function progress(item: Pass) {
  const resguardo = {
    emitido: "Falta el cotejo",
    retenido: "Retenido",
    verificado: "Cotejo conforme",
    salido: "Cotejo conforme",
  };
  return [
    {
      name: "CINI",
      done: !!item.inspection,
      text: item.inspection
        ? kilos(item.inspection.net) +
          " netos · " +
          (item.inspection.finding === "anomalia" ? "anomalía" : "sin novedad")
        : item.customs
          ? "Falta pesar y escanear"
          : "Opcional para esta carga",
    },
    {
      name: "Resguardo",
      done: item.status === "verificado" || item.status === "salido",
      text: resguardo[item.status],
    },
    { name: "Puerta", done: item.status === "salido", text: "Sin cruzar" },
  ];
}
function Card({
  item,
  can,
  send,
}: {
  item: Pass;
  can: (permission: string) => boolean;
  send: Send;
}) {
  const root = "gate-passes/" + item.id + "/";
  const open = item.status === "emitido";
  const held = item.status === "retenido";
  const missing = item.customs && !item.inspection;
  return (
    <article
      aria-label={"Pase " + item.code}
      className={
        "grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5 text-sm " +
        (held ? "border-destructive/50" : "")
      }
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold">{item.plate}</h3>
          <p className="break-words text-muted-foreground">
            {item.code} · {item.lines}
          </p>
        </div>
        <span
          className={
            "rounded-full px-2.5 py-1 text-xs font-semibold " +
            tones[item.status]
          }
        >
          {states[item.status]}
        </span>
      </header>
      <ol className="grid gap-2 sm:grid-cols-3">
        {progress(item).map((step) => (
          <li
            key={step.name}
            className={
              "rounded-lg border p-3 " +
              (step.done ? "border-teal-700/30 bg-teal-50 text-teal-950" : "")
            }
          >
            <strong>
              {step.done && <span aria-hidden>✓ </span>}
              {step.name}
            </strong>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          [
            "Conductor",
            [item.driver, item.driverId].filter(Boolean).join(" · "),
          ],
          ["Bultos", item.packages.toLocaleString("es-VE")],
          ["Peso declarado", kilos(item.weight)],
          ["Precinto", item.seal ?? "Ninguno"],
          ["Contenedor", item.container ?? "Ninguno"],
          ["Receptor", item.receiver],
        ].map(([term, text]) => (
          <div key={term} className="min-w-0">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium break-words">{text}</dd>
          </div>
        ))}
      </dl>
      {item.customs ? (
        <ul className="grid gap-1">
          {item.exitPasses.map((x) => (
            <li
              key={x.number}
              className={x.valid ? "" : "font-semibold text-destructive"}
            >
              Pase de salida {x.number} · B/L {x.bill} ·{" "}
              {x.valid ? "vigente" : "sin vigencia"} ·{" "}
              {x.official ? "oficial " + x.official : "oficial sin anotar"}
            </li>
          ))}
        </ul>
      ) : (
        <p>Mercancía no sujeta a control aduanero.</p>
      )}
      {item.inspection && !item.inspection.weightOk && (
        <p className="font-medium text-destructive">
          El peso difiere más del 3 % del declarado.
        </p>
      )}
      {item.inspection?.note && <p>CINI: {item.inspection.note}</p>}
      {open && item.observations && <p>{item.observations}</p>}
      {held && item.control && (
        <div
          role="alert"
          className="grid gap-2 rounded-lg bg-red-50 p-3 text-red-950"
        >
          <strong>Retención preventiva · {item.control.by}</strong>
          <ul className="list-disc pl-5">
            {item.control.inconsistencies.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <a className="justify-self-start underline" href={mail(item)}>
            Preparar correo oficial
          </a>
        </div>
      )}
      {(open || held) && can("agd.cini.record") && (
        <details open={open && missing}>
          <summary className="mb-3 cursor-pointer font-medium">
            {item.inspection ? "Repetir pesaje y escaneo" : "Pesar y escanear"}
          </summary>
          <Inspection path={root + "inspection"} send={send} />
        </details>
      )}
      {open && can("agd.exit.control") && missing && (
        <p>El cotejo se habilita después del pesaje y el escaneo.</p>
      )}
      {open && can("agd.exit.control") && !missing && (
        <Form
          path={root + "control"}
          title="Cotejo del vehículo presente"
          label="Registrar cotejo"
          send={send}
        >
          <p className="text-muted-foreground sm:col-span-2">
            Escribe lo que ves en el vehículo. Si algo no coincide con el pase,
            queda retenido.
          </p>
          <Field name="plate" label="Placa" minLength={2} required />
          <Field
            name="driverId"
            label="Identificación del conductor"
            minLength={2}
            required
          />
          <Field
            name="packages"
            label="Bultos"
            type="number"
            min="1"
            required
          />
          <Field name="seal" label="Precinto (vacío si no lleva)" />
          <Field name="container" label="Contenedor (vacío si no lleva)" />
          <Field
            name="other"
            label="Otra inconsistencia (retiene el vehículo)"
            minLength={5}
          />
        </Form>
      )}
      {held && can("customs.hold.lift") && (
        <Form
          path={root + "resolution"}
          title="Resolver retención"
          label="Resolver y volver a cotejar"
          send={send}
        >
          <div className="sm:col-span-2">
            <Field
              name="reason"
              label="Cómo se aclaró la inconsistencia"
              minLength={5}
              required
            />
          </div>
          <Field name="plate" label="Placa corregida (si cambia)" />
          <Field name="driverId" label="Conductor corregido (si cambia)" />
          <Field name="seal" label="Precinto corregido (si cambia)" />
          <Field name="container" label="Contenedor corregido (si cambia)" />
        </Form>
      )}
      {item.status === "verificado" && can("agd.gate.operate") && (
        <Form path={root + "exit"} label="Confirmar cruce" send={send}>
          <Field
            name="plate"
            label="Placa del vehículo que sale"
            minLength={2}
            required
          />
        </Form>
      )}
    </article>
  );
}
export function ExitControl({ title }: { title: string }) {
  const { profile, scope } = usePurchasingScope();
  const can = (name: string) => profile.permissions.includes(name);
  const enabled = can("agd.exit.read");
  const client = useQueryClient();
  const query = useQuery({
    enabled,
    queryKey: [...scope, "exit-controls"],
    queryFn: ({ signal }) =>
      api("/v1/agd/exit-controls", { schema: exitControls, signal }),
    staleTime: 0,
    refetchInterval: 15_000,
  });
  const action = useMutation({
    mutationFn: ({
      path,
      body,
    }: {
      path: string;
      body: object;
      form: HTMLFormElement;
    }) => api(`/v1/agd/${path}`, { method: "POST", schema: saved, body }),
    onSuccess: (_, command) => command.form.reset(),
    onSettled: () => client.invalidateQueries({ queryKey: scope }),
  });
  if (!enabled) return null;
  const passes = query.data?.passes ?? [];
  const waiting = passes.filter((x) => x.status !== "salido");
  const gone = passes.filter((x) => x.status === "salido");
  const error = action.error ?? query.error;
  return (
    <section className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ModuleTitle>{title}</ModuleTitle>
        <Button variant="outline" onClick={() => query.refetch()}>
          Actualizar
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Cada vehículo pasa por el CINI, por el Resguardo y por la puerta, en ese
        orden.
      </p>
      <FormError error={error ? statusText(error) : ""} />
      {action.data && !action.error && (
        <p role="status" className="text-sm">
          Registro guardado · {action.data.status}
        </p>
      )}
      {query.isPending && <p>Cargando vehículos…</p>}
      {query.data && !waiting.length && (
        <p className="rounded-xl border bg-card p-5">
          No hay vehículos esperando salida.
        </p>
      )}
      <fieldset
        disabled={action.isPending}
        className="grid min-w-0 items-start gap-4 xl:grid-cols-2"
      >
        {waiting.map((item) => (
          <Card
            key={item.id + item.status}
            item={item}
            can={can}
            send={(path, body, form) => action.mutate({ path, body, form })}
          />
        ))}
      </fieldset>
      {!!gone.length && (
        <section className="grid gap-2 rounded-xl border bg-card p-5 text-sm">
          <h2 className="font-semibold">Salieron en las últimas 24 horas</h2>
          <ul className="divide-y">
            {gone.map((item) => (
              <li key={item.id} className="py-2">
                <strong>{item.plate}</strong> · {item.code} · {item.lines}
                {item.exitedAt && " · " + moment(item.exitedAt)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
