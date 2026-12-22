"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import type { z } from "zod";
import {
  dossierSets,
  fineLetters,
  type act,
  type bulletin,
  type fine,
  type pendingFine,
} from "@repo/contracts/customs/recognition";
import type { assignment } from "@repo/contracts/customs/selectivity";
import { Button } from "@repo/ui/components/button";
import { Field, inputStyle } from "@/components/forms/fields";
import { amount as cents, day, moment } from "./format";
import { PaymentForm, PaymentSummary, type PaymentDocument } from "./payments";

type Assignment = z.output<typeof assignment>;
type Act = z.output<typeof act>;
type Fine = z.output<typeof fine>;
type Pending = z.output<typeof pendingFine>;
type Bulletin = z.output<typeof bulletin>;
type Send = (command: { path: string; body: object }) => void;
type Line = Assignment["lines"][number];

const plain = (value: string) => Number(value).toLocaleString("es-VE");
export function ConfrontationState({
  item,
}: {
  item: Pick<
    Assignment,
    "confrontDue" | "confrontedAt" | "inspectOn" | "releasedAt"
  >;
}) {
  if (!item.confrontDue) return null;
  const late = item.confrontedAt && item.confrontedAt > item.confrontDue;
  return (
    <p className="text-sm">
      {item.confrontedAt
        ? "Expediente físico consignado el " +
          moment(item.confrontedAt) +
          (late ? " · fuera de plazo" : "")
        : "El agente debe consignar el expediente físico antes del " +
          moment(item.confrontDue)}
      {item.inspectOn &&
        !item.releasedAt &&
        " · Reconocimiento físico: " + day(item.inspectOn)}
    </p>
  );
}
export function ConfrontationForm({
  id,
  mode,
  send,
}: {
  id: string;
  mode: keyof typeof dossierSets;
  send: Send;
}) {
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        send({
          path: "selectivity/" + id + "/confrontation",
          body: Object.fromEntries(new FormData(event.currentTarget)),
        });
      }}
    >
      <Field
        name="sets"
        label={"Juegos del expediente (mínimo " + dossierSets[mode] + ")"}
        type="number"
        min={dossierSets[mode]}
        max="20"
        required
        defaultValue={dossierSets[mode]}
      />
      <Button>Consignar expediente físico</Button>
    </form>
  );
}

const amounts = [
  ["fob", "FOB"],
  ["freight", "Flete"],
  ["insurance", "Seguro"],
] as const;
function LineFields({ prefix, from }: { prefix: string; from?: Line }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field
        name={prefix + "description"}
        label="Descripción"
        required
        defaultValue={from?.description}
      />
      <Field
        name={prefix + "tariff"}
        label="Código arancelario"
        pattern="[0-9]{8,10}"
        inputMode="numeric"
        required
        defaultValue={from?.tariff}
      />
      <Field
        name={prefix + "quantity"}
        label="Cantidad"
        type="number"
        min="0.0001"
        step="0.0001"
        required
        defaultValue={from && Number(from.quantity)}
      />
      <Field
        name={prefix + "uom"}
        label="Unidad"
        required
        defaultValue={from?.uom}
      />
      <Field
        name={prefix + "weight"}
        label="Peso (kg)"
        type="number"
        min="0.0001"
        step="0.0001"
        required
        defaultValue={from && Number(from.weight)}
      />
      {amounts.map(([key, label]) => (
        <Field
          key={key}
          name={prefix + key}
          label={label}
          type="number"
          min="0"
          step="0.01"
          required
          defaultValue={from?.[key]}
        />
      ))}
    </div>
  );
}
type Row = { key: string; from?: Line };
export function ActForm({ item, send }: { item: Assignment; send: Send }) {
  const [result, setResult] = useState("conforme");
  const [missing, setMissing] = useState<string[]>([]);
  const [extra, setExtra] = useState(0);
  const wrong = result === "no_conforme";
  const rows: Row[] = [
    ...item.lines.map((from) => ({ key: "p" + from.line, from })),
    ...Array.from({ length: extra }, (_, i) => ({ key: "n" + i })),
  ];
  const kept = rows.filter((row) => !missing.includes(row.key));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim();
    send({
      path: "selectivity/" + item.id + "/act",
      body: {
        result,
        findings: text("findings"),
        ...(wrong && {
          falseData: data.has("falseData"),
          packages: text("packages"),
          origin: text("origin"),
          lines: kept.map(({ key, from }) => ({
            ...(from && { declared: from.line }),
            ...Object.fromEntries(
              [
                "description",
                "tariff",
                "quantity",
                "uom",
                "weight",
                "fob",
                "freight",
                "insurance",
              ].map((name) => [name, text(key + "." + name)]),
            ),
          })),
        }),
      },
    });
  }
  return (
    <form
      aria-label="Acta de reconocimiento"
      className="grid gap-4 border-t pt-4"
      onSubmit={submit}
    >
      <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <legend className="mb-2 font-semibold">Acta de reconocimiento</legend>
        {[
          ["conforme", "Conforme con lo declarado"],
          ["no_conforme", "No conforme, corregir la DUA"],
        ].map(([value, label]) => (
          <label key={value} className="flex items-center gap-2">
            <input
              type="radio"
              name="result"
              value={value}
              checked={result === value}
              onChange={() => setResult(value!)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {wrong && (
        <>
          <p className="text-sm text-muted-foreground">
            Escribe lo que verificaste. La DUA declarada se conserva; el sistema
            recalcula los tributos y propone las multas a Jurídico.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              name="packages"
              label="Bultos verificados"
              type="number"
              min="0.0001"
              step="0.0001"
              required
              defaultValue={Number(item.packages)}
            />
            <Field
              name="origin"
              label="País de origen verificado (dos letras)"
              pattern="[A-Za-z]{2}"
              required
              defaultValue={item.origin}
            />
          </div>
          {rows.map(({ key, from }) => {
            const gone = missing.includes(key);
            return (
              <fieldset key={key} className="grid gap-3 rounded-lg border p-3">
                <legend className="px-1 text-sm font-semibold">
                  {from
                    ? "Partida " + from.line
                    : "Mercancía no declarada " + (Number(key.slice(1)) + 1)}
                </legend>
                {from && item.lines.length > 1 && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={gone}
                      onChange={() =>
                        setMissing(
                          gone
                            ? missing.filter((x) => x !== key)
                            : [...missing, key],
                        )
                      }
                    />
                    No se encontró esta mercancía
                  </label>
                )}
                {!gone && <LineFields prefix={key + "."} from={from} />}
              </fieldset>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setExtra(extra + 1)}
            >
              Añadir mercancía no declarada
            </Button>
            {extra > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setExtra(extra - 1)}
              >
                Quitar la última
              </Button>
            )}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="falseData" className="mt-1" />
            Los datos declarados son falsos (art. 120, literal e). Sustituye a
            las multas por clasificación, valor y peso.
          </label>
        </>
      )}
      <Field
        name="findings"
        label={
          item.channel === "amarillo"
            ? "Resultado de la revisión de documentos"
            : "Resultado de la revisión de documentos y carga"
        }
        minLength={5}
        required
      />
      <Button
        className="justify-self-start"
        disabled={wrong && kept.length === 0}
      >
        {wrong ? "Levantar acta no conforme" : "Conforme, pasar a verde"}
      </Button>
    </form>
  );
}

export const fineStates = {
  propuesta: "Por decidir",
  emitida: "Emitida",
  desestimada: "Desestimada",
};
function fineAmount(item: Fine) {
  if (item.amount) return cents(item.amount) + " " + item.currency;
  return item.unitsMin === item.unitsMax
    ? item.unitsMin + " U.T."
    : `De ${item.unitsMin} a ${item.unitsMax} U.T.`;
}
// Explica de dónde sale el monto, sin repetir la fórmula legal completa.
function fineReason(item: Fine) {
  const base = cents(item.base) + " " + item.currency;
  if (item.unitsMin !== null)
    return item.letter === "f"
      ? "Cinco unidades tributarias"
      : "El dato verificado es inferior al declarado";
  if (item.letter === "b" && Number(item.amount) === Number(item.base))
    return "Diferencia entre el valor declarado y el verificado";
  if (item.letter === "d")
    return (
      "Triple de los gravámenes (" +
      base +
      ")" +
      (item.restricted
        ? ", más el valor en aduana por tener restricciones"
        : "")
    );
  if (item.restricted && Number(item.amount) !== 2 * Number(item.base))
    return "Valor en aduana, por tener restricciones";
  return "Doble de la diferencia de tributos (" + base + ")";
}
export function FineSummary({ item }: { item: Fine }) {
  return (
    <div className="grid gap-1 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong>
          {fineLetters[item.letter]}
          {item.line !== null && " · partida " + item.line}
        </strong>
        <span className="font-semibold tabular-nums">{fineAmount(item)}</span>
      </div>
      <p className="text-muted-foreground">
        Art. 120, literal {item.letter} · {fineReason(item)}
        {item.units && item.unitValue
          ? ` · ${item.units} U.T. de ${cents(item.unitValue)} ${item.unitCurrency}`
          : ""}
      </p>
      <p>
        {fineStates[item.status]}
        {item.number && " · " + item.number}
        {item.note && " · " + item.note}
      </p>
    </div>
  );
}
export function FineCard({
  item,
  decide,
  send,
}: {
  item: Pending;
  decide: boolean;
  send: Send;
}) {
  const range = item.unitsMin !== null && item.unitsMin !== item.unitsMax;
  return (
    <article
      aria-label={"Multa de " + item.declaration}
      className="grid min-w-0 gap-3 rounded-lg border p-4"
    >
      <header>
        <h3 className="font-semibold">{item.declaration}</h3>
        <p className="text-sm break-words text-muted-foreground">
          {item.case} · B/L {item.bill} · {item.consignee}
          {item.act && " · Acta " + item.act}
        </p>
      </header>
      <FineSummary item={item} />
      {item.findings && <p className="text-sm">Hallazgo: {item.findings}</p>}
      {decide && item.status === "propuesta" && (
        <form
          className="grid gap-3 border-t pt-3"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const { submitter } = event.nativeEvent as SubmitEvent;
            const issue = submitter?.getAttribute("value") === "emitir";
            const note = String(data.get("note") ?? "").trim();
            send({
              path: "fines/" + item.id + "/decision",
              body: {
                issue,
                ...(note && { note }),
                ...(issue && range && { units: data.get("units") }),
              },
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Field
              name="note"
              label="Motivo (obligatorio para desestimar)"
              minLength={5}
            />
            {range && (
              <label className="grid gap-1.5 text-sm font-medium">
                Unidades tributarias
                <select name="units" className={inputStyle}>
                  {Array.from(
                    { length: item.unitsMax! - item.unitsMin! + 1 },
                    (_, i) => item.unitsMin! + i,
                  ).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button value="emitir">Emitir multa</Button>
            <Button value="desestimar" variant="outline">
              Desestimar
            </Button>
          </div>
        </form>
      )}
    </article>
  );
}

export function ActSummary({ item }: { item: Act }) {
  const wrong = item.result === "no_conforme";
  return (
    <section
      aria-label="Acta de reconocimiento"
      className="grid gap-2 rounded-lg border p-3 text-sm"
    >
      <h4 className="font-semibold">
        Acta {item.number} · {wrong ? "no conforme" : "conforme"}
      </h4>
      <p>{item.findings}</p>
      <p className="text-muted-foreground">
        {item.by} · {moment(item.at)}
        {item.falseData && " · datos declarados falsos"}
      </p>
      {wrong && (
        <details>
          <summary className="cursor-pointer font-medium">
            Ver datos corregidos
          </summary>
          <p className="mt-2">
            {plain(item.packages)} bultos · origen {item.origin}
          </p>
          <ul className="mt-1 divide-y">
            {item.lines.map((line) => (
              <li key={line.line} className="py-2">
                <strong>{line.description}</strong> · {line.tariff} ·{" "}
                {plain(line.quantity)} {line.uom} · {plain(line.weight)} kg ·
                FOB {cents(line.fob)}
                {line.declared === null && " · no declarada"}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
export function Fines({ items }: { items: Fine[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="Multas" className="grid gap-3 rounded-lg border p-3">
      <h4 className="text-sm font-semibold">Multas</h4>
      {items.some((x) => x.status === "propuesta") && (
        <p className="text-sm">
          Jurídico debe decidirlas antes de emitir el boletín.
        </p>
      )}
      {items.map((item) => (
        <FineSummary key={item.id} item={item} />
      ))}
    </section>
  );
}
export function Bulletins({
  items,
  caseId,
  pay,
  documents,
  send,
}: {
  items: Bulletin[];
  caseId: string;
  pay: boolean;
  documents: PaymentDocument[];
  send: Send;
}) {
  return items.map((item) => (
    <section
      key={item.id}
      aria-label={"Boletín " + item.number}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-700/30 bg-teal-50 p-3 text-sm text-teal-950"
    >
      <div>
        <h4 className="font-semibold">
          Boletín {item.kind === "complementario" && "complementario "}
          {item.number}
        </h4>
        <p className="tabular-nums">
          Total {cents(item.total)} {item.currency}
          {Number(item.fines) > 0 &&
            " · incluye multas por " + cents(item.fines)}
        </p>
      </div>
      <Link
        className="font-medium underline underline-offset-4"
        href={"/app/aduanas/boletin/" + caseId + "/" + item.id}
      >
        Ver e imprimir
      </Link>
      <div className="grid w-full gap-3 border-t border-current/20 pt-3">
        {item.payment ? (
          <PaymentSummary item={item.payment} currency={item.currency} />
        ) : (
          <p>Falta pagarlo en un banco receptor.</p>
        )}
        {pay && (!item.payment || item.payment.status === "rechazado") && (
          <PaymentForm
            id={item.id}
            total={item.total}
            currency={item.currency}
            documents={documents}
            send={send}
          />
        )}
      </div>
    </section>
  ));
}
