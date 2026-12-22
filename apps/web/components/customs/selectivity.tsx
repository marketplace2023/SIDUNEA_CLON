"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  criteria,
  saved,
  selectivityWorkspace,
  type Criterion,
} from "@repo/contracts/customs/selectivity";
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
import { ActForm, ConfrontationState, FineCard } from "./recognition";
import { moment } from "./format";
import { ChannelBadge, channelInfo } from "./channel";

type Data = z.output<typeof selectivityWorkspace>;
type Assignment = Data["assignments"][number];
type Matrix = NonNullable<Data["matrix"]>;
type Rule = Matrix["rules"][number];
type Command = { path: string; body: object };
type Send = (command: Command, done?: () => void) => void;
const panel = "grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5";
const codes = Object.keys(criteria) as Criterion[];
const hints = {
  digits: "4415",
  country: "CN",
  tax: "J-12345678-9",
  money: "10000",
  percent: "5",
};
const amount = (value: string) => Number(value).toLocaleString("es-VE");
function ruleText(r: Rule) {
  if (criteria[r.criterion].value === "percent")
    return "Selección al azar " + r.value + " %";
  return [
    criteria[r.criterion].label,
    r.value &&
      (criteria[r.criterion].value === "money" ? amount(r.value) : r.value),
    r.currency,
  ]
    .filter(Boolean)
    .join(" ");
}
function effect(r: Rule) {
  return [
    r.points ? "+" + r.points + " puntos" : null,
    r.minChannel && "mínimo " + channelInfo[r.minChannel].name.toLowerCase(),
  ]
    .filter(Boolean)
    .join(" · ");
}
function Reasons({ score, items }: { score: number; items: Rule[] }) {
  return (
    <div className="text-sm">
      <p className="font-medium">Riesgo {score} puntos</p>
      {items.length ? (
        <ul className="mt-1 grid gap-1 text-muted-foreground">
          {items.map((r, i) => (
            <li key={i}>
              {ruleText(r)} · {effect(r)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Ningún criterio se cumplió.</p>
      )}
    </div>
  );
}
function NoteForm({
  label,
  field,
  children,
  submit,
}: {
  label: string;
  field: string;
  children?: ReactNode;
  submit: (values: Record<string, FormDataEntryValue>) => void;
}) {
  return (
    <form
      className="grid items-end gap-3 border-t pt-3 sm:grid-cols-[1fr_auto]"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        submit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <div className="grid gap-3">
        {children}
        <Field name="note" label={field} minLength={5} required />
      </div>
      <Button>{label}</Button>
    </form>
  );
}
function Card({
  item,
  inspectors,
  manage,
  inspect,
  send,
}: {
  item: Assignment;
  inspectors: Data["inspectors"];
  manage: boolean;
  inspect: boolean;
  send: Send;
}) {
  const retained = !item.releasedAt;
  const path = "selectivity/" + item.id + "/";
  return (
    <article
      aria-label={"DUA " + item.declaration}
      className="grid min-w-0 gap-3 rounded-lg border p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{item.declaration}</h3>
          <p className="text-sm break-words text-muted-foreground">
            {item.case} · B/L {item.bill} · Referencia {item.reference}
          </p>
        </div>
        <ChannelBadge channel={item.channel} />
      </header>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {[
          ["CIF", amount(item.cif) + " " + item.currency],
          [
            "Carga",
            amount(item.packages) + " bultos · " + amount(item.weight) + " kg",
          ],
          ["Arancel", item.tariffs],
          ["Consignatario", item.consignee],
        ].map(([term, text]) => (
          <div key={term} className="min-w-0">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="font-medium break-words tabular-nums">{text}</dd>
          </div>
        ))}
      </dl>
      <Reasons score={item.score} items={item.reasons} />
      {["amarillo", "rojo"].includes(item.channel) && (
        <p className="text-sm">
          Reconocedor: <strong>{item.inspector ?? "por asignar"}</strong>
          {item.releasedAt &&
            " · Redirigido a verde el " + moment(item.releasedAt)}
        </p>
      )}
      {item.official && item.official !== item.channel && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          El canal oficial fue {channelInfo[item.official].name.toLowerCase()}.
          La matriz asignó {channelInfo[item.channel].name.toLowerCase()}.
        </p>
      )}
      {item.audit && (
        <p className="text-sm">
          Control posterior{" "}
          <strong>
            {item.audit.result === "conforme" ? "conforme" : "con hallazgos"}
          </strong>{" "}
          · {item.audit.note}
        </p>
      )}
      <ConfrontationState item={item} />
      {item.act && (
        <p className="text-sm">
          Acta {item.act.number}{" "}
          <strong>
            {item.act.result === "conforme" ? "conforme" : "no conforme"}
          </strong>{" "}
          · {item.act.findings}
        </p>
      )}
      {inspect &&
        !item.act &&
        (retained
          ? item.mine && !!item.confrontedAt
          : item.audit?.result === "hallazgo") && (
          <ActForm item={item} send={send} />
        )}
      {retained && manage && (
        <form
          className="flex flex-wrap items-end gap-3 border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            send({
              path: path + "inspector",
              body: Object.fromEntries(new FormData(event.currentTarget)),
            });
          }}
        >
          <label className="grid min-w-52 flex-1 gap-1.5 text-sm font-medium">
            Cambiar reconocedor
            <select
              name="userId"
              required
              defaultValue=""
              className={inputStyle}
            >
              <option value="">Seleccionar</option>
              {inspectors.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.pending} pendientes
                </option>
              ))}
            </select>
          </label>
          <Button variant="outline">Asignar</Button>
        </form>
      )}
      {item.channel === "azul" && !item.audit && manage && (
        <NoteForm
          label="Cerrar control"
          field="Observaciones del control posterior"
          submit={(body) => send({ path: path + "audit", body })}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Resultado
            <select name="result" className={inputStyle}>
              <option value="conforme">Conforme</option>
              <option value="hallazgo">Con hallazgos</option>
            </select>
          </label>
        </NoteForm>
      )}
    </article>
  );
}
function Scale({ item }: { item: Matrix }) {
  const steps = [
    ["verde", "0 a " + (item.blueFrom - 1)],
    ["azul", item.blueFrom + " a " + (item.yellowFrom - 1)],
    ["amarillo", item.yellowFrom + " a " + (item.redFrom - 1)],
    ["rojo", item.redFrom + " o más"],
  ] as const;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {steps.map(([channel, range]) => (
        <li key={channel} className="grid gap-2 rounded-lg border p-3 text-sm">
          <span>
            <ChannelBadge channel={channel} />
          </span>
          <strong className="tabular-nums">{range} puntos</strong>
          <span className="text-muted-foreground">
            {channelInfo[channel].text}
          </span>
        </li>
      ))}
    </ul>
  );
}
function MatrixView({ item }: { item: Matrix }) {
  return (
    <>
      <Scale item={item} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-96 text-sm">
          <thead className="text-left">
            <tr>
              <th className="p-2 font-medium">Criterio</th>
              <th className="p-2 font-medium">Efecto</th>
            </tr>
          </thead>
          <tbody>
            {item.rules.map((r, i) => (
              <tr key={i} className="border-t">
                <td className="p-2">{ruleText(r)}</td>
                <td className="p-2 tabular-nums">{effect(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">Fuente: {item.source}</p>
    </>
  );
}
type Row = {
  key: number;
  criterion: Criterion;
  value: string;
  currency: string;
  points: string;
  minChannel: string;
};
function MatrixForm({ from, send }: { from: Matrix | null; send: Send }) {
  const [rows, setRows] = useState<Row[]>(() =>
    (from?.rules ?? []).map((r, key) => ({
      key,
      criterion: r.criterion,
      value: r.value ?? "",
      currency: r.currency ?? "",
      points: String(r.points),
      minChannel: r.minChannel ?? "",
    })),
  );
  const [next, setNext] = useState(rows.length);
  const change = (key: number, patch: Partial<Row>) =>
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <form
      className="grid gap-4"
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        send({
          path: "risk-matrices",
          body: {
            ...Object.fromEntries(new FormData(event.currentTarget)),
            rules: rows.map((r) => ({
              criterion: r.criterion,
              points: r.points || "0",
              ...(criteria[r.criterion].value && { value: r.value }),
              ...(criteria[r.criterion].value === "money" && {
                currency: r.currency,
              }),
              ...(r.minChannel && { minChannel: r.minChannel }),
            })),
          },
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {(
          [
            ["blueFrom", "Azul desde", from?.blueFrom ?? 20],
            ["yellowFrom", "Amarillo desde", from?.yellowFrom ?? 50],
            ["redFrom", "Rojo desde", from?.redFrom ?? 80],
          ] as const
        ).map(([name, label, value]) => (
          <Field
            key={name}
            name={name}
            label={label + " (puntos)"}
            type="number"
            min="1"
            max="1000"
            required
            defaultValue={value}
          />
        ))}
      </div>
      <Field
        name="source"
        label="Fuente o justificación"
        minLength={5}
        required
        defaultValue={from?.source}
      />
      <h3 className="font-semibold">Criterios</h3>
      {!rows.length && (
        <p className="text-sm">Agrega al menos un criterio de riesgo.</p>
      )}
      {rows.map((r, i) => {
        const kind = criteria[r.criterion].value;
        return (
          <fieldset
            key={r.key}
            className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-2 xl:grid-cols-[2fr_1.3fr_.7fr_1fr_auto]"
          >
            <legend className="sr-only">Criterio {i + 1}</legend>
            <label className="grid min-w-0 gap-1.5 text-sm font-medium">
              Criterio
              <select
                className={inputStyle}
                value={r.criterion}
                onChange={(e) =>
                  change(r.key, {
                    criterion: e.target.value as Criterion,
                    value: "",
                    currency: "",
                  })
                }
              >
                {codes.map((code) => (
                  <option key={code} value={code}>
                    {criteria[code].label}
                  </option>
                ))}
              </select>
            </label>
            {kind ? (
              <div className="grid grid-cols-[1fr_auto] items-end gap-2">
                <Field
                  label="Dato"
                  required
                  placeholder={hints[kind]}
                  value={r.value}
                  onChange={(e) => change(r.key, { value: e.target.value })}
                />
                {kind === "money" && (
                  <div className="w-20">
                    <Field
                      label="Moneda"
                      required
                      placeholder="USD"
                      value={r.currency}
                      onChange={(e) =>
                        change(r.key, { currency: e.target.value })
                      }
                    />
                  </div>
                )}
              </div>
            ) : (
              <p className="pb-2.5 text-sm text-muted-foreground">
                No necesita dato
              </p>
            )}
            <Field
              label="Puntos"
              type="number"
              min={r.minChannel ? "0" : "1"}
              max="100"
              required
              value={r.points}
              onChange={(e) => change(r.key, { points: e.target.value })}
            />
            <label className="grid gap-1.5 text-sm font-medium">
              Canal mínimo
              <select
                className={inputStyle}
                value={r.minChannel}
                onChange={(e) => change(r.key, { minChannel: e.target.value })}
              >
                <option value="">Según puntos</option>
                {(["azul", "amarillo", "rojo"] as const).map((c) => (
                  <option key={c} value={c}>
                    {channelInfo[c].name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="outline"
              aria-label={"Quitar criterio " + (i + 1)}
              onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
            >
              Quitar
            </Button>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button
          type="button"
          variant="outline"
          disabled={rows.length >= 100}
          onClick={() => {
            setRows([
              ...rows,
              {
                key: next,
                criterion: "arancel",
                value: "",
                currency: "",
                points: "10",
                minChannel: "",
              },
            ]);
            setNext(next + 1);
          }}
        >
          Agregar criterio
        </Button>
        <Button disabled={!rows.length}>Guardar borrador</Button>
      </div>
    </form>
  );
}
export function SelectivityWorkspace({
  inspections = false,
}: {
  inspections?: boolean;
}) {
  const { profile, scope } = usePurchasingScope();
  const can = (permission: string) =>
    profile.permissions.includes("customs." + permission);
  const cache = useQueryClient();
  const key = [...scope, "selectivity"];
  const [tab, setTab] = useState(
    !inspections && can("fine.decide") ? "Multas" : "Retenidas",
  );
  const query = useQuery({
    queryKey: key,
    enabled: can("risk.read"),
    staleTime: 0,
    refetchInterval: 60000,
    queryFn: ({ signal }) =>
      api("/v1/customs/selectivity", { schema: selectivityWorkspace, signal }),
  });
  const action = useMutation({
    mutationFn: ({ path, body }: Command) =>
      api(`/v1/customs/${path}`, { method: "POST", body, schema: saved }),
    onSuccess: () => cache.invalidateQueries({ queryKey: key }),
  });
  const send: Send = (command, done) =>
    action.mutate(command, { onSuccess: done });
  const data = query.data;
  const all = (data?.assignments ?? []).filter(
    (x) => !inspections || x.mine || (x.audit?.result === "hallazgo" && !x.act),
  );
  const fines = data?.fines ?? [];
  const undecided = fines.filter((x) => x.status === "propuesta").length;
  const lists: Record<string, Assignment[]> = {
    Retenidas: all.filter((x) => !x.releasedAt),
    "Control posterior": all.filter((x) => x.channel === "azul" && !x.audit),
    Hallazgos: all.filter((x) => x.audit?.result === "hallazgo" && !x.act),
    Resueltas: all.filter(
      (x) =>
        x.releasedAt &&
        (x.channel !== "azul" ||
          (x.audit && (x.audit.result === "conforme" || x.act))),
    ),
  };
  const tabs = inspections
    ? ["Retenidas", "Hallazgos", "Resueltas"]
    : [
        "Retenidas",
        "Control posterior",
        "Hallazgos",
        "Multas",
        "Resueltas",
        "Perfil previo",
        "Matriz de riesgo",
      ];
  const empty: Record<string, string> = {
    Retenidas: inspections
      ? "No tienes reconocimientos pendientes."
      : "Ninguna DUA está retenida.",
    "Control posterior": "No hay salidas en canal azul por revisar.",
    Hallazgos:
      "Ningún control posterior con hallazgos espera un acta de reconocimiento.",
    Resueltas: "Todavía no hay canales resueltos.",
  };
  const error = action.error ?? query.error;
  const items = lists[tab];
  return (
    <section className="grid gap-5">
      <header className="grid gap-1">
        <ModuleTitle>
          {inspections ? "Reconocimientos" : "Canales de selectividad"}
        </ModuleTitle>
        <p className="text-sm text-muted-foreground">
          {inspections
            ? "DUA en canal amarillo o rojo que te asignaron y hallazgos del control posterior. Control interno, sin validez oficial."
            : "Al validar la DUA, la matriz de riesgo asigna su canal. Control interno, sin validez oficial."}
        </p>
      </header>
      <FormError error={error ? statusText(error) : ""} />
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Registro guardado.
        </p>
      )}
      {query.isLoading && <p role="status">Consultando canales…</p>}
      {data && !data.matrix && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          No hay una matriz de riesgo publicada. Hasta entonces no se puede
          validar ninguna DUA.
        </p>
      )}
      {data && (
        <fieldset disabled={action.isPending} className="grid min-w-0 gap-5">
          <nav aria-label="Secciones" className="flex flex-wrap gap-2">
            {tabs.map((name) => (
              <Button
                key={name}
                type="button"
                variant={tab === name ? "default" : "outline"}
                aria-pressed={tab === name}
                onClick={() => {
                  setTab(name);
                  action.reset();
                }}
              >
                {name}
                {lists[name] && " (" + lists[name].length + ")"}
                {name === "Multas" && " (" + undecided + ")"}
              </Button>
            ))}
          </nav>
          {items && (
            <section className={panel}>
              <h2 className="font-semibold">{tab}</h2>
              {!items.length && <p className="text-sm">{empty[tab]}</p>}
              {items.map((item) => (
                <Card
                  key={item.id}
                  item={item}
                  inspectors={data.inspectors}
                  manage={can("risk.manage")}
                  inspect={can("inspection.perform")}
                  send={send}
                />
              ))}
            </section>
          )}
          {tab === "Multas" && (
            <section className={panel}>
              <h2 className="font-semibold">Multas del artículo 120</h2>
              <p className="text-sm text-muted-foreground">
                El acta las propone y Jurídico las decide. El boletín se emite
                cuando no queda ninguna pendiente.
              </p>
              {!fines.length && (
                <p className="text-sm">Ninguna DUA generó multas.</p>
              )}
              {fines.map((item) => (
                <FineCard
                  key={item.id}
                  item={item}
                  decide={can("fine.decide")}
                  send={send}
                />
              ))}
            </section>
          )}
          {tab === "Perfil previo" && (
            <section className={panel}>
              <h2 className="font-semibold">Riesgo de la carga por llegar</h2>
              <p className="text-sm text-muted-foreground">
                Se calcula con la DAI. Es una estimación: el canal se asigna al
                validar la DUA.
              </p>
              {!data.profiles.length && (
                <p className="text-sm">Ninguna DAI espera su DUA.</p>
              )}
              {data.profiles.map((p) => (
                <article
                  key={p.id}
                  className="grid gap-3 rounded-lg border p-4"
                >
                  <header className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{p.declaration}</h3>
                      <p className="text-sm text-muted-foreground">
                        {p.case} · B/L {p.bill}
                      </p>
                    </div>
                    <ChannelBadge channel={p.channel} />
                  </header>
                  <Reasons score={p.score} items={p.reasons} />
                </article>
              ))}
            </section>
          )}
          {tab === "Matriz de riesgo" && (
            <>
              {data.matrix && (
                <section className={panel}>
                  <h2 className="font-semibold">
                    Matriz vigente · versión {data.matrix.version}
                  </h2>
                  <MatrixView item={data.matrix} />
                </section>
              )}
              {data.draft && (
                <section className={panel}>
                  <h2 className="font-semibold">
                    Borrador · versión {data.draft.version}
                  </h2>
                  <MatrixView item={data.draft} />
                  {can("risk.approve") && !data.draft.mine ? (
                    <Button
                      type="button"
                      className="justify-self-start"
                      onClick={() =>
                        send({
                          path: "risk-matrices/" + data.draft!.id + "/publish",
                          body: {},
                        })
                      }
                    >
                      Publicar matriz
                    </Button>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Jurídico debe publicarla para que se aplique.
                    </p>
                  )}
                </section>
              )}
              {can("risk.manage") && (
                <details className={panel}>
                  <summary className="cursor-pointer font-semibold">
                    {data.draft
                      ? "Corregir borrador"
                      : "Preparar nueva versión"}
                  </summary>
                  <div className="mt-4">
                    <MatrixForm
                      key={data.draft?.id ?? data.matrix?.id ?? "nueva"}
                      from={data.draft ?? data.matrix}
                      send={send}
                    />
                  </div>
                </details>
              )}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
