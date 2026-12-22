"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  inputs,
  transfers,
  paths,
  type Item,
} from "@repo/contracts/tos/transfers";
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
type Action = keyof typeof inputs;
function select(name: string, label: string, rows: Item[]) {
  return (
    <label className="grid min-w-0 gap-1 text-sm">
      {label}
      <select required className={inputStyle} name={name} defaultValue="">
        <option value="" disabled>
          {rows.length ? "Selecciona…" : "Sin opciones disponibles"}
        </option>
        {rows.map((x) => (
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
    <section className="grid min-w-0 gap-4 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {body}
    </section>
  );
}
export default function Page() {
  const { profile, scope } = usePurchasingScope();
  const terminal = profile.permissions.includes("tos.gate.operate");
  const receiving =
    profile.permissions.includes("agd.inbound.create") &&
    profile.memberships.some(
      (m) =>
        m.organizationId === profile.active?.organizationId && m.kind === "agd",
    );
  const [draft, setDraft] = useState(false);
  const [error, setError] = useState("");
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...scope, "transfers"],
    enabled: terminal || receiving,
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(terminal ? "/v1/tos/transfer-orders" : "/v1/agd/terminal-intakes", {
        schema: transfers,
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
  function form(action: Action, label: string, children: ReactNode, id = "") {
    return (
      <form
        aria-label={label}
        className="grid items-end gap-3 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = Object.fromEntries(new FormData(form));
          if (fields.expectedAt)
            fields.expectedAt = new Date(
              String(fields.expectedAt),
            ).toISOString();
          const parsed = inputs[action].safeParse(fields);
          save.reset();
          if (!parsed.success) {
            setError(
              "Revisa el número de contenedor, la referencia de ingreso y la cantidad de bultos.",
            );
            return;
          }
          setError("");
          save.mutate({ action, id, body: parsed.data, form });
        }}
      >
        {children}
        <Button className="w-fit" type="submit" disabled={save.isPending}>
          {label}
        </Button>
      </form>
    );
  }
  if (!terminal && !receiving)
    return <p>Selecciona un perfil de puerta o de recepción del AGD.</p>;
  const data = query.data;
  if (!data)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando transferencias…</p>
    );
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-5xl gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <ModuleTitle>Transferencias terminal y AGD</ModuleTitle>
          <p className="text-sm text-muted-foreground">
            La custodia cambia al vincular el acta firmada.
          </p>
        </div>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Actualizar transferencias
        </Button>
      </header>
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
        <p role="status">
          Registro guardado · {save.data.status.replaceAll("_", " ")}
        </p>
      )}
      {receiving &&
        panel(
          "Solicitar transferencia",
          <>
            <div className="flex flex-wrap gap-2">
              {["Ingreso autorizado", "Preparar borrador"].map((x, i) => (
                <Button
                  key={x}
                  variant={draft === !!i ? "default" : "outline"}
                  onClick={() => setDraft(!!i)}
                >
                  {x}
                </Button>
              ))}
            </div>
            {form(
              "intake",
              "Enviar solicitud",
              <>
                {select("terminalId", "Terminal de origen", data.terminals)}
                <Field name="number" label="Contenedor ISO 6346" required />
                {draft ? (
                  <>
                    {select("contractId", "Contrato vigente", data.contracts)}
                    <Field
                      required
                      type="datetime-local"
                      name="expectedAt"
                      label="Llegada prevista"
                    />
                  </>
                ) : (
                  select("orderId", "Orden de ingreso", data.orders)
                )}
              </>,
            )}
            <p className="text-sm text-muted-foreground">
              {draft
                ? "Tras la salida se creará un borrador que Operaciones deberá autorizar."
                : "La llegada queda pendiente hasta que la terminal confirme la salida."}
            </p>
          </>,
        )}
      {panel(
        "Solicitudes pendientes",
        data.intakes.length ? (
          data.intakes.map((x) => (
            <article key={x.id} className="grid gap-2 border-t pt-3">
              <strong>{x.title}</strong>
              {terminal &&
                form(
                  "prepare",
                  "Preparar transferencia",
                  <>
                    <input type="hidden" name="intakeId" value={x.id} />
                    {select(
                      "visitId",
                      "Retiro y BL",
                      data.visits.filter((v) => v.number === x.number),
                    )}
                    <Field
                      required
                      name="packages"
                      type="number"
                      min={1}
                      label="Bultos enviados"
                    />
                  </>,
                )}
            </article>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            Sin solicitudes pendientes.
          </p>
        ),
      )}
      {panel(
        "Seguimiento y conciliación",
        data.transfers.length ? (
          data.transfers.map((x) => (
            <article key={x.id} className="grid gap-3 border-t pt-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <strong>{x.title}</strong>
                <span
                  className={
                    x.status === "con_discrepancia"
                      ? "text-destructive"
                      : "text-muted-foreground"
                  }
                >
                  {x.status?.replaceAll("_", " ")}
                </span>
              </div>
              <p>{[x.detail, x.order, x.act].filter(Boolean).join(" · ")}</p>
              {x.codecoReference && (
                <p className="break-all">
                  CODECO de salida {x.codecoReference}
                </p>
              )}
              {x.coarri && (
                <p className="break-words">
                  COARRI {x.coarri.reference} · Viaje {x.coarri.voyage}
                  {x.coarri.seal && " · Precinto " + x.coarri.seal}
                </p>
              )}
              <div className="grid gap-3 rounded-lg bg-muted p-3 sm:grid-cols-2">
                <span>
                  Enviado {x.expected} {x.uom} · Precinto {x.seal}
                </span>
                <span>
                  {x.received
                    ? "Recibido " +
                      x.received +
                      " " +
                      x.uom +
                      " · Precinto " +
                      x.observed
                    : "Recepción pendiente"}
                </span>
              </div>
              {x.responsible && (
                <p className="text-destructive">
                  Discrepancia abierta · Diferencia {x.difference} {x.uom}{" "}
                  {x.observed !== x.seal && "· Precinto distinto"} · Responsable{" "}
                  {x.responsible.replaceAll("_", " ")}
                </p>
              )}
              <p>
                {x.custody
                  ? "Custodia del AGD · Acta firmada"
                  : "Custodia pendiente de firma"}
              </p>
              {terminal &&
                x.status === "preparada" &&
                (x.departable ? (
                  form("depart", "Confirmar salida a AGD", null, x.id)
                ) : (
                  <Link className="underline" href="/app/tos/gate">
                    Completar salida por puerta
                  </Link>
                ))}
            </article>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">Sin transferencias.</p>
        ),
      )}
    </div>
  );
}
