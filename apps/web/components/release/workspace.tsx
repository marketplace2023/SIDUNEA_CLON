"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { workspace, saved } from "@repo/contracts/agd/release";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { FileForm } from "@/components/messages/file-form";
import { api } from "@/lib/api/client";
const panel = "grid min-w-0 gap-4 rounded-xl border bg-card p-4";
const labels: Record<string, string> = {
  cumple: "✓ Cumple",
  desconocido: "? Pendiente",
  no_aplica: "— No aplica",
  no_cumple: "× No cumple",
};
function Choice({
  label,
  name,
  items,
}: {
  label: string;
  name: string;
  items: { id: string; title: string }[];
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select className={inputStyle} name={name} required defaultValue="">
        <option value="">Seleccionar</option>
        {items.map((x) => (
          <option value={x.id} key={x.id}>
            {x.title}
          </option>
        ))}
      </select>
    </label>
  );
}
function Vehicle({ packages }: { packages: number }) {
  return (
    <>
      <Field label="Placa" name="plate" required />
      <Field label="Identificación del conductor" name="driverId" required />
      <Field
        label="Bultos"
        name="packages"
        type="number"
        min="1"
        defaultValue={packages}
        readOnly
        required
      />
    </>
  );
}
export function ReleaseWorkspace() {
  const { profile, scope } = usePurchasingScope();
  const can = (name: string) => profile.permissions.includes("agd." + name);
  const enabled = can("release.read");
  const client = useQueryClient();
  const key = [...scope, "release"];
  const [selection, setSelection] = useState("");
  const query = useQuery({
    enabled,
    queryKey: key,
    staleTime: 0,
    refetchInterval: can("dispatch.execute") ? 10_000 : false,
    queryFn: ({ signal }) =>
      api("/v1/agd/release-orders", {
        schema: workspace,
        signal,
      }),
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
    onSuccess: (r, c) => {
      c.form.reset();
      if (c.path === "release-orders") setSelection(r.id);
    },
    onSettled: () => client.invalidateQueries({ queryKey: scope }),
  });
  if (!enabled) return null;
  const data = query.data;
  if (!data)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando salidas…</p>
    );
  function form(path: string, label: string, children?: ReactNode) {
    return (
      <form
        className="grid content-start gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const payload: Record<string, unknown> = Object.fromEntries(
            new FormData(form),
          );
          if (payload.packages) payload.packages = Number(payload.packages);
          for (const name of ["seal", "container"])
            if (payload[name] === "") delete payload[name];
          if (path === "release-orders") {
            payload.contractId = data?.lots.find(
              (l) => l.id === payload.custodyId,
            )?.contractId;
            payload.lines = [
              { custodyId: payload.custodyId, quantity: payload.quantity },
            ];
            delete payload.custodyId;
            delete payload.quantity;
          }
          action.mutate({ path, body: payload, form });
        }}
      >
        {children && (
          <div className="grid items-end gap-3 sm:grid-cols-2">{children}</div>
        )}
        <Button disabled={action.isPending} className="justify-self-start">
          {label}
        </Button>
      </form>
    );
  }
  const order = data.orders.find((x) => x.id === selection) ?? data.orders[0];
  const path = "release-orders/" + order?.id + "/";
  const open =
    order && !["anulada", "entregada", "revertida"].includes(order.status);
  const request = can("release.request");
  const owner = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  const receiver = (
    <>
      <Field name="receiverLogin" label="Usuario del receptor" required />
      <Field name="receiverId" label="Identificación del receptor" required />
      <Choice
        label="Autorización de retiro"
        name="versionId"
        items={data.documents.filter((d) =>
          ["AGD-AGD-DOC-INF-002", "AGD-AGD-DOC-INF-015"].includes(d.type),
        )}
      />
    </>
  );
  return (
    <section className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Salidas de mercancía</h2>
        <Button variant="outline" onClick={() => query.refetch()}>
          Actualizar salidas
        </Button>
      </div>
      {request && (
        <details className={panel}>
          <summary className="mb-3 cursor-pointer font-medium">
            Nueva solicitud de salida
          </summary>
          <p className="mb-3 text-sm text-muted-foreground">
            Indica un usuario del depositante y selecciona un poder u orden de
            retiro aprobada en Documentos.
          </p>
          {form(
            "release-orders",
            "Solicitar salida",
            <>
              <Choice
                label="Custodia y saldo"
                name="custodyId"
                items={data.lots}
              />
              <Field
                label="Cantidad a entregar"
                name="quantity"
                type="number"
                min="0.0001"
                step="0.0001"
                required
              />
              {receiver}
            </>,
          )}
          {!owner && (
            <div className="mt-5 border-t pt-4">
              <FileForm
                path="/v1/agd/release-files"
                label="Cargar 940"
                accept=".edi,.x12,.txt"
                hint="O solicita la salida con un archivo X12 940. Lleva el contrato en N9*CT y cada custodia en W01."
                done={(id) => {
                  setSelection(id);
                  void client.invalidateQueries({ queryKey: scope });
                }}
              >
                {receiver}
              </FileForm>
            </div>
          )}
        </details>
      )}
      {owner && profile.permissions.includes("customs.case.edit") && (
        <details className={panel}>
          <summary className="mb-3 cursor-pointer font-medium">
            Custodia no sujeta a control aduanero
          </summary>
          {form(
            "non-subject/declare",
            "Proponer declaración",
            <>
              <Choice
                label="Custodia sin expediente"
                name="custodyId"
                items={data.lots}
              />
              <Field
                name="reason"
                label="Fundamento de la declaración"
                required
                minLength={5}
              />
              <Choice
                name="versionId"
                label="Documento de respaldo"
                items={data.documents}
              />
            </>,
          )}
        </details>
      )}
      {data.exclusions.map((d) => (
        <div className={panel} key={d.id}>
          <p>{d.title}</p>
          {d.documentId && (
            <Link
              className="underline"
              href={`/app/documentos/${d.documentId}`}
            >
              Ver respaldo
            </Link>
          )}
          {form(
            "non-subject/review",
            "Aprobar declaración de no sujeción",
            <input type="hidden" name="declarationId" value={d.id} />,
          )}
        </div>
      ))}
      {action.error ? (
        <FormError error={statusText(action.error)} />
      ) : (
        action.data && <p role="status">Resultado · {action.data.status}</p>
      )}
      {!order ? (
        <p className={panel}>No hay solicitudes de salida.</p>
      ) : (
        <>
          <label className="grid gap-1 text-sm">
            Orden de salida
            <select
              className={inputStyle}
              value={order.id}
              onChange={(e) => {
                action.reset();
                setSelection(e.target.value);
              }}
            >
              {data.orders.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.code} · {x.gate ?? x.status}
                </option>
              ))}
            </select>
          </label>
          <article className={panel} key={order.id + order.status}>
            <div>
              <h3 className="font-semibold">
                {order.code} · {order.status}
              </h3>
              <p>{order.lines}</p>
              <p>Receptor · {order.receiver}</p>
              {order.documentId && (
                <Link
                  className="text-sm underline"
                  href={`/app/documentos/${order.documentId}`}
                >
                  Consultar autorización de retiro
                </Link>
              )}
              {order.delivered && (
                <p>
                  Entrega · {new Date(order.delivered).toLocaleString("es-VE")}
                  {order.seal && " · Precinto " + order.seal}
                </p>
              )}
              {order.observations && (
                <p>Control de puerta · {order.observations}</p>
              )}
              {order.until && (
                <p>
                  Autorización hasta{" "}
                  {new Date(order.until).toLocaleString("es-VE")}
                </p>
              )}
              {order.act && (
                <p>
                  {order.act} · Pase {order.gate}
                </p>
              )}
              {order.plate && (
                <p>
                  {order.driver} · {order.plate} · {order.packages} bultos ·{" "}
                  {order.weight} kg
                </p>
              )}
            </div>
            <>
              <h4 className="font-medium">
                Condiciones de salida · Ronda {order.checks[0]?.round}
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {order.checks.map((c) => (
                  <div
                    key={c.condition}
                    className={
                      "grid gap-1 rounded-lg border p-3 text-sm " +
                      (c.result === "no_cumple" ? "border-destructive" : "")
                    }
                  >
                    <strong>
                      {c.condition} · {labels[c.result]}
                    </strong>
                    <span>{c.message}</span>
                    <span className="text-muted-foreground">{c.role}</span>
                  </div>
                ))}
              </div>
              {open && form(path + "evaluate", "Reevaluar condiciones")}
              {open &&
                can("release.waive") &&
                order.waivers.map((w) => (
                  <div key={w.id}>
                    {w.title}{" "}
                    <Link
                      className="underline"
                      href={`/app/documentos/${w.documentId}`}
                    >
                      Ver respaldo
                    </Link>
                    {form(
                      "release-waivers/" + w.id + "/approve",
                      "Aprobar justificación",
                    )}
                  </div>
                ))}
              {open &&
                owner &&
                request &&
                order.checks.some(
                  (c) =>
                    "PV".includes(c.condition) && c.result === "desconocido",
                ) &&
                form(
                  path + "waivers",
                  "Solicitar justificación",
                  <>
                    <Choice
                      name="condition"
                      label="Condición pendiente"
                      items={order.checks
                        .filter(
                          (c) =>
                            "PV".includes(c.condition) &&
                            c.result === "desconocido",
                        )
                        .map((c) => ({ id: c.condition, title: c.message }))}
                    />
                    <Choice
                      name="versionId"
                      label="Soporte"
                      items={data.documents}
                    />
                    <Field
                      label="Justificación"
                      name="reason"
                      minLength={5}
                      required
                    />
                  </>,
                )}
              {order.status === "elegible" &&
                can("release.authorize") &&
                form(path + "authorize", "Autorizar y reservar")}
              {order.status === "autorizada" &&
                can("dispatch.execute") &&
                order.picking && (
                  <p role="status">
                    Picking de almacén · {order.picking.confirmed} de{" "}
                    {order.picking.total} unidades verificadas
                  </p>
                )}
              {order.status === "autorizada" &&
                can("dispatch.execute") &&
                order.picking &&
                order.picking.total > 0 &&
                order.picking.total === order.picking.confirmed &&
                form(
                  path + "prepare",
                  "Confirmar preparación",
                  <>
                    <Vehicle packages={order.picking.total} />
                    <Field
                      label="Nombre del conductor"
                      name="driver"
                      required
                    />
                    <Field
                      label="Peso total (kg)"
                      name="weight"
                      type="number"
                      min="0.001"
                      step="0.001"
                      required
                    />
                  </>,
                )}
              {order.status === "preparada" &&
                can("dispatch.execute") &&
                form(
                  path + "deliver",
                  "Entregar y emitir pase",
                  <>
                    <Field
                      name="receiverId"
                      label="Identificación del receptor presente"
                      required
                    />
                    <Field name="seal" label="Precinto (opcional)" />
                    <Field name="container" label="Contenedor (opcional)" />
                  </>,
                )}
              {open && request && (
                <details>
                  <summary className="cursor-pointer">Anular solicitud</summary>
                  {form(
                    path + "cancel",
                    "Confirmar anulación",
                    <Field
                      label="Motivo de anulación"
                      name="reason"
                      required
                      minLength={5}
                    />,
                  )}
                </details>
              )}
              {order.status === "entregada" &&
                order.gate !== "salido" &&
                can("release.authorize") &&
                form(
                  path + "revert",
                  "Revertir y devolver a cuarentena",
                  <Field
                    name="reason"
                    label="Motivo de reversión"
                    minLength={5}
                    required
                  />,
                )}
            </>
          </article>
        </>
      )}
    </section>
  );
}
