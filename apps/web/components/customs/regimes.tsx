"use client";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { catalog } from "@repo/contracts/customs/operations";
import {
  exporterDocuments,
  saved,
  specialRegimes,
} from "@repo/contracts/customs/regimes";
import { uploadedDocument } from "@repo/contracts/documents/documents";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText } from "@/components/forms/fields";
import { ModuleTitle } from "@/components/shell/module-title";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import {
  ActionForm,
  Evidence,
  Facts,
  Fold,
  Select,
  quantity,
  type Option,
  type Send,
} from "./form";
import { amount, day, moment } from "./format";

type Data = z.output<typeof specialRegimes>;
type Transit = Data["transits"][number];
type Account = Data["accounts"][number];
type Guarantee = Data["guarantees"][number];
type Exporter = Data["exporters"][number];
type Request = Data["requests"][number];
type Document = Option & { status: string };
type Rights = {
  edit: boolean;
  review: boolean;
  validate: boolean;
  inspect: boolean;
};
export type RegimeCase = {
  id: string;
  direction: string | null;
  bills: { id: string; number: string }[];
  // DUA de tránsito en borrador: su viaje todavía se puede preparar.
  drafts: { id: string; number: string }[];
  editable: boolean;
};
const views = {
  transito: "Tránsito",
  suspensivo: "Depósito In Bond",
  exportacion: "Exportación",
  garantias: "Garantías",
} as const;
type View = keyof typeof views;

const units = (value: string) => Number(value).toLocaleString("es-VE");
const names: Record<string, string> = {
  preparado: "Preparado",
  garantizado: "Garantizado, espera la salida",
  en_transito: "En camino",
  concluido: "Llegada conforme",
  con_diferencias: "Con diferencias",
  ejecutado: "Garantía ejecutada",
  por_aprobar: "Por aprobar",
  vigente: "Aprobado",
  rechazado: "Rechazado",
  rechazada: "Rechazada",
  solicitado: "Solicitado",
  programado: "Programado",
  no_conforme: "No conforme",
  anulado: "Anulado",
  pendiente: "Pendiente",
  aprobado: "Aprobado",
  aprobado_por_silencio: "Aprobado por silencio",
  negado: "Negado",
  afectacion: "Afectación",
  liberacion: "Liberación",
  ejecucion: "Ejecución",
  ingreso: "Ingreso",
  nacionalizacion: "Nacionalización",
  reexportacion: "Reexportación",
  despacho: "Salida por la puerta",
  fianza: "Fianza",
  deposito: "Depósito",
};
const label = (value: string) => names[value] ?? value.replaceAll("_", " ");
const warnings = new Set([
  "con_diferencias",
  "ejecutado",
  "rechazado",
  "rechazada",
  "no_conforme",
  "negado",
]);
const successes = new Set([
  "concluido",
  "vigente",
  "aprobado",
  "aprobado_por_silencio",
]);
function Status({ value, text }: { value: string; text?: string }) {
  return (
    <span
      className={
        "rounded-full px-2.5 py-1 text-xs font-semibold " +
        (warnings.has(value)
          ? "bg-amber-100 text-amber-950"
          : successes.has(value)
            ? "bg-teal-50 text-teal-950"
            : "bg-muted")
      }
    >
      {text ?? label(value)}
    </span>
  );
}
function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      {children}
    </div>
  );
}
function Card({
  title,
  detail,
  status,
  children,
}: {
  title: string;
  detail: string;
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <article
      aria-label={title}
      className="grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{title}</h3>
          <p className="text-sm break-words text-muted-foreground">{detail}</p>
        </div>
        {status}
      </header>
      {children}
    </article>
  );
}
function Steps({
  items,
}: {
  items: { title: string; detail: string; done: boolean }[];
}) {
  const current = items.findIndex((item) => !item.done);
  return (
    <ol className="grid gap-2 text-sm sm:auto-cols-fr sm:grid-flow-col">
      {items.map((item, i) => (
        <li
          key={item.title}
          aria-current={i === current ? "step" : undefined}
          className={
            "min-w-0 border-l-4 py-1 pl-3 sm:border-t-4 sm:border-l-0 sm:pt-2 sm:pl-0 " +
            (item.done
              ? "border-teal-700"
              : i === current
                ? "border-amber-500"
                : "border-muted")
          }
        >
          <span className="block font-medium">
            {item.title}
            {item.done && <span className="sr-only"> · listo</span>}
          </span>
          <span className="block break-words text-muted-foreground">
            {item.detail}
          </span>
        </li>
      ))}
    </ol>
  );
}
// Aprobar no exige nota; rechazar sí.
function Decision({
  path,
  mine,
  send,
  subject,
}: {
  path: string;
  mine?: boolean;
  send: Send;
  subject: string;
}) {
  const [note, setNote] = useState("");
  if (mine)
    return (
      <p className="text-sm">
        Registraste {subject}. Otra persona debe aprobarlo.
      </p>
    );
  const decide = (approve: boolean) =>
    send({
      path: path + "/decision",
      body: { approve, ...(note.trim() && { note: note.trim() }) },
    });
  return (
    <div className="grid gap-3 border-t pt-3">
      <Field
        label="Nota (obligatoria para rechazar)"
        value={note}
        minLength={5}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => decide(true)}>
          Aprobar
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={note.trim().length < 5}
          onClick={() => decide(false)}
        >
          Rechazar
        </Button>
      </div>
    </div>
  );
}
function DocumentHint({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm text-muted-foreground sm:col-span-2">
      {children} Cárgalos en{" "}
      <Link href="/app/documentos" className="underline underline-offset-4">
        Documentos
      </Link>
      ; aparecen aquí cuando están aprobados.
    </p>
  );
}

function TransitCard({
  item,
  rights,
  send,
}: {
  item: Transit;
  rights: Rights;
  send: Send;
}) {
  const path = "transits/" + item.id + "/";
  return (
    <Card
      title={item.number ?? "Tránsito por registrar"}
      detail={`${item.case} · B/L ${item.bill}${item.declaration ? " · DUA " + item.declaration : ""}`}
      status={
        <Status
          value={item.overdue ? "con_diferencias" : item.status}
          text={item.overdue ? "Fuera de plazo" : undefined}
        />
      }
    >
      <Steps
        items={[
          {
            title: "Garantía",
            detail: item.guarantee,
            done: item.status !== "preparado",
          },
          {
            title: "Salida de " + item.origin,
            detail: item.departure
              ? moment(item.departure.at) + " · " + item.departure.by
              : "Pendiente",
            done: !!item.departure,
          },
          {
            title: "Llegada a " + item.destination,
            detail: item.arrival
              ? moment(item.arrival.at) + " · " + item.arrival.by
              : item.departure
                ? "Límite " + moment(item.departure.dueAt)
                : "Pendiente",
            done: !!item.arrival,
          },
          {
            title: "Cierre de la garantía",
            detail: item.message
              ? `${label(item.message.kind)} ${item.message.reference}`
              : item.arrival
                ? "Por resolver las diferencias"
                : "Con el aviso de la aduana de destino",
            done: !!item.message,
          },
        ]}
      />
      <Facts
        items={[
          [
            "Carga",
            `${units(item.packages)} bultos · ${units(item.weight)} kg`,
          ],
          ["Transportista", item.carrier],
          ["Vehículo", item.plate],
          ["Conductor", `${item.driver} · ${item.driverId}`],
          ["Ruta", item.route],
          item.departure && ["Precinto de salida", item.departure.seal],
          item.arrival && ["Precinto de llegada", item.arrival.seal],
          item.arrival && [
            "Recibido",
            `${units(item.arrival.packages)} bultos · ${units(item.arrival.weight)} kg`,
          ],
        ]}
      />
      {item.arrival?.note && (
        <p className="text-sm">Nota de la llegada: {item.arrival.note}</p>
      )}
      {!!item.differences.length && (
        <Alert>
          <strong>La llegada no coincide con la salida</strong>
          {item.differences.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {item.resolution && <p>Resolución: {item.resolution}</p>}
        </Alert>
      )}
      {item.status === "preparado" && (
        <p className="text-sm">
          Registra y valida la DUA en su expediente. Al registrarla, la garantía
          queda afectada por los tributos en suspenso.
        </p>
      )}
      {item.status === "garantizado" &&
        (item.ready ? (
          rights.validate && (
            <Fold title="Validar la salida">
              <ActionForm
                label="Autorizar salida"
                submit={(body) => send({ path: path + "departure", body })}
              >
                <Field name="seal" label="Precinto colocado" required />
                <Field
                  name="dueAt"
                  label="Debe llegar antes de"
                  type="datetime-local"
                  required
                />
              </ActionForm>
            </Fold>
          )
        ) : (
          <p className="text-sm">
            Falta el pase de salida de la DUA o, si la mercancía está en el
            almacén, su entrega y el cruce de la puerta.
          </p>
        ))}
      {item.status === "en_transito" &&
        rights.validate &&
        (item.departedByMe ? (
          <p className="text-sm">
            Validaste la salida. Otra persona, por la aduana de destino, valida
            la llegada.
          </p>
        ) : (
          <Fold title="Validar la llegada">
            <ActionForm
              label="Registrar llegada"
              submit={(body) => send({ path: path + "arrival", body })}
            >
              <Field name="seal" label="Precinto encontrado" required />
              <Field name="packages" label="Bultos contados" {...quantity} />
              <Field name="weight" label="Peso en romana (kg)" {...quantity} />
              <Field name="note" label="Nota (opcional)" minLength={5} />
            </ActionForm>
            <p className="text-muted-foreground">
              Si el precinto, los bultos, el peso (con 3 % de tolerancia) y el
              plazo coinciden, la garantía se libera en el acto.
            </p>
          </Fold>
        ))}
      {item.status === "con_diferencias" &&
        rights.review &&
        (item.arrivedByMe ? (
          <p className="text-sm">
            Validaste la llegada. Otra persona resuelve las diferencias.
          </p>
        ) : (
          <Fold title="Resolver diferencias">
            <ActionForm
              label="Guardar decisión"
              submit={({ outcome, note }) =>
                send({
                  path: path + "resolution",
                  body: { execute: outcome === "ejecutar", note },
                })
              }
            >
              <Select
                name="outcome"
                label="Decisión sobre la garantía"
                items={[
                  { id: "liberar", title: "Aceptar y liberar la garantía" },
                  { id: "ejecutar", title: "Ejecutar la garantía" },
                ]}
              />
              <Field name="note" label="Motivo" minLength={5} required />
            </ActionForm>
          </Fold>
        ))}
    </Card>
  );
}
function TransitForm({
  data,
  drafts,
  current,
  send,
}: {
  data: Data;
  drafts: { id: string; number: string }[];
  current?: Transit;
  send: Send;
}) {
  const guarantees = data.guarantees.filter((g) => g.usable);
  return (
    <Fold
      title={current ? "Corregir los datos del viaje" : "Preparar el viaje"}
    >
      <ActionForm
        label="Guardar viaje"
        submit={({ declaration, ...body }) =>
          send({ path: "declarations/" + declaration + "/transit", body })
        }
      >
        <Select
          name="declaration"
          label="DUA de tránsito en borrador"
          items={drafts.map((d) => ({ id: d.id, title: "B/L " + d.number }))}
          value={drafts.length === 1 ? drafts[0]!.id : ""}
        />
        <Select
          name="destination"
          label="Aduana de destino"
          items={data.offices}
          value={current?.destination}
        />
        <Select
          name="guaranteeId"
          label="Garantía"
          items={guarantees.map((g) => ({
            id: g.id,
            title: `${g.issuer} · ${g.number} · quedan ${amount(g.available)} ${g.currency}`,
          }))}
        />
        <Field
          name="carrier"
          label="Transportista"
          defaultValue={current?.carrier}
          required
        />
        <Field
          name="plate"
          label="Placa"
          defaultValue={current?.plate}
          required
        />
        <Field
          name="driver"
          label="Conductor"
          defaultValue={current?.driver}
          required
        />
        <Field
          name="driverId"
          label="Cédula del conductor"
          defaultValue={current?.driverId}
          required
        />
        <Field
          name="route"
          label="Ruta"
          defaultValue={current?.route}
          required
        />
      </ActionForm>
      {!guarantees.length && (
        <p>
          No hay garantías aprobadas y vigentes.{" "}
          <Link
            href="/app/aduanas/regimenes?vista=garantias"
            className="underline underline-offset-4"
          >
            Registrar una garantía
          </Link>
        </p>
      )}
    </Fold>
  );
}

// Lo que salió, lo que ya tiene DUA y lo que queda, en una sola barra.
function Balance({ item }: { item: Account }) {
  const total = Number(item.packages);
  const parts = [
    ["Fuera del recinto", Number(item.dispatched), "bg-teal-800"],
    [
      "Con DUA, por salir",
      Number(item.committed) - Number(item.dispatched),
      "bg-teal-400",
    ],
    ["Disponible", Number(item.available), "bg-slate-200"],
  ] as const;
  return (
    <div className="grid gap-2">
      <div
        aria-hidden
        className="flex h-3 gap-0.5 overflow-hidden rounded-full"
      >
        {parts.map(
          ([title, value, color]) =>
            value > 0 && (
              <span
                key={title}
                className={color}
                style={{ width: (value / total) * 100 + "%" }}
              />
            ),
        )}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {parts.map(([title, value, color]) => (
          <li key={title} className="flex items-center gap-2 tabular-nums">
            <span aria-hidden className={"size-2.5 rounded-sm " + color} />
            {title} <strong>{value.toLocaleString("es-VE")}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
function WithdrawForm({ item, send }: { item: Account; send: Send }) {
  const lines = item.lines.filter((line) => Number(line.available) > 0);
  return (
    <Fold title="Preparar una DUA de salida">
      <ActionForm
        label="Crear borrador"
        submit={(values) =>
          send({
            path: "bonded-accounts/" + item.id + "/withdrawals",
            body: {
              procedure: values.procedure,
              packages: values.packages,
              lines: lines.flatMap(({ line }) =>
                Number(values["line." + line])
                  ? [{ line, quantity: values["line." + line] }]
                  : [],
              ),
            },
          })
        }
      >
        <Select
          name="procedure"
          label="Destino de la mercancía"
          items={[
            { id: "nacionalizacion", title: "Nacionalizar: paga tributos" },
            { id: "reexportacion", title: "Reexportar: sin tributos" },
          ]}
        />
        <Field
          name="packages"
          label={`Bultos (quedan ${units(item.available)})`}
          {...quantity}
          max={Number(item.available)}
        />
        {lines.map((line) => (
          <Field
            key={line.line}
            name={"line." + line.line}
            label={`${line.description} · quedan ${units(line.available)} ${line.uom}`}
            {...quantity}
            required={lines.length === 1}
            max={Number(line.available)}
          />
        ))}
      </ActionForm>
      <p className="text-muted-foreground">
        El valor y el peso se calculan en proporción a la DUA de entrada. El
        borrador aparece en el expediente, donde se registra y se valida. Si ya
        había uno sin registrar, este lo reemplaza.
      </p>
    </Fold>
  );
}
function AccountCard({
  item,
  edit,
  send,
}: {
  item: Account;
  edit: boolean;
  send: Send;
}) {
  const open = Number(item.balance) > 0;
  const term =
    item.daysLeft < 0
      ? `Vencida hace ${-item.daysLeft} días`
      : `Quedan ${item.daysLeft} días`;
  return (
    <Card
      title={"Cuenta suspensiva " + item.number}
      detail={`${item.case} · B/L ${item.bill} · DUA ${item.entry}`}
      status={
        <Status
          value={
            !open ? "concluido" : item.daysLeft <= 30 ? "con_diferencias" : ""
          }
          text={open ? term : "Saldo en cero"}
        />
      }
    >
      <Balance item={item} />
      <Facts
        items={[
          ["Ingresó", `${units(item.packages)} ${item.uom}`],
          [
            "Tributos en suspenso",
            item.suspended
              ? `${amount(item.suspended)} ${item.currency}`
              : "Falta una regla de arancel",
          ],
          ["Entrada", day(item.openedOn)],
          ["Permanencia máxima", day(item.dueOn)],
        ]}
      />
      {open && item.daysLeft <= 30 && (
        <Alert>
          Nacionaliza o reexporta el saldo antes del {day(item.dueOn)}.
        </Alert>
      )}
      <Fold title={`Movimientos (${item.movements.length})`}>
        <ul className="divide-y">
          {item.movements.map((m, i) => (
            <li
              key={i}
              className="flex flex-wrap justify-between gap-2 py-2 tabular-nums"
            >
              <span>
                <strong>{label(m.kind)}</strong> · {m.reference}
              </span>
              <span>
                {units(m.packages)} {item.uom} · {moment(m.at)}
              </span>
            </li>
          ))}
        </ul>
      </Fold>
      {edit && Number(item.available) > 0 && (
        <WithdrawForm key={item.available} item={item} send={send} />
      )}
    </Card>
  );
}

function GuaranteeCard({
  item,
  review,
  send,
}: {
  item: Guarantee;
  review: boolean;
  send: Send;
}) {
  const expired = item.status === "vigente" && !item.usable;
  return (
    <Card
      title={`${label(item.kind)} ${item.number}`}
      detail={`${item.issuer} · ${item.company}`}
      status={
        <Status
          value={expired ? "rechazada" : item.status}
          text={expired ? "Vencida" : undefined}
        />
      }
    >
      <Facts
        items={[
          ["Monto", `${amount(item.amount)} ${item.currency}`],
          ["Disponible", `${amount(item.available)} ${item.currency}`],
          ["Vence", day(item.until)],
          [
            "Soporte",
            <Evidence key="doc" id={item.versionId}>
              Ver documento
            </Evidence>,
          ],
        ]}
      />
      {item.note && <p className="text-sm">Nota: {item.note}</p>}
      {!!item.movements.length && (
        <Fold title={`Movimientos (${item.movements.length})`}>
          <ul className="divide-y">
            {item.movements.map((m, i) => (
              <li
                key={i}
                className="flex flex-wrap justify-between gap-2 py-2 tabular-nums"
              >
                <span>
                  <strong>{label(m.kind)}</strong> · {m.transit} · {m.reference}
                </span>
                <span>
                  {amount(m.amount)} {item.currency} · {moment(m.at)}
                </span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {review && item.status === "por_aprobar" && (
        <Decision
          path={"transit-guarantees/" + item.id}
          mine={item.mine}
          subject="esta garantía"
          send={send}
        />
      )}
    </Card>
  );
}
function GuaranteeForm({
  mandates,
  documents,
  send,
}: {
  mandates: Option[];
  documents: Document[];
  send: Send;
}) {
  const papers = documents.filter((d) => d.status === "AGD-SID-DOC-INF-014");
  return (
    <Fold title="Registrar una garantía">
      <ActionForm
        label="Guardar garantía"
        submit={(body, form) =>
          send({ path: "transit-guarantees", body }, () => form.reset())
        }
      >
        <Select
          name="mandateId"
          label="Empresa representada"
          items={mandates}
        />
        <Select
          name="kind"
          label="Tipo"
          items={[
            { id: "fianza", title: "Fianza" },
            { id: "deposito", title: "Depósito" },
          ]}
        />
        <Field name="issuer" label="Afianzadora o banco" required />
        <Field name="number" label="Número" required />
        <Field
          name="amount"
          label="Monto"
          type="number"
          min="0.01"
          step="0.01"
          required
        />
        <Field
          name="currency"
          label="Moneda"
          pattern="[A-Za-z]{3}"
          placeholder="USD"
          required
        />
        <Field name="until" label="Vence" type="date" required />
        <Select name="versionId" label="Soporte aprobado" items={papers} />
        {!papers.length && (
          <DocumentHint>
            El soporte lleva el tipo AGD-SID-DOC-INF-014.
          </DocumentHint>
        )}
      </ActionForm>
    </Fold>
  );
}

const exporterPapers: Record<(typeof exporterDocuments)[number], string> = {
  acta_constitutiva: "Acta constitutiva",
  rif: "RIF",
  cedula: "Cédula del representante",
  poder: "Poder",
};
function ExporterCard({
  item,
  rights,
  documents,
  send,
}: {
  item: Exporter;
  rights: Rights;
  documents: Document[];
  send: Send;
}) {
  return (
    <Card
      title={item.company}
      detail={`${item.taxId} · ${item.activity}`}
      status={<Status value={item.status} />}
    >
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {item.documents.map((d) => (
          <li key={d.kind}>
            <Evidence id={d.versionId}>
              {exporterPapers[d.kind as keyof typeof exporterPapers] ?? d.kind}
            </Evidence>
          </li>
        ))}
      </ul>
      {item.note && <p className="text-sm">Nota: {item.note}</p>}
      {rights.review && item.status === "por_aprobar" && (
        <Decision
          path={"exporters/" + item.id}
          mine={item.mine}
          subject="este exportador"
          send={send}
        />
      )}
      <section className="grid gap-3 border-t pt-3">
        <h4 className="text-sm font-semibold">Portafolio de productos</h4>
        {!item.products.length && (
          <p className="text-sm text-muted-foreground">
            Sin productos. La DUA de exportación solo admite los aprobados.
          </p>
        )}
        {item.products.map((p) => (
          <div key={p.id} className="grid gap-2 rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span className="min-w-0">
                <strong>{p.name}</strong> · {p.tariff} · {p.uom}
              </span>
              <Status value={p.status} />
            </div>
            <Evidence id={p.versionId}>Ver ficha técnica</Evidence>
            {p.note && <p>Nota: {p.note}</p>}
            {rights.review && p.status === "por_aprobar" && (
              <Decision
                path={"export-products/" + p.id}
                mine={p.mine}
                subject="este producto"
                send={send}
              />
            )}
          </div>
        ))}
        {rights.edit && item.status !== "rechazado" && (
          <Fold title="Añadir un producto">
            <ActionForm
              label="Guardar producto"
              submit={(body, form) =>
                send({ path: "exporters/" + item.id + "/products", body }, () =>
                  form.reset(),
                )
              }
            >
              <Field name="name" label="Nombre" required />
              <Field
                name="tariff"
                label="Código arancelario (8 a 10 dígitos)"
                pattern="[0-9]{8,10}"
                inputMode="numeric"
                required
              />
              <Field name="uom" label="Unidad" placeholder="PAL" required />
              <Select
                name="versionId"
                label="Ficha técnica aprobada"
                items={documents}
              />
            </ActionForm>
          </Fold>
        )}
      </section>
    </Card>
  );
}
function ExporterForm({
  mandates,
  documents,
  send,
}: {
  mandates: Option[];
  documents: Document[];
  send: Send;
}) {
  return (
    <Fold title="Inscribir a un exportador">
      <ActionForm
        label="Guardar inscripción"
        submit={({ mandateId, activity, ...papers }, form) =>
          send(
            {
              path: "exporters",
              body: { mandateId, activity, documents: papers },
            },
            () => form.reset(),
          )
        }
      >
        <Select
          name="mandateId"
          label="Empresa representada"
          items={mandates}
        />
        <Field name="activity" label="Actividad económica" required />
        {exporterDocuments.map((kind) => (
          <Select
            key={kind}
            name={kind}
            label={exporterPapers[kind]}
            items={documents}
          />
        ))}
        {!documents.length && (
          <DocumentHint>Hacen falta los cuatro documentos.</DocumentHint>
        )}
      </ActionForm>
    </Fold>
  );
}
function RequestForm({
  record,
  documents,
  send,
}: {
  record: RegimeCase;
  documents: Document[];
  send: Send;
}) {
  const [count, setCount] = useState(1);
  return (
    <Fold title="Solicitar el Acto Único">
      <ActionForm
        label="Enviar solicitud"
        submit={(values) =>
          send({
            path: "cases/" + record.id + "/inspection-requests",
            body: {
              blId: values.blId,
              shipmentOn: values.shipmentOn,
              place: values.place,
              securityVersionId: values.securityVersionId,
              requestVersionId: values.requestVersionId,
              permits: Array.from({ length: count }, (_, i) => ({
                agency: values[`permit.${i}.agency`],
                name: values[`permit.${i}.name`],
                express: values[`permit.${i}.express`] === "on",
              })),
            },
          })
        }
      >
        <Select
          name="blId"
          label="Conocimiento de embarque"
          items={record.bills.map((b) => ({ id: b.id, title: b.number }))}
          value={record.bills.length === 1 ? record.bills[0]!.id : ""}
        />
        <Field
          name="shipmentOn"
          label="Fecha de embarque (10 días o más)"
          type="date"
          required
        />
        <Field name="place" label="Lugar de la inspección" required />
        <Select
          name="securityVersionId"
          label="Certificación de seguridad"
          items={documents}
        />
        <Select
          name="requestVersionId"
          label="Solicitud de inspección CINI"
          items={documents}
        />
        {Array.from({ length: count }, (_, i) => (
          <fieldset
            key={i}
            className="grid items-end gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2"
          >
            <legend className="px-1 text-sm font-semibold">
              Permiso {i + 1}
            </legend>
            <Field
              name={`permit.${i}.agency`}
              label="Ente que responde"
              placeholder="INSAI"
              required
            />
            <Field name={`permit.${i}.name`} label="Permiso" required />
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                name={`permit.${i}.express`}
                className="mt-1"
              />
              La ley exige respuesta expresa: el silencio no lo aprueba
            </label>
          </fieldset>
        ))}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={count >= 20}
            onClick={() => setCount(count + 1)}
          >
            Agregar permiso
          </Button>
          {count > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCount(count - 1)}
            >
              Quitar permiso
            </Button>
          )}
        </div>
      </ActionForm>
    </Fold>
  );
}
// Sube cada foto antes del acta. Un reintento no la duplica.
function ActForm({ item, send }: { item: Request; send: Send }) {
  const keys = useRef(new WeakMap<File, string>());
  const [result, setResult] = useState("");
  const upload = useMutation({
    mutationFn: async ({
      files,
      body,
    }: {
      files: File[];
      body: Record<string, string>;
    }) => {
      const photos: { versionId: string; caption: string }[] = [];
      for (const [i, file] of files.entries()) {
        const key = keys.current.get(file) ?? crypto.randomUUID();
        keys.current.set(file, key);
        const payload = new FormData();
        payload.set(
          "metadata",
          JSON.stringify({
            typeCode: "AGD-SID-DOC-INF-017",
            title: `Acto Único ${item.number} · foto ${i + 1}`,
            issuerName: item.place,
          }),
        );
        payload.set("file", file);
        const stored = await api("/v1/documents", {
          method: "POST",
          body: payload,
          idempotencyKey: key,
          schema: uploadedDocument,
        });
        photos.push({
          versionId: stored.versionId,
          caption: file.name.slice(0, 180),
        });
      }
      return { ...body, photos };
    },
    onSuccess: (body) =>
      send({ path: "inspection-requests/" + item.id + "/act", body }),
  });
  return (
    <Fold title="Levantar el Acta de Conformidad">
      <fieldset disabled={upload.isPending}>
        <ActionForm
          label={upload.isPending ? "Subiendo fotos…" : "Levantar acta"}
          submit={(body, form) =>
            upload.mutate({
              files: new FormData(form)
                .getAll("photos")
                .filter((x): x is File => x instanceof File && x.size > 0),
              body,
            })
          }
        >
          <Select
            name="result"
            label="Resultado"
            items={[
              { id: "conforme", title: "Conforme" },
              { id: "no_conforme", title: "No conforme" },
            ]}
            change={setResult}
          />
          <Field name="packages" label="Bultos verificados" {...quantity} />
          <Field name="weight" label="Peso bruto (kg)" {...quantity} />
          <Field name="seal" label="Precinto colocado" required />
          <Field
            name="guard"
            label="Funcionario de la Guardia Nacional"
            required
          />
          <Field name="guardId" label="Cédula del funcionario" required />
          <Field
            name="photos"
            label="Reseña fotográfica (JPG o PNG)"
            type="file"
            accept="image/jpeg,image/png"
            multiple
            required
          />
          <Field
            name="notes"
            label={
              result === "no_conforme" ? "Observaciones" : "Notas (opcional)"
            }
            minLength={5}
            required={result === "no_conforme"}
          />
        </ActionForm>
      </fieldset>
      <FormError error={upload.error ? statusText(upload.error) : ""} />
    </Fold>
  );
}
function RequestCard({
  item,
  rights,
  send,
}: {
  item: Request;
  rights: Rights;
  send: Send;
}) {
  const path = "inspection-requests/" + item.id + "/";
  const waiting = item.permits.filter((p) => p.status === "pendiente").length;
  const live = ["solicitado", "programado"].includes(item.status);
  return (
    <Card
      title={"Acto Único " + item.number}
      detail={`${item.case} · B/L ${item.bill} · ${item.place}`}
      status={
        <Status
          value={item.status === "ejecutado" ? "concluido" : item.status}
          text={item.status === "ejecutado" ? "Conforme" : undefined}
        />
      }
    >
      <Steps
        items={[
          {
            title: "Solicitud",
            detail: `${day(item.requestedOn)} · embarque ${day(item.shipmentOn)}`,
            done: true,
          },
          {
            title: "Permisos",
            detail: waiting
              ? `${waiting} por responder`
              : item.permits.length
                ? "Todos respondidos"
                : "Ninguno exigido",
            done: !waiting,
          },
          {
            title: "Programado",
            detail: item.scheduledAt ? moment(item.scheduledAt) : "Sin fecha",
            done: !!item.scheduledAt,
          },
          {
            title: "Acta de Conformidad",
            detail: item.act
              ? item.act.number + (item.act.late ? " · fuera de plazo" : "")
              : item.dueAt
                ? "Límite " + moment(item.dueAt)
                : "Pendiente",
            done: !!item.act,
          },
          {
            title: "Cadena de custodia",
            detail: item.act?.chainClosedAt
              ? "Cerrada el " + moment(item.act.chainClosedAt)
              : "La cierra el control del Resguardo",
            done: !!item.act?.chainClosedAt,
          },
        ]}
      />
      <div className="flex flex-wrap gap-4 text-sm">
        <Evidence id={item.securityVersionId}>
          Certificación de seguridad
        </Evidence>
        <Evidence id={item.requestVersionId}>Solicitud CINI</Evidence>
      </div>
      {item.reason && <p className="text-sm">Anulado: {item.reason}</p>}
      {item.permits.map((p) => (
        <div key={p.id} className="grid gap-2 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <span className="min-w-0">
              <strong>{p.agency}</strong> · {p.name}
            </span>
            <Status value={p.status} />
          </div>
          {p.status === "pendiente" && (
            <p className="text-muted-foreground">
              {p.express
                ? `Respuesta esperada el ${day(p.dueOn)}. Exige respuesta expresa.`
                : `Si no responde hasta el ${day(p.dueOn)}, se entiende aprobado.`}
            </p>
          )}
          {p.note && <p>Nota: {p.note}</p>}
          {rights.review &&
            p.status === "pendiente" &&
            item.status === "solicitado" && (
              <Decision
                path={"export-permits/" + p.id}
                subject="este permiso"
                send={send}
              />
            )}
        </div>
      ))}
      {item.act && (
        <section className="grid gap-3 border-t pt-3">
          <h4 className="text-sm font-semibold">
            Acta {item.act.number} ·{" "}
            {item.act.result === "conforme" ? "conforme" : "no conforme"}
          </h4>
          <Facts
            items={[
              [
                "Verificado",
                `${units(item.act.packages)} bultos · ${units(item.act.weight)} kg`,
              ],
              ["Precinto", item.act.seal],
              ["Guardia Nacional", item.act.guard],
              ["Levantada por", item.act.by],
            ]}
          />
          {item.act.notes && <p className="text-sm">{item.act.notes}</p>}
          {item.act.result === "conforme" && (
            <p className="text-sm">
              La DUA de exportación se registra hasta el{" "}
              {day(item.act.declareBy)}.
            </p>
          )}
          <ul className="flex flex-wrap gap-3">
            {item.act.photos.map((photo) => (
              <li key={photo.versionId}>
                <a
                  href={`/v1/document-versions/${photo.versionId}/content?inline=1`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- La foto es evidencia privada y se sirve con la sesión del usuario. */}
                  <img
                    src={`/v1/document-versions/${photo.versionId}/content?inline=1`}
                    alt={photo.caption}
                    loading="lazy"
                    className="h-24 w-36 rounded-lg border object-cover"
                  />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {rights.review && live && !waiting && (
        <Fold
          title={
            item.scheduledAt ? "Cambiar la fecha" : "Programar el Acto Único"
          }
        >
          <ActionForm
            label="Guardar fecha"
            submit={(body) => send({ path: path + "schedule", body })}
          >
            <Field
              name="at"
              label="Fecha y hora"
              type="datetime-local"
              required
            />
          </ActionForm>
          <p className="text-muted-foreground">
            Desde esa hora hay 24 horas para ejecutarlo.
          </p>
        </Fold>
      )}
      {rights.inspect && item.status === "programado" && (
        <ActForm item={item} send={send} />
      )}
      {rights.edit && live && (
        <Fold title="Anular la solicitud">
          <ActionForm
            label="Anular"
            submit={(body) => send({ path: path + "void", body })}
          >
            <Field name="reason" label="Motivo" minLength={5} required />
          </ActionForm>
        </Fold>
      )}
    </Card>
  );
}

const about: Record<View, string> = {
  transito:
    "La mercancía sale hacia otra aduana con precinto y garantía. La llegada conforme libera la garantía.",
  suspensivo:
    "La cuenta suspensiva descuenta cada salida. Lo que se nacionaliza paga tributos; lo que se reexporta, no.",
  exportacion:
    "Exportador inscrito, permisos y una sola inspección con fotos antes de la DUA.",
  garantias:
    "Amparan los tributos en suspenso de los tránsitos. Una misma garantía sirve para varios.",
};
function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed p-5 text-sm">{children}</p>
  );
}
// Consola de regímenes especiales. Con un expediente, muestra solo lo suyo.
export function SpecialRegimes({
  record,
  initial = "transito",
}: {
  record?: RegimeCase;
  initial?: View;
}) {
  const { profile, scope } = usePurchasingScope();
  const client = useQueryClient();
  const [view, setView] = useState<View>(
    record ? ((record.direction ?? "transito") as View) : initial,
  );
  const key = [...scope, "customs"];
  const query = useQuery({
    queryKey: [...key, "regimes"],
    queryFn: ({ signal }) =>
      api("/v1/customs/special-regimes", { schema: specialRegimes, signal }),
    staleTime: 0,
    refetchInterval: 60000,
  });
  const sources = useQuery({
    queryKey: [...key, "catalog"],
    queryFn: ({ signal }) =>
      api("/v1/customs/catalog", { schema: catalog, signal }),
    staleTime: 0,
  });
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body: object }) =>
      api(`/v1/customs/${path}`, { method: "POST", body, schema: saved }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const can = (permission: string) =>
    profile.permissions.includes("customs." + permission);
  const internal = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  const rights: Rights = {
    edit: can("case.edit") && (record?.editable ?? true),
    review: internal && can("case.review"),
    validate: internal && can("transit.validate"),
    inspect: internal && can("inspection.perform"),
  };
  const send: Send = (command, done) =>
    action.mutate(command, { onSuccess: done });
  const data = query.data;
  const documents = sources.data?.documents ?? [];
  const mine = <T extends { caseId: string }>(items: T[]) =>
    record ? items.filter((item) => item.caseId === record.id) : items;
  const error = action.error ?? query.error ?? sources.error;
  const transits = data ? mine(data.transits) : [];
  const accounts = data ? mine(data.accounts) : [];
  const requests = data ? mine(data.requests) : [];
  const pending: Record<View, number> = {
    transito: transits.filter((t) =>
      ["garantizado", "en_transito", "con_diferencias"].includes(t.status),
    ).length,
    suspensivo: accounts.filter((a) => Number(a.balance) > 0).length,
    exportacion: requests.filter((r) =>
      ["solicitado", "programado"].includes(r.status),
    ).length,
    garantias:
      data?.guarantees.filter((g) => g.status === "por_aprobar").length ?? 0,
  };
  return (
    <section className="grid min-w-0 gap-5">
      {!record && (
        <header className="grid gap-1">
          <ModuleTitle>Regímenes especiales</ModuleTitle>
          <p className="text-sm text-muted-foreground">
            Tránsito, depósito In Bond y exportación. Control interno, sin
            validez oficial.
          </p>
        </header>
      )}
      {!record && (
        <div
          role="group"
          aria-label="Elegir régimen"
          className="flex flex-wrap gap-2"
        >
          {(Object.keys(views) as View[]).map((id) => (
            <Button
              key={id}
              size="sm"
              variant={view === id ? "default" : "outline"}
              aria-pressed={view === id}
              onClick={() => {
                setView(id);
                action.reset();
              }}
            >
              {views[id]}
              {!!pending[id] && ` (${pending[id]})`}
            </Button>
          ))}
        </div>
      )}
      <p className="text-sm">{about[view]}</p>
      <FormError error={error ? statusText(error) : ""} />
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Cambios guardados.
        </p>
      )}
      {query.isLoading && <p role="status">Consultando regímenes…</p>}
      {data && (
        <fieldset disabled={action.isPending} className="grid min-w-0 gap-4">
          {view === "transito" && (
            <>
              {record && rights.edit && !!record.drafts.length && (
                <TransitForm
                  data={data}
                  drafts={record.drafts}
                  current={transits.find((t) =>
                    record.drafts.some((d) => d.id === t.declarationId),
                  )}
                  send={send}
                />
              )}
              {!transits.length && (
                <Empty>
                  {record
                    ? "Guarda primero la DUA de tránsito en la sección Declaración. Después prepara aquí el viaje."
                    : "Sin tránsitos. Se preparan en un expediente con régimen de tránsito."}
                </Empty>
              )}
              {transits.map((item) => (
                <TransitCard
                  key={item.id + item.status}
                  item={item}
                  rights={rights}
                  send={send}
                />
              ))}
            </>
          )}
          {view === "suspensivo" && (
            <>
              {!accounts.length && (
                <Empty>
                  Sin cuentas suspensivas. Se abren solas cuando la DUA de
                  entrada al depósito queda libre.
                </Empty>
              )}
              {accounts.map((item) => (
                <AccountCard
                  key={item.id}
                  item={item}
                  edit={rights.edit}
                  send={send}
                />
              ))}
            </>
          )}
          {view === "exportacion" && (
            <>
              {record && rights.edit && !!record.bills.length && (
                <RequestForm
                  record={record}
                  documents={documents}
                  send={send}
                />
              )}
              {!requests.length && (
                <Empty>
                  {record
                    ? record.bills.length
                      ? "Este expediente todavía no ha pedido su Acto Único."
                      : "Registra primero el conocimiento de embarque."
                    : "Sin solicitudes. El Acto Único se pide en un expediente de exportación."}
                </Empty>
              )}
              {requests.map((item) => (
                <RequestCard
                  key={item.id + item.status}
                  item={item}
                  rights={rights}
                  send={send}
                />
              ))}
              {!record && (
                <>
                  <h2 className="border-t pt-4 text-lg font-semibold">
                    Exportadores inscritos
                  </h2>
                  {rights.edit && (
                    <ExporterForm
                      mandates={data.mandates}
                      documents={documents}
                      send={send}
                    />
                  )}
                  {!data.exporters.length && (
                    <Empty>Ninguna empresa está inscrita.</Empty>
                  )}
                  {data.exporters.map((item) => (
                    <ExporterCard
                      key={item.id}
                      item={item}
                      rights={rights}
                      documents={documents}
                      send={send}
                    />
                  ))}
                </>
              )}
              {record && (
                <Link
                  href="/app/aduanas/regimenes"
                  className="justify-self-start text-sm underline underline-offset-4"
                >
                  Ver el registro de exportadores y su portafolio
                </Link>
              )}
            </>
          )}
          {view === "garantias" && (
            <>
              {rights.edit && (
                <GuaranteeForm
                  mandates={data.mandates}
                  documents={documents}
                  send={send}
                />
              )}
              {!data.guarantees.length && <Empty>Sin garantías.</Empty>}
              {data.guarantees.map((item) => (
                <GuaranteeCard
                  key={item.id}
                  item={item}
                  review={rights.review}
                  send={send}
                />
              ))}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
