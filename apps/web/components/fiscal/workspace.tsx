"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { workspace, type run, saved } from "@repo/contracts/fiscal/records";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { BulletinPayments } from "@/components/customs/payments";
import { api } from "@/lib/api/client";
import { TariffEditions } from "./tariff-editions";

type Data = z.output<typeof workspace>;
type Rule = Data["rules"][number];
type Run = z.output<typeof run>;
type Choice = { id: string; title: string };
type Command = { path: string; body: object; form?: HTMLFormElement };
type Send = (command: Command) => void;
const panel = "grid min-w-0 content-start gap-4 rounded-xl border bg-card p-4";
const grid = "grid items-end gap-3 sm:grid-cols-2";
const formulaNames: Record<string, string> = {
  cif: "CIF",
  fijo: "Monto fijo",
  cif_mas_arancel: "CIF + arancel",
  cif_mas_arancel_y_tasa: "CIF + arancel + tasa",
};
const concepts: Record<string, string> = {
  arancel: "Arancel",
  tasa: "Tasa",
  iva: "IVA",
  unidad_tributaria: "Unidad tributaria",
};
const conditionNames = {
  desconocido: "Sin DUA validada",
  no_cumple: "Falta pagar o resolver",
  cumple: "Pagado",
  no_aplica: "Sin tributos que pagar",
};
const kinds: Record<string, string> = {
  comprobante_tributo: "Comprobante de tributo",
  acuse: "Acuse",
};
const options = (names: Record<string, string>) =>
  Object.entries(names).map(([id, title]) => ({ id, title }));
function money(value: string) {
  const [whole, decimal] = value.split(".");
  return (
    BigInt(whole!).toLocaleString("es-VE") +
    "," +
    (decimal ?? "").padEnd(2, "0")
  );
}
function ruleLabel(r: Rule) {
  return (
    r.code +
    " v" +
    r.version +
    " · " +
    r.name +
    " · " +
    (r.fixed ? money(r.fixed) + " " + r.currency : r.rate + " %") +
    " · " +
    formulaNames[r.formula]
  );
}
function Select({
  name,
  label,
  items,
  optional = false,
  change,
}: {
  name: string;
  label: string;
  items: Choice[];
  optional?: boolean;
  change?: (key: string) => void;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-sm font-medium">
      {label}
      <select
        className={inputStyle}
        name={name}
        required={!optional}
        defaultValue=""
        onChange={(e) => change?.(e.target.value)}
      >
        <option value="">{optional ? "Sin aplicar" : "Seleccionar"}</option>
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title}
          </option>
        ))}
      </select>
    </label>
  );
}
function FileLink({
  id,
  label = "Consultar evidencia",
}: {
  id: string;
  label?: string;
}) {
  return (
    <a
      className="text-sm underline"
      target="_blank"
      rel="noreferrer"
      href={`/v1/document-versions/${id}/content?inline=1`}
    >
      {label}
    </a>
  );
}
function Form({
  path,
  send,
  label,
  extra,
  children,
}: {
  path: string;
  send: Send;
  label: string;
  extra?: object;
  children?: ReactNode;
}) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      ...Object.fromEntries([...fields].filter(([, v]) => v !== "")),
      ...extra,
    };
    send({ path, body, form: e.currentTarget });
  }
  return (
    <form className={grid} onSubmit={submit}>
      {children}
      <Button type="submit" className="justify-self-start">
        {label}
      </Button>
    </form>
  );
}
function Review({ path, send }: { path: string; send: Send }) {
  return (
    <div className="grid gap-2">
      <Button
        type="button"
        size="sm"
        className="justify-self-start"
        onClick={() => send({ path, body: { approve: true } })}
      >
        Dar conformidad
      </Button>
      <details>
        <summary className="cursor-pointer text-sm">Observar registro</summary>
        <Form
          path={path}
          label="Guardar observación"
          extra={{ approve: false }}
          send={send}
        >
          <Field name="note" label="Motivo" required minLength={5} />
        </Form>
      </details>
    </div>
  );
}
function Rules({
  items,
  draft,
  approve,
  send,
}: {
  items: Rule[];
  draft: boolean;
  approve: boolean;
  send: Send;
}) {
  const [formula, setFormula] = useState("");
  const [concept, setConcept] = useState("");
  return (
    <section className={panel}>
      <h2 className="font-semibold">Reglas tributarias</h2>
      {draft && (
        <details>
          <summary className="mb-3 cursor-pointer font-medium">
            Nueva versión de regla
          </summary>
          <Form path="rules" send={send} label="Guardar borrador">
            <Field name="code" label="Código de regla" required />
            <Field name="name" label="Nombre" required />
            <Select
              name="concept"
              label="Concepto tributario"
              items={options(concepts).filter((x) => x.id !== "arancel")}
              change={(v) => {
                setConcept(v);
                setFormula("");
              }}
            />
            <Select
              key={concept}
              name="formula"
              label="Base de cálculo"
              change={setFormula}
              items={options(formulaNames).filter(
                (x) =>
                  concept === "iva" ||
                  x.id === "fijo" ||
                  (x.id === "cif" && concept !== "unidad_tributaria"),
              )}
            />
            {formula === "fijo" ? (
              <>
                <Field
                  name="fixed"
                  label="Monto fijo"
                  required
                  type="number"
                  min="0"
                  step="0.01"
                />
                <Field
                  name="currency"
                  label="Moneda"
                  required
                  pattern="[a-zA-Z]{3}"
                />
              </>
            ) : (
              <Field
                name="rate"
                label="Porcentaje"
                type="number"
                min="0"
                max="999.999999"
                step="0.000001"
                required
              />
            )}
            <Field name="source" label="Fuente legal" minLength={5} required />
            <Field name="from" label="Vigencia desde" type="date" required />
            <Field name="until" label="Vigencia hasta" type="date" />
          </Form>
        </details>
      )}
      {!items.length && <p className="text-sm">Sin reglas registradas.</p>}
      {items.map((r) => (
        <article className="grid gap-2 border-t pt-3 text-sm" key={r.id}>
          <strong>{ruleLabel(r)}</strong>
          <p>
            {concepts[r.concept]} · {r.status} · {r.from} al{" "}
            {r.until ?? "fin de vigencia abierto"}
          </p>
          <p>{r.source}</p>
          {approve && r.status === "borrador" && (
            <Button
              className="justify-self-start"
              onClick={() =>
                send({ path: "rules/" + r.id + "/approve", body: {} })
              }
            >
              Aprobar regla
            </Button>
          )}
        </article>
      ))}
    </section>
  );
}
function Assessment({ item }: { item: Run }) {
  return (
    <article className={panel}>
      <strong className="text-sm">
        {item.code} · {item.on}
      </strong>
      <p className="text-sm">
        CIF {money(item.cif)} {item.currency}
      </p>
      {item.lines.map((l, i) => (
        <div
          key={i}
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm"
        >
          <div>
            <strong>
              {concepts[l.concept]} · {l.code}
              {l.version && " v" + l.version}
            </strong>
            <p className="text-muted-foreground">
              {l.rate ? money(l.base) + " × " + l.rate + " %" : "Monto fijo"}
            </p>
          </div>
          <span>{money(l.amount)}</span>
        </div>
      ))}
      <p className="text-right text-lg font-semibold">
        Total {money(item.total)} {item.currency}
      </p>
    </article>
  );
}
function EvidenceForm({
  send,
  data,
  obligationId,
}: {
  send: Send;
  data: Data;
  obligationId: string;
}) {
  const [kind, setKind] = useState("");
  const types =
    kind === "acuse"
      ? [
          "AGD-SEN-DOC-INF-013",
          "AGD-SEN-DOC-INF-014",
          "AGD-SEN-DOC-INF-015",
          "AGD-SID-DOC-INF-012",
        ]
      : ["AGD-SEN-DOC-INF-008", "AGD-SID-DOC-INF-016"];
  const docs = data.documents.filter((d) => types.includes(d.type));
  return (
    <details>
      <summary className="mb-3 cursor-pointer font-medium">
        Registrar evidencia fiscal
      </summary>
      <Form
        path="evidence"
        label="Guardar evidencia"
        send={send}
        extra={{ obligationId }}
      >
        <Select
          name="kind"
          label="Tipo de evidencia"
          change={setKind}
          items={options(kinds)}
        />
        <Field name="reference" label="Referencia oficial" required />
        <Field name="issuedOn" label="Fecha de emisión" type="date" required />
        {kind && kind !== "acuse" && (
          <>
            <Field
              name="amount"
              type="number"
              label="Importe"
              required
              min="0.01"
              step="0.01"
            />
            <Field
              name="currency"
              label="Moneda"
              required
              pattern="[A-Za-z]{3}"
            />
          </>
        )}
        {kind && (
          <>
            <Select name="versionId" label="Documento aprobado" items={docs} />
            {!docs.length && (
              <p className="text-sm">
                Carga y revisa un documento de tipo {types.join(" o ")} en
                Documentos.
              </p>
            )}
          </>
        )}
      </Form>
    </details>
  );
}
function EvidenceList({
  items,
  send,
  review,
}: {
  items: Data["evidence"];
  send: Send;
  review: boolean;
}) {
  return (
    <>
      {items.map((e) => (
        <article key={e.id} className="grid gap-2 border-t pt-3 text-sm">
          <strong>
            {kinds[e.kind]} · {e.reference}
          </strong>
          <p>
            {e.issuedOn} · {e.status}{" "}
            {e.amount && " · " + money(e.amount) + " " + e.currency}
          </p>
          {e.note && <p>{e.note}</p>}
          <FileLink id={e.versionId} />
          {review && e.status === "pendiente" && (
            <Review path={"evidence/" + e.id + "/review"} send={send} />
          )}
          {review && e.status !== "revocada" && (
            <details>
              <summary className="cursor-pointer">Revocar evidencia</summary>
              <Form
                path={"evidence/" + e.id + "/revoke"}
                send={send}
                label="Confirmar revocación"
              >
                <Field
                  name="reason"
                  label="Justificación"
                  minLength={5}
                  required
                />
              </Form>
            </details>
          )}
        </article>
      ))}
    </>
  );
}
function Calendar({
  data,
  send,
  record,
  review,
}: {
  data: Data;
  send: Send;
  record: boolean;
  review: boolean;
}) {
  return (
    <section className={panel}>
      <h2 className="font-semibold">Calendario de obligaciones</h2>
      {record && (
        <Form path="obligations" send={send} label="Crear obligación">
          <Field name="code" label="Código" required />
          <Field name="concept" label="Concepto" required />
          <Field name="from" type="date" label="Período desde" required />
          <Field name="until" type="date" label="Período hasta" required />
          <Field name="due" type="date" label="Fecha límite" required />
        </Form>
      )}
      {!data.obligations.length && <p>Sin obligaciones registradas.</p>}
      {data.obligations.map((o) => (
        <article key={o.id} className={panel}>
          <strong>
            {o.code} · {o.title}
          </strong>
          <p className="text-sm">
            {o.period} · Vence {o.due} · {o.status}
          </p>
          {record && o.status !== "cerrada" && (
            <EvidenceForm data={data} send={send} obligationId={o.id} />
          )}
          <EvidenceList
            items={data.evidence.filter((e) => e.obligationId === o.id)}
            send={send}
            review={review}
          />
          {review && o.status === "documentada" && (
            <Button
              onClick={() =>
                send({ path: "obligations/" + o.id + "/close", body: {} })
              }
            >
              Cerrar obligación
            </Button>
          )}
        </article>
      ))}
    </section>
  );
}
function Requests({ data, send }: { data: Data; send: Send }) {
  const documents = data.documents.filter(
    (d) => d.type === "AGD-SEN-DOC-INF-016",
  );
  return (
    <section className={panel}>
      <h2 className="font-semibold">Requerimientos de la autoridad</h2>
      <Form
        send={send}
        label="Registrar requerimiento"
        path="authority-requests"
      >
        <Field name="reference" label="Referencia" required />
        <Field name="subject" label="Asunto" required />
        <Field name="received" label="Recepción" type="date" required />
        <Field name="due" label="Plazo de respuesta" type="date" required />
        <Select
          items={documents}
          label="Requerimiento aprobado"
          name="versionId"
        />
      </Form>
      {!documents.length && (
        <p className="text-sm">
          Utiliza el tipo documental AGD-SEN-DOC-INF-016 para el requerimiento y
          la respuesta.
        </p>
      )}
      {data.requests.map((r) => (
        <article key={r.id} className={panel}>
          <strong>
            {r.code} · {r.title}
          </strong>
          <p>
            {r.status} · Plazo {r.due}
          </p>
          {r.versionId && (
            <FileLink id={r.versionId} label="Ver requerimiento" />
          )}
          {r.responseId && <FileLink id={r.responseId} label="Ver respuesta" />}
          {r.status !== "cerrado" && (
            <Form
              path={"authority-requests/" + r.id + "/respond"}
              send={send}
              label="Adjuntar respuesta"
            >
              <Select
                name="versionId"
                label="Respuesta"
                items={documents.filter((d) => d.id !== r.versionId)}
              />
            </Form>
          )}
          {r.status === "respondido" && (
            <Button
              onClick={() =>
                send({
                  path: "authority-requests/" + r.id + "/close",
                  body: {},
                })
              }
            >
              Cerrar requerimiento
            </Button>
          )}
        </article>
      ))}
    </section>
  );
}
export function FiscalWorkspace({
  caseId,
  legal = false,
}: {
  caseId?: string;
  legal?: boolean;
}) {
  const { profile, scope } = usePurchasingScope();
  const can = (p: string) => profile.permissions.includes("fiscal." + p);
  const internal = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  const review = internal && can("evidence.review");
  const record = can("evidence.record");
  const key = [...scope, "fiscal"];
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    enabled: can("record.read"),
    staleTime: 0,
    queryFn: ({ signal }) =>
      api("/v1/fiscal/workspace", {
        schema: workspace,
        signal,
      }),
  });
  const [selection, setSelection] = useState("");
  const [tab, setTab] = useState(legal ? "Requerimientos" : "Expedientes");
  const action = useMutation({
    mutationFn: ({ path, body }: Command) =>
      api(`/v1/fiscal/${path}`, { method: "POST", body, schema: saved }),
    onSuccess: async (_, command) => {
      command.form?.reset();
      await client.invalidateQueries({ queryKey: key });
    },
  });
  if (!can("record.read")) return null;
  const data = query.data;
  if (!data)
    return query.error ? (
      <FormError error={statusText(query.error)} />
    ) : (
      <p>Cargando datos fiscales…</p>
    );
  const current =
    data.cases.find((c) => c.id === (caseId ?? selection)) ??
    (!caseId ? data.cases[0] : undefined);
  const runs = data.runs.filter((r) => r.caseId === current?.id);
  const send: Send = (command) => action.mutate(command);
  const menus = ["Expedientes", "Pagos"];
  if (internal && (can("rule.draft") || can("rule.approve")))
    menus.push("Arancel", "Reglas");
  if (internal && !profile.active?.recintoId && (record || review))
    menus.push("Obligaciones");
  if (internal && can("rule.approve")) menus.push("Requerimientos");
  return (
    <fieldset className="grid min-w-0 gap-4" disabled={action.isPending}>
      {!caseId && (
        <>
          <ModuleTitle>Cumplimiento fiscal</ModuleTitle>
          <nav aria-label="Gestión fiscal" className="flex flex-wrap gap-2">
            {menus.map((t) => (
              <Button
                key={t}
                variant={t === tab ? "default" : "outline"}
                aria-pressed={t === tab}
                onClick={() => {
                  setTab(t);
                  action.reset();
                }}
              >
                {t}
              </Button>
            ))}
          </nav>
        </>
      )}
      {action.error && <FormError error={statusText(action.error)} />}
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Registro guardado.
        </p>
      )}
      {tab === "Pagos" && <BulletinPayments />}
      {tab === "Arancel" && (
        <TariffEditions
          draft={can("rule.draft")}
          approve={can("rule.approve")}
        />
      )}
      {tab === "Reglas" && (
        <Rules
          items={data.rules}
          draft={can("rule.draft")}
          approve={can("rule.approve")}
          send={send}
        />
      )}
      {tab === "Obligaciones" && (
        <Calendar data={data} send={send} record={record} review={review} />
      )}
      {tab === "Requerimientos" && <Requests data={data} send={send} />}
      {tab === "Expedientes" && (
        <>
          {!caseId && !!data.cases.length && (
            <label className="grid gap-1 text-sm font-medium">
              Expediente aduanero
              <select
                className={inputStyle}
                value={current?.id ?? ""}
                onChange={(e) => {
                  setSelection(e.target.value);
                  action.reset();
                }}
              >
                {data.cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!current ? (
            <p>Sin expedientes disponibles.</p>
          ) : (
            <div key={current.id} className="grid min-w-0 gap-4">
              <p className={panel + " font-semibold"}>
                Condición fiscal · {conditionNames[current.condition]}
              </p>
              <section className={panel}>
                <h2 className="font-semibold">Tributos de la DUA</h2>
                <p className="rounded-md bg-muted p-3 text-sm">
                  <strong>Control interno, sin validez oficial.</strong> Se
                  calculan solos al validar la DUA, con las reglas vigentes.
                </p>
                {!runs.length && (
                  <p className="text-sm">Ninguna DUA validada todavía.</p>
                )}
                {runs.map((r) => (
                  <Assessment key={r.id} item={r} />
                ))}
              </section>
              <BulletinPayments caseId={current.id} />
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}
