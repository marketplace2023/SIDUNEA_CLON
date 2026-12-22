"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  bulletinList,
  receiptTypes,
  saved,
  type exitPass,
  type payment,
} from "@repo/contracts/customs/payments";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";
import { amount as cents, day, moment } from "./format";

type Payment = z.output<typeof payment>;
type Pass = z.output<typeof exitPass>;
type Pending = z.output<typeof bulletinList>["bulletins"][number];
type Send = (command: { path: string; body: object }) => void;
// Documento aprobado del catálogo: `status` lleva el tipo documental.
export type PaymentDocument = { id: string; title: string; status?: string };

export const paymentStates = {
  por_confirmar: "Pago por confirmar",
  confirmado: "Pagado",
  rechazado: "Pago rechazado",
};
const fields = (form: HTMLFormElement) =>
  Object.fromEntries(
    [...new FormData(form)].filter(([, value]) => String(value).trim() !== ""),
  );

function DocumentSelect({
  label,
  items,
}: {
  label: string;
  items: PaymentDocument[];
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select className={inputStyle} name="versionId" required defaultValue="">
        <option value="">Seleccionar</option>
        {items.map((d) => (
          <option key={d.id} value={d.id}>
            {d.title}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PaymentSummary({
  item,
  currency,
}: {
  item: Payment;
  currency: string;
}) {
  const difference = Number(item.difference);
  return (
    <div className="grid gap-1">
      <p className="font-medium">{paymentStates[item.status]}</p>
      <p className="tabular-nums">
        {cents(item.amount)} {item.currency}
        {item.currency !== currency &&
          ` (${cents(item.equivalent)} ${currency})`}{" "}
        · {day(item.paidOn)}
      </p>
      <p className="break-words">
        {item.bank} · Operación {item.operation} · Código de seguridad{" "}
        {item.securityCode}
        {item.officialNumber && " · Planilla oficial " + item.officialNumber}
      </p>
      {difference !== 0 && (
        <p className="font-medium">
          Diferencia con el boletín: {difference > 0 ? "+" : "−"}
          {cents(String(Math.abs(difference)))} {currency}
        </p>
      )}
      {item.note && <p>Nota: {item.note}</p>}
      <a
        className="justify-self-start underline underline-offset-4"
        href={`/v1/document-versions/${item.versionId}/content?inline=1`}
        target="_blank"
        rel="noreferrer"
      >
        Ver comprobante
      </a>
    </div>
  );
}

export function PaymentForm({
  id,
  total,
  currency,
  documents,
  send,
}: {
  id: string;
  total: string;
  currency: string;
  documents: PaymentDocument[];
  send: Send;
}) {
  const receipts = documents.filter((d) =>
    receiptTypes.some((type) => type === d.status),
  );
  return (
    <details>
      <summary className="cursor-pointer font-medium">Registrar pago</summary>
      <form
        className="mt-3 grid items-end gap-3 sm:grid-cols-2"
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          send({
            path: "bulletins/" + id + "/payment",
            body: fields(event.currentTarget),
          });
        }}
      >
        <Field name="bank" label="Banco receptor" minLength={2} required />
        <Field
          name="operation"
          label="Número de operación"
          minLength={2}
          required
        />
        <Field
          name="securityCode"
          label="Código de seguridad impreso en el boletín"
          minLength={2}
          required
        />
        <Field name="paidOn" type="date" label="Fecha de pago" required />
        <Field
          name="amount"
          type="number"
          min="0.01"
          step="0.01"
          label="Importe pagado"
          defaultValue={total}
          required
        />
        <Field
          name="currency"
          label="Moneda"
          pattern="[A-Za-z]{3}"
          defaultValue={currency}
          required
        />
        <Field
          name="officialNumber"
          label="Número de planilla oficial (opcional)"
          minLength={2}
        />
        <DocumentSelect label="Comprobante bancario" items={receipts} />
        {!receipts.length && (
          <p className="sm:col-span-2">
            Carga el comprobante en{" "}
            <Link href="/app/documentos" className="underline">
              Documentos
            </Link>{" "}
            con el tipo {receiptTypes.join(" o ")}. Aparecerá aquí cuando esté
            aprobado.
          </p>
        )}
        <Button className="justify-self-start">Guardar pago</Button>
      </form>
    </details>
  );
}

export function ExitPassCard({
  item,
  caseId,
  documents,
  annotate,
  send,
}: {
  item: Pass;
  caseId: string;
  documents: PaymentDocument[];
  annotate: boolean;
  send: Send;
}) {
  return (
    <section
      aria-label={"Pase de salida " + item.number}
      className={
        "grid gap-2 rounded-lg border p-3 text-sm " +
        (item.valid
          ? "border-teal-700/30 bg-teal-50 text-teal-950"
          : "border-destructive/40")
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-semibold">Pase de salida {item.number}</h4>
          <p>
            {Number(item.used).toLocaleString("es-VE")} de{" "}
            {Number(item.quantity).toLocaleString("es-VE")} {item.uom}{" "}
            entregados · Emitido el {moment(item.issuedAt)}
          </p>
          {!item.valid && (
            <p className="font-medium text-destructive">
              Sin vigencia: hay un pago, una multa o un hallazgo por resolver.
            </p>
          )}
          {item.validation && (
            <p className="font-medium">
              Número de validación de exportación {item.validation}
            </p>
          )}
          <p>
            {item.official
              ? "Pase oficial " + item.official
              : "Pase oficial sin anotar"}
          </p>
        </div>
        <Link
          className="font-medium underline underline-offset-4"
          href={"/app/aduanas/pase/" + caseId + "/" + item.id}
        >
          Ver e imprimir
        </Link>
      </div>
      {annotate && !item.official && (
        <details>
          <summary className="cursor-pointer font-medium">
            Anotar pase oficial
          </summary>
          <form
            className="mt-3 grid items-end gap-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              send({
                path: "exit-passes/" + item.id + "/official",
                body: fields(event.currentTarget),
              });
            }}
          >
            <Field name="number" label="Número del pase oficial" required />
            <DocumentSelect label="Documento de respaldo" items={documents} />
            <Button className="justify-self-start">Guardar número</Button>
          </form>
        </details>
      )}
    </section>
  );
}

function Decision({ item, send }: { item: Payment; send: Send }) {
  const [note, setNote] = useState("");
  const pending = item.status === "por_confirmar";
  const differs = Number(item.difference) !== 0;
  const ready = note.trim().length >= 5;
  const decide = (confirm: boolean) =>
    send({
      path: "duty-payments/" + item.id + "/decision",
      body: { confirm, ...(note.trim() && { note: note.trim() }) },
    });
  if (item.mine)
    return (
      <p className="border-t pt-3">
        Registraste este pago. Otra persona debe confirmarlo.
      </p>
    );
  return (
    <div className="grid gap-3 border-t pt-3">
      <Field
        label={
          !pending
            ? "Motivo del reverso"
            : differs
              ? "Nota (obligatoria: el importe no coincide)"
              : "Nota (obligatoria para rechazar)"
        }
        value={note}
        onChange={(event) => setNote(event.target.value)}
        minLength={5}
      />
      <div className="flex flex-wrap gap-2">
        {pending && (
          <Button
            type="button"
            disabled={note.trim() ? !ready : differs}
            onClick={() => decide(true)}
          >
            Confirmar pago
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={!ready}
          onClick={() => decide(false)}
        >
          {pending ? "Rechazar" : "Registrar reverso del banco"}
        </Button>
      </div>
    </div>
  );
}
function PendingCard({
  item,
  review,
  send,
}: {
  item: Pending;
  review: boolean;
  send: Send;
}) {
  const current = item.payment;
  return (
    <article
      aria-label={"Boletín " + item.number}
      className="grid min-w-0 content-start gap-3 rounded-lg border p-4 text-sm"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold">
            Boletín {item.kind === "complementario" && "complementario "}
            {item.number}
          </h3>
          <p className="break-words text-muted-foreground">
            {item.case} · DUA {item.declaration} · B/L {item.bill}
          </p>
        </div>
        <strong className="tabular-nums">
          {cents(item.total)} {item.currency}
        </strong>
      </header>
      {current ? (
        <PaymentSummary item={current} currency={item.currency} />
      ) : (
        <p>Esperando el pago del agente aduanal.</p>
      )}
      {review && current && current.status !== "rechazado" && (
        <Decision item={current} send={send} />
      )}
    </article>
  );
}

const filters = {
  por_confirmar: "Por confirmar",
  sin_pago: "Sin pago",
  confirmado: "Pagados",
};
const filterKeys = Object.keys(filters) as (keyof typeof filters)[];
const stateOf = (item: Pending) =>
  !item.payment || item.payment.status === "rechazado"
    ? "sin_pago"
    : item.payment.status;
// Bandeja de conciliación con el banco. Con un expediente, muestra solo los suyos.
export function BulletinPayments({ caseId }: { caseId?: string }) {
  const { profile, scope } = usePurchasingScope();
  const client = useQueryClient();
  const [filter, setFilter] = useState<keyof typeof filters>("por_confirmar");
  const query = useQuery({
    queryKey: [...scope, "customs", "bulletins"],
    queryFn: ({ signal }) =>
      api("/v1/customs/bulletins", { schema: bulletinList, signal }),
    staleTime: 0,
  });
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body: object }) =>
      api(`/v1/customs/${path}`, { method: "POST", body, schema: saved }),
    onSettled: () => client.invalidateQueries({ queryKey: scope }),
  });
  const review =
    profile.permissions.includes("fiscal.evidence.review") &&
    profile.memberships.some(
      (m) =>
        m.organizationId === profile.active?.organizationId && m.kind === "agd",
    );
  if (!query.data)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando boletines…</p>
    );
  const all = query.data.bulletins;
  const items = all.filter((x) =>
    caseId ? x.caseId === caseId : stateOf(x) === filter,
  );
  return (
    <section className="grid min-w-0 content-start gap-4 rounded-xl border bg-card p-4">
      <div>
        <h2 className="font-semibold">Pago de boletines</h2>
        <p className="text-sm text-muted-foreground">
          Compara el comprobante con la cuenta del banco receptor. Al confirmar
          el último pago de una DUA se emite su pase de salida.
        </p>
      </div>
      {!caseId && (
        <div
          role="group"
          aria-label="Filtrar boletines"
          className="flex flex-wrap gap-2"
        >
          {filterKeys.map((key) => (
            <Button
              key={key}
              size="sm"
              variant={filter === key ? "default" : "outline"}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {filters[key]} ({all.filter((x) => stateOf(x) === key).length})
            </Button>
          ))}
        </div>
      )}
      <FormError error={action.error ? statusText(action.error) : ""} />
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Decisión guardada.
        </p>
      )}
      {!items.length && <p className="text-sm">No hay boletines aquí.</p>}
      <fieldset
        disabled={action.isPending}
        className="grid min-w-0 gap-3 xl:grid-cols-2"
      >
        {items.map((item) => (
          <PendingCard
            key={item.id + (item.payment?.status ?? "")}
            item={item}
            review={review}
            send={(command) => action.mutate(command)}
          />
        ))}
      </fieldset>
    </section>
  );
}
