"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { manifestWorkspace, saved } from "@repo/contracts/customs/manifests";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { ModuleTitle } from "@/components/shell/module-title";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { FileForm } from "@/components/messages/file-form";
import { day } from "./format";
import { Announce, VesselCalls } from "./vessel-calls";
import { XmlButton } from "./xml-button";

type Data = z.output<typeof manifestWorkspace>;
type Manifest = Data["manifests"][number];
type Bill = Data["bills"][number];
type Reshipment = Data["reshipments"][number];
type Option = { id: string; title: string };
type Command = { path: string; body: object; form?: HTMLFormElement };
type Send = (command: Command) => void;
const panel = "grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5";
const grid = "grid items-end gap-3 sm:grid-cols-2";
const quantity = { type: "number", min: "0.0001", step: "0.0001" } as const;
const port = "[A-Za-z]{2}[A-Za-z0-9]{3}";
const modes = [
  { id: "maritimo", title: "Marítima" },
  { id: "aereo", title: "Aérea" },
  { id: "terrestre", title: "Terrestre" },
];
const statuses: Record<string, string> = {
  borrador: "Borrador",
  transmitido: "Transmitido, en memoria",
  registrado: "Arribo confirmado",
  anulado: "Anulado",
};
const reshipmentStatuses: Record<string, string> = {
  solicitado: "Espera a la terminal",
  autorizado: "Autorizado",
  negado: "Negado",
  reembarcado: "Reembarcado",
};
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" });
const amount = (value: string) => Number(value).toLocaleString("es-VE");
const moment = (value: string) =>
  new Date(value).toLocaleString("es-VE", {
    timeZone: "America/Caracas",
    dateStyle: "short",
    timeStyle: "short",
  });
function Select({
  name,
  label,
  items,
  optional = false,
}: {
  name: string;
  label: string;
  items: Option[];
  optional?: boolean;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select
        name={name}
        className={inputStyle}
        required={!optional}
        defaultValue=""
      >
        <option value="">{optional ? "Ninguno" : "Seleccionar"}</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
    </label>
  );
}
// Los campos vacíos no se envían y las fechas con hora viajan en UTC.
function values(form: HTMLFormElement) {
  const result: Record<string, unknown> = {};
  const containers: Record<string, string>[] = [];
  for (const [key, raw] of new FormData(form)) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const [group, index, column] = key.split(".");
    if (group === "container" && column)
      (containers[Number(index)] ??= {})[column] = raw.trim();
    else
      result[key] = ["eta", "arrivedAt"].includes(key)
        ? new Date(raw).toISOString()
        : raw.trim();
  }
  return containers.length ? { ...result, containers } : result;
}
function Form({
  path,
  label,
  send,
  children,
}: {
  path: string;
  label: string;
  send: Send;
  children: ReactNode;
}) {
  return (
    <form
      className={grid + " mt-3"}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        send({ path, body: values(form), form });
      }}
    >
      {children}
      <Button className="justify-self-start">{label}</Button>
    </form>
  );
}
function Header({ data }: { data: Data }) {
  return (
    <>
      <Field name="reference" label="Número del manifiesto" required />
      <Field name="voyage" label="Viaje o vuelo" required />
      <Select name="mode" label="Vía de transporte" items={modes} />
      <Select name="office" label="Aduana de llegada" items={data.offices} />
      <Field name="vehicle" label="Buque, aeronave o vehículo" required />
      <Field
        name="imo"
        label="Número IMO (siete dígitos)"
        pattern="[0-9]{7}"
        inputMode="numeric"
      />
      <Field
        name="flag"
        label="Bandera (dos letras)"
        pattern="[A-Za-z]{2}"
        required
      />
      <Field name="master" label="Capitán o conductor" />
      <Field
        name="loading"
        label="Puerto de carga (UN/LOCODE)"
        pattern={port}
        required
      />
      <Field
        name="discharge"
        label="Puerto de descarga (UN/LOCODE)"
        pattern={port}
        required
      />
      <Field
        name="eta"
        label="Llegada estimada"
        type="datetime-local"
        required
      />
      <Select
        name="terminalId"
        label="Terminal que recibe"
        items={data.terminals}
        optional
      />
      <Field name="packages" label="Bultos declarados" required {...quantity} />
      <Field
        name="weight"
        label="Peso bruto declarado (kg)"
        required
        {...quantity}
      />
    </>
  );
}
function BillFields({ consolidators }: { consolidators?: Option[] }) {
  const [count, setCount] = useState(0);
  return (
    <>
      <Field
        name="number"
        label={consolidators ? "Número MBL" : "Número HBL"}
        required
      />
      <Field name="issuer" label="Emisor" required />
      <Field name="issuedOn" label="Fecha de emisión" type="date" required />
      <Field name="consignee" label="Consignatario" required />
      <Field
        name="taxId"
        label="RIF del consignatario"
        placeholder="J-12345678-9"
        required
      />
      <Field name="goods" label="Mercancía" required />
      <Field name="packages" label="Bultos" required {...quantity} />
      <Field name="uom" label="Unidad de bulto" placeholder="PAL" required />
      <Field name="weight" label="Peso bruto (kg)" required {...quantity} />
      {consolidators && (
        <Select
          name="consolidatorId"
          label="Consolidador que lo desagrupa"
          items={consolidators}
          optional
        />
      )}
      {Array.from({ length: count }, (_, i) => (
        <fieldset
          key={i}
          className="grid items-end gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-3"
        >
          <legend className="px-1 text-sm font-semibold">
            Contenedor {i + 1}
          </legend>
          <Field
            name={`container.${i}.number`}
            label="Número"
            pattern="[A-Za-z]{4}[0-9]{7}"
            placeholder="MSCU1234567"
            required
          />
          <Field name={`container.${i}.seal`} label="Precinto" required />
          <Field
            name={`container.${i}.isoType`}
            label="Tipo ISO"
            pattern="[24Ll][A-Za-z0-9]{3}"
            placeholder="42G1"
          />
          <Field
            name={`container.${i}.cargoClass`}
            label="Clase de carga"
            placeholder="GENERAL"
          />
          <Field
            name={`container.${i}.weight`}
            label="Peso (kg)"
            required
            {...quantity}
          />
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={count >= 200}
          onClick={() => setCount(count + 1)}
        >
          Agregar contenedor
        </Button>
        {count > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCount(count - 1)}
          >
            Quitar contenedor
          </Button>
        )}
      </div>
    </>
  );
}
function BillCard({ bill, children }: { bill: Bill; children?: ReactNode }) {
  return (
    <article
      aria-label={(bill.parentId ? "HBL " : "MBL ") + bill.number}
      className="grid min-w-0 gap-2 rounded-lg border p-3 text-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong>
          {bill.parentId ? "HBL" : "MBL"} {bill.number}
        </strong>
        <span className="tabular-nums">
          {amount(bill.packages)} {bill.uom} · {amount(bill.weight)} kg
        </span>
      </div>
      <p className="break-words">
        {bill.goods} · {bill.consignee} ({bill.taxId})
      </p>
      <p className="break-words text-muted-foreground">
        Emitido por {bill.issuer}
        {bill.consolidator && !bill.parentId
          ? " · Desagrupa " + bill.consolidator
          : ""}
      </p>
      {!!bill.containers.length && (
        <ul className="flex flex-wrap gap-2">
          {bill.containers.map((c) => (
            <li
              key={c.number}
              className="rounded-md bg-muted px-2 py-1 text-xs tabular-nums"
            >
              {c.number}
              {c.isoType && " · " + c.isoType} · precinto {c.seal} ·{" "}
              {amount(c.weight)} kg
            </li>
          ))}
        </ul>
      )}
      {children}
    </article>
  );
}
function ReshipmentCard({
  item,
  decide,
  ship,
  send,
}: {
  item: Reshipment;
  decide: boolean;
  ship: boolean;
  send: Send;
}) {
  const [note, setNote] = useState("");
  const path = "reshipments/" + item.id + "/";
  const answer = (approve: boolean) =>
    send({
      path: path + "decision",
      body: { approve, ...(note.trim() && { note: note.trim() }) },
    });
  return (
    <article
      aria-label={"Reembarque " + item.number}
      className="grid gap-2 rounded-lg border p-3 text-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong>{item.number}</strong>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
          {reshipmentStatuses[item.status] ?? item.status}
        </span>
      </div>
      <p className="break-words">
        {item.goods} · {amount(item.packages)} {item.uom} ·{" "}
        {amount(item.weight)} kg
      </p>
      <p className="text-muted-foreground">
        Pide {item.requester ?? "la empresa"} · Hallado el {day(item.foundOn)} ·
        Límite para pedirlo {day(item.dueOn)}
        {item.late && " · extemporáneo"}
      </p>
      {item.note && <p>Nota: {item.note}</p>}
      {item.shippedOn && (
        <p>
          Salió el {day(item.shippedOn)} en el viaje {item.voyage}
        </p>
      )}
      {decide && item.status === "solicitado" && (
        <div className="grid gap-3 border-t pt-3">
          <Field
            label="Nota (obligatoria para negarlo)"
            value={note}
            minLength={5}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => answer(true)}>
              Autorizar reembarque
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={note.trim().length < 5}
              onClick={() => answer(false)}
            >
              Negar
            </Button>
          </div>
        </div>
      )}
      {ship && item.requestedByUs && item.status === "autorizado" && (
        <Form path={path + "shipment"} label="Confirmar salida" send={send}>
          <Field
            name="shippedOn"
            label="Fecha de salida"
            type="date"
            max={today()}
            required
          />
          <Field name="voyage" label="Viaje" required />
        </Form>
      )}
    </article>
  );
}
function Detail({
  item,
  data,
  send,
  file,
  house,
  decide,
  refresh,
}: {
  item: Manifest;
  data: Data;
  send: Send;
  file: boolean;
  house: boolean;
  decide: boolean;
  refresh: () => void;
}) {
  const carrier = item.role === "naviera" && file;
  const consolidator = item.role === "consolidador" && house;
  const live = ["borrador", "transmitido"].includes(item.status);
  const bills = data.bills.filter((b) => b.manifestId === item.id);
  const masters = bills.filter((b) => !b.parentId);
  const differences = data.differences.filter((d) => d.manifestId === item.id);
  const path = "manifests/" + item.id + "/";
  const reshipments = data.reshipments.filter((r) => r.manifestId === item.id);
  const claims = (carrier || consolidator) && item.status === "registrado";
  const remove = (bill: Bill) => (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="justify-self-start"
      onClick={() =>
        send({ path: "manifest-bills/" + bill.id + "/remove", body: {} })
      }
    >
      Quitar {bill.number}
    </Button>
  );
  return (
    <article className={panel} aria-label={"Manifiesto " + item.reference}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">{item.reference}</h2>
          <p className="text-sm text-muted-foreground">
            {item.carrier} · {item.vehicle} · Viaje {item.voyage}
          </p>
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
          {statuses[item.status] ?? item.status}
        </span>
      </header>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {[
          ["Registro interno", item.registry ?? "Se asigna con el arribo"],
          ["Aduana", item.office],
          ["Ruta", item.loading + " → " + item.discharge],
          [
            item.arrivedAt ? "Llegada confirmada" : "Llegada estimada",
            moment(item.arrivedAt ?? item.eta),
          ],
          [
            "Transmisión",
            item.transmittedAt
              ? moment(item.transmittedAt) +
                (item.late ? " · extemporánea" : " · en plazo")
              : "Pendiente",
          ],
          [
            "Declarado",
            amount(item.packages) + " bultos · " + amount(item.weight) + " kg",
          ],
        ].map(([term, text]) => (
          <div key={term} className="min-w-0">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium break-words">{text}</dd>
          </div>
        ))}
      </dl>
      {!!differences.length && (
        <section
          aria-label="Diferencias"
          className="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <h3 className="font-semibold">Las sumas todavía no coinciden</h3>
          {differences.map((d, i) => (
            <p key={i}>
              {d.title}: {d.detail}
            </p>
          ))}
        </section>
      )}
      {carrier && item.status === "borrador" && (
        <div className="grid gap-2">
          <Button
            type="button"
            className="justify-self-start"
            disabled={!masters.length || !!differences.length}
            onClick={() => send({ path: path + "transmit", body: {} })}
          >
            Transmitir manifiesto
          </Button>
          <p className="text-sm text-muted-foreground">
            Los MBL deben sumar los bultos y el peso declarados.
          </p>
        </div>
      )}
      {!!bills.length && (
        <XmlButton
          path={"manifests/" + item.id}
          label="Descargar XML del manifiesto"
        />
      )}
      {carrier && item.status === "transmitido" && item.terminal && (
        <Announce id={item.id} terminal={item.terminal} />
      )}
      {carrier && item.status === "transmitido" && (
        <Form path={path + "arrival"} label="Confirmar arribo" send={send}>
          <Field
            name="arrivedAt"
            label="Fecha y hora de llegada"
            type="datetime-local"
            required
          />
        </Form>
      )}
      <h3 className="border-t pt-4 font-semibold">Conocimientos de embarque</h3>
      {!bills.length && (
        <p className="text-sm text-muted-foreground">
          Sin conocimientos registrados.
        </p>
      )}
      {masters.map((master) => (
        <BillCard key={master.id} bill={master}>
          <div className="grid gap-2 empty:hidden sm:pl-4">
            {bills
              .filter((b) => b.parentId === master.id)
              .map((b) => (
                <BillCard key={b.id} bill={b}>
                  {live && consolidator && remove(b)}
                </BillCard>
              ))}
          </div>
          {live && carrier && remove(master)}
          {consolidator && item.status === "transmitido" && (
            <details>
              <summary className="cursor-pointer font-medium">
                Agregar HBL
              </summary>
              <Form
                path={"manifest-bills/" + master.id + "/houses"}
                label="Guardar HBL"
                send={send}
              >
                <BillFields />
              </Form>
              <FileForm
                path={`/v1/customs/manifest-bills/${master.id}/houses/import`}
                label="Cargar XML de HBL"
                accept=".xml,text/xml,application/xml"
                hint="También puedes cargar todos los HBL desde un archivo XML de desagrupación."
                done={refresh}
              />
            </details>
          )}
        </BillCard>
      ))}
      {carrier && item.status === "borrador" && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Agregar MBL
          </summary>
          <Form path={path + "bills"} label="Guardar MBL" send={send}>
            <BillFields consolidators={data.consolidators} />
          </Form>
        </details>
      )}
      {(claims || !!reshipments.length) && (
        <section className="grid gap-3 border-t pt-4">
          <h3 className="font-semibold">Bultos sobrantes</h3>
          <p className="text-sm text-muted-foreground">
            Lo que apareció en la descarga y no estaba en el manifiesto se
            reembarca con la autorización de la terminal que lo custodia.
          </p>
          {reshipments.map((r) => (
            <ReshipmentCard
              key={r.id + r.status}
              item={r}
              decide={decide && item.role === "terminal"}
              ship={carrier || consolidator}
              send={send}
            />
          ))}
          {claims && (
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                Pedir un reembarque
              </summary>
              <Form
                path={path + "reshipments"}
                label="Enviar solicitud"
                send={send}
              >
                <Field name="goods" label="Descripción" required />
                <Field name="packages" label="Bultos" required {...quantity} />
                <Field
                  name="uom"
                  label="Unidad de bulto"
                  placeholder="PAL"
                  required
                />
                <Field
                  name="weight"
                  label="Peso bruto (kg)"
                  required
                  {...quantity}
                />
                <Field
                  name="foundOn"
                  label="Fecha del hallazgo"
                  type="date"
                  max={today()}
                  required
                />
              </Form>
            </details>
          )}
        </section>
      )}
      {carrier && live && (
        <details className="border-t pt-4">
          <summary className="cursor-pointer text-sm font-medium">
            Anular manifiesto
          </summary>
          <Form path={path + "void"} label="Confirmar anulación" send={send}>
            <Field name="reason" label="Motivo" minLength={5} required />
          </Form>
        </details>
      )}
    </article>
  );
}
export function ManifestsWorkspace() {
  const { profile, scope } = usePurchasingScope();
  const can = (permission: string) =>
    profile.permissions.includes("customs.manifest." + permission);
  const cache = useQueryClient();
  const key = [...scope, "manifests"];
  const [selection, setSelection] = useState<string>();
  const query = useQuery({
    queryKey: key,
    enabled: can("read"),
    staleTime: 0,
    refetchInterval: 60000,
    queryFn: ({ signal }) =>
      api("/v1/customs/manifests", { schema: manifestWorkspace, signal }),
  });
  const action = useMutation({
    mutationFn: ({ path, body }: Command) =>
      api(`/v1/customs/${path}`, { method: "POST", body, schema: saved }),
    onSuccess: async (item, command) => {
      command.form?.reset();
      if (command.path === "manifests") setSelection(item.id);
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const data = query.data;
  const current =
    data?.manifests.find((m) => m.id === selection) ?? data?.manifests[0];
  const error = action.error ?? query.error;
  const send: Send = (command) => action.mutate(command);
  const refresh = () => void cache.invalidateQueries({ queryKey: key });
  return (
    <section className="grid gap-5">
      <header className="grid gap-1">
        <ModuleTitle>Manifiestos de carga</ModuleTitle>
        <p className="text-sm text-muted-foreground">
          La naviera declara la carga, el consolidador la desagrupa y la
          terminal la espera. Control interno, sin validez oficial.
        </p>
      </header>
      <FormError error={error ? statusText(error) : ""} />
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Registro guardado.
        </p>
      )}
      {query.isLoading && <p role="status">Consultando manifiestos…</p>}
      {data && (
        <fieldset disabled={action.isPending} className="grid min-w-0 gap-5">
          {can("file") && (
            <details className={panel}>
              <summary className="cursor-pointer font-semibold">
                Nuevo manifiesto
              </summary>
              <Form path="manifests" label="Guardar manifiesto" send={send}>
                <Header data={data} />
              </Form>
              <div className="mt-5 border-t pt-4">
                <FileForm
                  path="/v1/customs/manifests/import"
                  label="Cargar XML del manifiesto"
                  accept=".xml,text/xml,application/xml"
                  hint="O crea el borrador desde el archivo XML que ya prepara tu sistema."
                  done={(id) => {
                    setSelection(id);
                    refresh();
                  }}
                >
                  <Field
                    name="reference"
                    label="Número del manifiesto"
                    required
                  />
                  <Select
                    name="terminalId"
                    label="Terminal que recibe"
                    items={data.terminals}
                    optional
                  />
                </FileForm>
              </div>
            </details>
          )}
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(225px,1fr)_minmax(0,2.5fr)]">
            <section className={panel}>
              <h2 className="font-semibold">Manifiestos</h2>
              {data.manifests.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="rounded-lg border p-3 text-left text-sm aria-pressed:bg-muted"
                  aria-pressed={current?.id === m.id}
                  onClick={() => {
                    setSelection(m.id);
                    action.reset();
                  }}
                >
                  <strong className="block">{m.reference}</strong>
                  <span className="text-muted-foreground">
                    {m.vehicle} · {statuses[m.status] ?? m.status}
                  </span>
                </button>
              ))}
              {!current && (
                <p className="text-sm">
                  {can("file")
                    ? "Crea el primer manifiesto para empezar."
                    : "Ninguna naviera te ha asignado un manifiesto."}
                </p>
              )}
            </section>
            {current && (
              <Detail
                key={current.id}
                item={current}
                data={data}
                send={send}
                file={can("file")}
                house={can("house")}
                refresh={refresh}
                decide={profile.permissions.includes(
                  "customs.reshipment.decide",
                )}
              />
            )}
          </div>
          {can("file") && <VesselCalls terminals={data.terminals} />}
        </fieldset>
      )}
    </section>
  );
}
