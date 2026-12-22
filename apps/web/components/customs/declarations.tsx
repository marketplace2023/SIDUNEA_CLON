"use client";
import { XmlButton } from "./xml-button";
import { useState, type FormEvent } from "react";
import type { z } from "zod";
import {
  daiExemptions,
  incoterms,
  type declarationRecord,
  type detail,
} from "@repo/contracts/customs/operations";
import {
  ActSummary,
  Bulletins,
  ConfrontationForm,
  ConfrontationState,
  Fines,
} from "./recognition";
import { ExitPassCard, type PaymentDocument } from "./payments";
import { amount as show, day } from "./format";
import { ChannelBadge, channelInfo, channelOptions } from "./channel";
import { Button } from "@repo/ui/components/button";
import { Field, inputStyle } from "@/components/forms/fields";

type Declared = z.output<typeof declarationRecord>;
type Detail = z.output<typeof detail>;
type Option = { id: string; title: string };
type Bill = { id: string; number: string; packages: string; weight: string };
type Run = (
  command: { path: string; body: object; form?: HTMLFormElement },
  done?: () => void,
) => void;
type Draft = {
  kind: "DAI" | "DUA";
  from?: Declared;
};
const procedures: Record<Declared["procedure"], string> = {
  importacion: "Importación",
  exportacion: "Exportación",
  transito: "Tránsito",
  deposito: "Entrada a depósito In Bond",
  nacionalizacion: "Nacionalización",
  reexportacion: "Reexportación",
  reimportacion: "Reimportación",
};
const grid = "grid items-end gap-3 sm:grid-cols-2";
const amounts = [
  ["fob", "FOB"],
  ["freight", "Flete"],
  ["insurance", "Seguro"],
] as const;
const methods = [
  "Valor de transacción",
  "Mercancías idénticas",
  "Mercancías similares",
  "Método deductivo",
  "Valor reconstruido",
  "Último recurso",
].map((title, i) => ({ id: String(i + 1), title: i + 1 + " · " + title }));
const modes = [
  { id: "maritimo", title: "Marítima" },
  { id: "aereo", title: "Aérea" },
  { id: "terrestre", title: "Terrestre" },
];
const statuses: Record<string, string> = {
  borrador: "Borrador",
  registrada: "Registrada",
  validada: "Validada",
};
const concepts: Record<string, string> = {
  arancel: "Arancel",
  tasa: "Tasa",
  iva: "IVA",
};
function Select({
  name,
  label,
  items,
  value = "",
  empty = "Seleccionar",
  optional = false,
  change,
}: {
  name: string;
  label: string;
  items: Option[];
  value?: string;
  empty?: string;
  optional?: boolean;
  change?: (value: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select
        name={name}
        className={inputStyle}
        required={!optional}
        defaultValue={value}
        onChange={(e) => change?.(e.target.value)}
      >
        <option value="">{empty}</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
          </option>
        ))}
      </select>
    </label>
  );
}
function Amounts({
  prefix = "",
  from,
}: {
  prefix?: string;
  from?: { fob: string; freight: string; insurance: string };
}) {
  return amounts.map(([key, label]) => (
    <Field
      key={key}
      label={label}
      name={prefix + key}
      type="number"
      min="0"
      step="0.01"
      required
      defaultValue={from?.[key]}
    />
  ));
}
// Convierte los campos planos del formulario en la declaración que espera la API.
function body(form: HTMLFormElement, kind: Draft["kind"]) {
  const values: Record<string, unknown> = { kind };
  const lines: Record<string, string>[] = [];
  for (const [key, raw] of new FormData(form)) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const [group, index, column] = key.split(".");
    if (group === "line" && column)
      (lines[Number(index)] ??= {})[column] = raw.trim();
    else values[key] = raw.trim();
  }
  return { ...values, lines };
}
function Editor({
  draft,
  bills,
  offices,
  direction,
  exports,
  save,
  cancel,
}: {
  draft: Draft;
  bills: Bill[];
  offices: Option[];
  direction: Detail["direction"];
  exports: Option[];
  save: (values: object) => void;
  cancel: () => void;
}) {
  const from = draft.from;
  const [count, setCount] = useState(from?.lines.length ?? 1);
  const [method, setMethod] = useState(String(from?.valuationMethod ?? 1));
  const [billId, setBillId] = useState(
    from?.blId ?? (bills.length === 1 ? bills[0]!.id : ""),
  );
  const bill = bills.find((b) => b.id === billId);
  // En un expediente de importación la DUA también puede devolver la mercancía o recibir la que regresa.
  const [procedure, setProcedure] = useState<string>(
    from && ["reexportacion", "reimportacion"].includes(from.procedure)
      ? from.procedure
      : "",
  );
  return (
    <form
      className="grid gap-4 rounded-lg border p-4"
      aria-label={"Formulario de " + draft.kind}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        save(body(event.currentTarget, draft.kind));
      }}
    >
      <header className="grid gap-1">
        <h3 className="font-semibold">
          {draft.kind === "DAI"
            ? "Declaración anticipada (DAI)"
            : "Declaración única de aduanas (DUA)"}
        </h3>
        {from?.kind === "DAI" && draft.kind === "DUA" && (
          <p className="text-sm text-muted-foreground">
            Datos copiados de la DAI {from.registry}. Los bultos, el peso y los
            códigos arancelarios deben seguir iguales.
          </p>
        )}
      </header>
      {draft.kind === "DUA" && direction === "importacion" && (
        <fieldset className={grid}>
          <legend className="mb-2 text-sm font-semibold">
            Destino de la mercancía
          </legend>
          <Select
            name="procedure"
            label="Régimen de la DUA"
            items={[
              { id: "reexportacion", title: "Reexportación directa" },
              { id: "reimportacion", title: "Reimportación" },
            ]}
            optional
            empty="Importación"
            value={procedure}
            change={setProcedure}
          />
          {procedure === "reimportacion" && (
            <Select
              name="previousId"
              label="DUA con la que se exportó"
              items={exports}
            />
          )}
          {procedure === "reimportacion" && !exports.length && (
            <p className="text-sm sm:col-span-2">
              Esta empresa no tiene DUA de exportación validadas.
            </p>
          )}
        </fieldset>
      )}
      <fieldset className={grid}>
        <legend className="mb-2 text-sm font-semibold">Transporte</legend>
        <Select
          name="blId"
          label="Conocimiento de embarque"
          items={bills.map((b) => ({ id: b.id, title: b.number }))}
          value={billId}
          change={setBillId}
        />
        <Select
          name="office"
          label="Aduana"
          items={offices}
          value={from?.office}
        />
        <Select
          name="mode"
          label="Vía de transporte"
          items={modes}
          value={from?.mode ?? "maritimo"}
        />
        <Field
          name="arrivalOn"
          label="Fecha de llegada"
          type="date"
          required
          defaultValue={from?.arrivalOn}
        />
        <Field
          key={"packages" + billId}
          name="packages"
          label="Bultos totales"
          type="number"
          min="0.0001"
          step="0.0001"
          required
          defaultValue={from?.packages ?? bill?.packages}
        />
        <Field
          key={"weight" + billId}
          name="weight"
          label="Peso bruto total (kg)"
          type="number"
          min="0.0001"
          step="0.0001"
          required
          defaultValue={from?.weight ?? bill?.weight}
        />
      </fieldset>
      <fieldset className={grid}>
        <legend className="mb-2 text-sm font-semibold">
          Factura y valor en aduana
        </legend>
        <Field
          name="invoice"
          label="Factura comercial"
          required
          defaultValue={from?.invoice}
        />
        <Field
          name="currency"
          label="Moneda"
          required
          pattern="[A-Za-z]{3}"
          placeholder="USD"
          defaultValue={from?.currency}
        />
        <Field
          name="origin"
          label="País de origen (dos letras)"
          required
          pattern="[A-Za-z]{2}"
          defaultValue={from?.origin}
        />
        <Field
          name="provenance"
          label="País de procedencia (dos letras)"
          required
          pattern="[A-Za-z]{2}"
          defaultValue={from?.provenance}
        />
        <Select
          name="incoterm"
          label="Incoterm"
          items={incoterms.map((id) => ({ id, title: id }))}
          value={from?.incoterm}
        />
        <Select
          name="valuationMethod"
          label="Método de valoración"
          items={methods}
          value={method}
          change={setMethod}
        />
        {method !== "1" && (
          <Field
            name="valuationNote"
            label="Por qué no se usa el valor de transacción"
            required
            defaultValue={from?.valuationNote ?? ""}
          />
        )}
        {draft.kind === "DUA" && direction !== "exportacion" && (
          <Select
            name="daiExemption"
            label="Mercancía sin DAI"
            items={daiExemptions.map((id) => ({
              id,
              title: id.replaceAll("_", " "),
            }))}
            optional
            empty="No, tiene DAI registrada"
            value={from?.daiExemption ?? ""}
          />
        )}
        <Amounts from={from} />
      </fieldset>
      {Array.from({ length: count }, (_, i) => {
        const prefix = "line." + i + ".";
        const line = from?.lines[i];
        return (
          <fieldset key={prefix} className={grid + " rounded-lg border p-3"}>
            <legend className="px-1 text-sm font-semibold">
              Partida {i + 1}
            </legend>
            <Field
              name={prefix + "description"}
              label="Descripción"
              required
              defaultValue={line?.description}
            />
            <Field
              name={prefix + "tariff"}
              label="Código arancelario (8 a 10 dígitos)"
              pattern="[0-9]{8,10}"
              inputMode="numeric"
              required
              defaultValue={line?.tariff}
            />
            <a
              className="self-center text-sm underline underline-offset-4"
              href="/arancel"
              target="_blank"
              rel="noreferrer"
            >
              Buscar el código en el arancel
            </a>
            <Field
              name={prefix + "quantity"}
              label="Cantidad"
              type="number"
              min="0.0001"
              step="0.0001"
              required
              defaultValue={line?.quantity}
            />
            <Field
              name={prefix + "uom"}
              label="Unidad"
              required
              placeholder="PAL"
              defaultValue={line?.uom}
            />
            <Field
              name={prefix + "weight"}
              label="Peso bruto (kg)"
              type="number"
              min="0.0001"
              step="0.0001"
              required
              defaultValue={line?.weight}
            />
            <Amounts prefix={prefix} from={line} />
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={count >= 500}
          onClick={() => setCount(count + 1)}
        >
          Agregar partida
        </Button>
        {count > 1 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setCount(count - 1)}
          >
            Quitar última partida
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button>Guardar borrador</Button>
        <Button type="button" variant="ghost" onClick={cancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
function Checks({ item }: { item: Declared }) {
  const failed = item.checks.filter((c) => !c.ok).length;
  return (
    <section className="grid gap-2" aria-label="Verificación local">
      <h4 className="text-sm font-semibold">
        Verificación local ·{" "}
        {failed ? failed + " por corregir" : "lista para registrar"}
      </h4>
      <ul className="grid gap-1.5 text-sm">
        {item.checks.map((c) => (
          <li key={c.title} className="flex min-w-0 gap-2">
            <span
              className={
                "shrink-0 font-semibold " +
                (c.ok ? "text-teal-800" : "text-destructive")
              }
            >
              {c.ok ? "✓" : "✕"}
              <span className="sr-only">
                {c.ok ? " Correcto:" : " Por corregir:"}
              </span>
            </span>
            <span className="min-w-0 break-words">
              {c.title}
              {c.detail && (
                <span className="text-muted-foreground"> · {c.detail}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Selectivity({
  item,
  mode,
  confront,
  documents,
  annotate,
  run,
}: {
  item: NonNullable<Declared["selectivity"]>;
  mode: Declared["mode"];
  confront: boolean;
  documents: Option[];
  annotate: boolean;
  run: Run;
}) {
  return (
    <section
      aria-label="Canal de selectividad"
      className="grid gap-2 rounded-lg border p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ChannelBadge channel={item.channel} />
        <span>Referencia {item.reference}</span>
      </div>
      {item.releasedAt ? (
        <p>
          {item.confrontDue
            ? "Reconocido por " + item.inspector + "."
            : channelInfo[item.channel].text}
        </p>
      ) : (
        <p>
          <strong>Liquidación retenida.</strong>{" "}
          {item.inspector
            ? "Reconocedor asignado: " + item.inspector + "."
            : "Falta asignar un reconocedor."}
        </p>
      )}
      <ConfrontationState item={item} />
      {confront && item.confrontDue && !item.confrontedAt && (
        <ConfrontationForm id={item.id} mode={mode} send={run} />
      )}
      {item.official && (
        <p>
          Canal oficial: {channelInfo[item.official].name.toLowerCase()}
          {item.official !== item.channel && " · distinto del interno"}
        </p>
      )}
      {annotate && !item.official && (
        <details>
          <summary className="cursor-pointer font-medium">
            Anotar canal oficial
          </summary>
          <form
            className={grid + " mt-3"}
            onSubmit={(event) => {
              event.preventDefault();
              run({
                path: "selectivity/" + item.id + "/official",
                body: Object.fromEntries(new FormData(event.currentTarget)),
              });
            }}
          >
            <Select
              name="channel"
              label="Canal oficial"
              items={channelOptions}
            />
            <Select
              name="versionId"
              label="Documento de respaldo"
              items={documents}
            />
            <Button className="justify-self-start">Guardar canal</Button>
          </form>
        </details>
      )}
    </section>
  );
}
function Assessment({ item }: { item: Declared }) {
  if (!item.assessment) return null;
  if (!item.assessment.lines.length)
    return (
      <p className="text-sm">
        <strong>Sin tributos que pagar.</strong>{" "}
        {item.procedure === "deposito"
          ? "Quedan en suspenso en la cuenta suspensiva del depósito."
          : item.procedure === "transito"
            ? "Quedan en suspenso, amparados por la garantía."
            : `La ${procedures[item.procedure].toLowerCase()} no los genera.`}
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-sm">
        <caption className="pb-2 text-left font-semibold">
          {item.act?.result === "no_conforme"
            ? "Tributos según el reconocimiento"
            : "Tributos calculados"}{" "}
          · {item.assessment.code}
          {item.act?.result === "no_conforme" && (
            <span className="block font-normal text-muted-foreground">
              Con lo declarado eran {show(item.assessment.declared)}{" "}
              {item.currency}
            </span>
          )}
        </caption>
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="py-1 font-medium">Concepto</th>
            <th className="py-1 font-medium">Regla</th>
            <th className="py-1 text-right font-medium">Base</th>
            <th className="py-1 text-right font-medium">Tasa</th>
            <th className="py-1 text-right font-medium">Importe</th>
          </tr>
        </thead>
        <tbody>
          {item.assessment.lines.map((line, i) => (
            <tr key={i} className="border-t tabular-nums">
              <td className="py-1.5">
                {concepts[line.concept] ?? line.concept}
              </td>
              <td className="py-1.5">{line.code}</td>
              <td className="py-1.5 text-right">{show(line.base)}</td>
              <td className="py-1.5 text-right">
                {line.rate ? Number(line.rate) + " %" : "Monto fijo"}
              </td>
              <td className="py-1.5 text-right">{show(line.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t font-semibold tabular-nums">
            <td className="py-2" colSpan={4}>
              Total
            </td>
            <td className="py-2 text-right">
              {show(item.assessment.total)} {item.currency}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
export function Declarations({
  caseId,
  data,
  bills,
  documents,
  editable,
  annotate,
  internal,
  pending,
  run,
}: {
  caseId: string;
  data: Detail;
  bills: Bill[];
  documents: PaymentDocument[];
  editable: boolean;
  annotate: boolean;
  // Solo el AGD anota el pase emitido fuera.
  internal: boolean;
  pending: boolean;
  run: Run;
}) {
  const [draft, setDraft] = useState<Draft>();
  // Las salidas de un depósito In Bond son DUA aparte de la de entrada.
  const entries = data.declarations.filter((d) => !d.exWarehouse);
  const closed = (kind: string, blId: string) =>
    entries.some(
      (d) => d.kind === kind && d.blId === blId && d.status !== "borrador",
    );
  const started = (kind: string, blId: string) =>
    entries.some((d) => d.kind === kind && d.blId === blId);
  const exporting = data.direction === "exportacion";
  const open = (kind: Draft["kind"]) =>
    bills.filter((b) => !closed(kind, b.id));
  return (
    <fieldset disabled={pending} className="grid min-w-0 gap-4">
      <p className="rounded-md bg-muted p-3 text-sm">
        <strong>Control interno, sin validez oficial.</strong> El número, los
        plazos y los tributos los genera este sistema. Cuando hagas el trámite
        real, anota aquí el número oficial para compararlos.
      </p>
      {!data.regime && (
        <p className="text-sm">
          Selecciona el régimen del expediente para poder declarar.
        </p>
      )}
      {!bills.length && (
        <p className="text-sm">
          Registra primero el conocimiento de embarque del expediente.
        </p>
      )}
      {editable && data.regime && !!bills.length && !draft && (
        <div className="flex flex-wrap gap-2">
          {(["DAI", "DUA"] as const)
            .filter((kind) => kind === "DUA" || !exporting)
            .filter((kind) => bills.some((b) => !started(kind, b.id)))
            .map((kind) => (
              <Button
                key={kind}
                type="button"
                variant={kind === "DAI" || exporting ? "default" : "outline"}
                onClick={() => setDraft({ kind })}
              >
                Nueva {kind}
              </Button>
            ))}
        </div>
      )}
      {draft && (
        <Editor
          key={draft.kind + (draft.from?.id ?? "")}
          draft={draft}
          bills={open(draft.kind)}
          offices={data.offices}
          direction={data.direction}
          exports={data.exports}
          cancel={() => setDraft(undefined)}
          save={(values) =>
            run({ path: "declarations", body: values }, () =>
              setDraft(undefined),
            )
          }
        />
      )}
      {!data.declarations.length && !draft && (
        <p className="text-sm text-muted-foreground">
          {exporting
            ? "Sin declaraciones. La DUA de exportación se registra después del Acta de Conformidad."
            : "Sin declaraciones. La DAI se transmite antes de la llegada; la DUA, después de confirmar el arribo."}
        </p>
      )}
      {data.declarations.map((d) => {
        const path = "declarations/" + d.id + "/";
        const ready = d.checks.every((c) => c.ok);
        return (
          <article
            key={d.id}
            aria-label={d.kind + " de " + d.number}
            className="grid min-w-0 gap-3 rounded-lg border p-4"
          >
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-semibold">
                  {d.kind} · {d.registry ?? "Borrador v" + d.version}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {d.kind === "DUA" && procedures[d.procedure] + " · "}
                  B/L {d.number} · Factura {d.invoice} · Aduana {d.office}
                  {d.previous && " · Descuenta de la DUA " + d.previous}
                </p>
              </div>
              <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
                {statuses[d.status] ?? d.status}
              </span>
            </header>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {[
                ["CIF", show(d.cif) + " " + d.currency],
                ["Bultos", Number(d.packages).toLocaleString("es-VE")],
                ["Peso", Number(d.weight).toLocaleString("es-VE") + " kg"],
                [
                  "Plazo",
                  d.dueOn
                    ? day(d.dueOn) + (d.late ? " · extemporánea" : "")
                    : "Sin fecha",
                ],
              ].map(([term, text]) => (
                <div key={term}>
                  <dt className="text-muted-foreground">{term}</dt>
                  <dd className="font-medium tabular-nums">{text}</dd>
                </div>
              ))}
            </dl>
            <XmlButton
              path={path.slice(0, -1)}
              label={"Descargar XML de la " + d.kind}
            />
            {(d.dai || d.daiExemption || d.official) && (
              <p className="text-sm">
                {[
                  d.dai && "DAI " + d.dai,
                  d.daiExemption &&
                    "Sin DAI por " + d.daiExemption.replaceAll("_", " "),
                  d.official && "Número oficial " + d.official,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">
                Ver partidas ({d.lines.length})
              </summary>
              <ul className="mt-2 divide-y">
                {d.lines.map((line, i) => (
                  <li key={i} className="py-2">
                    <strong>{line.description}</strong> · {line.tariff} ·{" "}
                    {Number(line.quantity)} {line.uom} · {Number(line.weight)}{" "}
                    kg · FOB {show(line.fob)}
                  </li>
                ))}
              </ul>
            </details>
            {d.status === "borrador" && <Checks item={d} />}
            {d.selectivity && (
              <Selectivity
                item={d.selectivity}
                mode={d.mode}
                confront={annotate}
                documents={documents}
                annotate={annotate}
                run={run}
              />
            )}
            {d.act && <ActSummary item={d.act} />}
            <Assessment item={d} />
            <Fines items={d.fines} />
            <Bulletins
              items={d.bulletins}
              caseId={caseId}
              pay={annotate}
              documents={documents}
              send={run}
            />
            {d.exitPass && (
              <ExitPassCard
                item={d.exitPass}
                caseId={caseId}
                documents={documents}
                annotate={annotate && internal}
                send={run}
              />
            )}
            {editable && !draft && (
              <div className="flex flex-wrap items-center gap-2">
                {d.status === "borrador" && (
                  <>
                    <Button
                      type="button"
                      disabled={!ready}
                      onClick={() => run({ path: path + "register", body: {} })}
                    >
                      Registrar {d.kind}
                    </Button>
                    {!d.exWarehouse && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setDraft({ kind: d.kind, from: d })}
                      >
                        Corregir borrador
                      </Button>
                    )}
                    <p className="text-sm text-muted-foreground">
                      Al registrar, la declaración ya no se puede cambiar.
                    </p>
                  </>
                )}
                {d.kind === "DUA" && d.status === "registrada" && (
                  <Button
                    type="button"
                    onClick={() => run({ path: path + "validate", body: {} })}
                  >
                    {["importacion", "nacionalizacion"].includes(d.procedure)
                      ? "Validar y calcular tributos"
                      : "Validar"}
                  </Button>
                )}
                {d.kind === "DAI" &&
                  d.status === "registrada" &&
                  !started("DUA", d.blId) && (
                    <Button
                      type="button"
                      onClick={() => setDraft({ kind: "DUA", from: d })}
                    >
                      Preparar DUA con estos datos
                    </Button>
                  )}
              </div>
            )}
            {annotate && d.registry && !d.official && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Anotar número oficial
                </summary>
                <form
                  className={grid + " mt-3"}
                  onSubmit={(event) => {
                    event.preventDefault();
                    run({
                      path: path + "official",
                      body: Object.fromEntries(
                        new FormData(event.currentTarget),
                      ),
                    });
                  }}
                >
                  <Field name="number" label="Número oficial" required />
                  <Select
                    name="versionId"
                    label="Documento de respaldo"
                    items={documents}
                  />
                  <Button className="justify-self-start">Guardar número</Button>
                </form>
              </details>
            )}
          </article>
        );
      })}
    </fieldset>
  );
}
