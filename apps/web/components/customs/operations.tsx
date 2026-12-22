"use client";
import { useState, type ReactNode, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { catalog, detail, saved } from "@repo/contracts/customs/operations";
import { Declarations } from "./declarations";
import { SpecialRegimes } from "./regimes";
import { FiscalWorkspace } from "@/components/fiscal/workspace";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

type Item = z.output<typeof catalog>["rules"][number];
type Option = { id: string; title: string };
type Command = { path: string; body: object; form?: HTMLFormElement };
const issueNames: Record<string, string> = {
  manifiesto_bl: "El B/L no coincide con el manifiesto",
  bl_recepcion: "Lo recibido no coincide con el B/L",
};
const grid = "grid gap-3 sm:grid-cols-2 items-end";
const tabs = [
  "Transporte",
  "Declaración",
  "Requisitos",
  "Estados oficiales",
  "Retenciones",
  "Historia",
];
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
    <label className="grid min-w-0 gap-1.5 text-sm">
      {label}
      <select
        className={inputStyle}
        name={name}
        required={!optional}
        defaultValue=""
      >
        <option value="">Seleccionar</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
          </option>
        ))}
      </select>
    </label>
  );
}
function choices(...keys: string[]) {
  return keys.map((id) => ({ id, title: id.replaceAll("_", " ") }));
}
function Rows({
  items,
  actions,
}: {
  items: Item[];
  actions?: (item: Item) => ReactNode;
}) {
  return (
    <ul className="divide-y">
      {items.map((i) => (
        <li className="grid min-w-0 gap-2 py-3 text-sm" key={i.id + i.title}>
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{i.title}</strong>
            <span className="text-muted-foreground">
              {i.status.replaceAll("_", " ")}
            </span>
          </div>
          {i.note && (
            <p className="break-words text-muted-foreground">{i.note}</p>
          )}
          {i.versionId && (
            <a
              className="justify-self-start underline"
              href={`/v1/document-versions/${i.versionId}/content?inline=1`}
              target="_blank"
              rel="noreferrer"
            >
              Consultar evidencia
            </a>
          )}
          {actions?.(i)}
        </li>
      ))}
    </ul>
  );
}
function RuleFields() {
  return (
    <>
      <Field name="code" label="Código de regla" required />
      <Field name="source" label="Fuente legal" required />
      <Field name="from" type="date" label="Inicio de vigencia" required />
      <Field name="until" type="date" label="Fin de vigencia" />
    </>
  );
}
function Requirement({
  types,
  optional = false,
}: {
  types: Option[];
  optional?: boolean;
}) {
  return (
    <>
      <Select
        name="type"
        label="Tipo documental"
        items={types}
        optional={optional}
      />
      <Select
        name="stage"
        label="Etapa"
        items={choices("declaracion", "liberacion", "cierre")}
        optional={optional}
      />
      <label className="text-sm">
        <input type="checkbox" name="critical" defaultChecked /> Requisito
        crítico
      </label>
    </>
  );
}
function payload(fields: FormData, path: string) {
  const values: Record<string, unknown> = {};
  for (const [key, raw] of fields) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    values[key] = key === "occurredAt" ? new Date(raw).toISOString() : raw;
  }
  if (path.endsWith("/requirements")) values.critical = fields.has("critical");
  if (path === "regimes") {
    const { type, stage, ...base } = values;
    delete base.critical;
    return {
      ...base,
      requirements: type
        ? [
            {
              type,
              stage: stage ?? "liberacion",
              critical: fields.has("critical"),
            },
          ]
        : [],
    };
  }
  return values;
}
export function Operations({
  caseId,
  editable = false,
  bills = [],
}: {
  caseId?: string;
  editable?: boolean;
  bills?: { id: string; number: string; packages: string; weight: string }[];
}) {
  const { profile, scope } = usePurchasingScope();
  const can = (permission: string) =>
    profile.permissions.includes("customs." + permission);
  const [tab, setTab] = useState("Transporte");
  const client = useQueryClient();
  const key = [...scope, "customs"];
  const sources = useQuery({
    queryKey: [...key, "catalog"],
    queryFn: ({ signal }) =>
      api("/v1/customs/catalog", { schema: catalog, signal }),
    staleTime: 0,
  });
  const root = "cases/" + caseId + "/";
  const query = useQuery({
    queryKey: [...key, "detail", caseId],
    enabled: !!caseId,
    queryFn: ({ signal }) =>
      api(`/v1/customs/${root}operations`, { schema: detail, signal }),
    staleTime: 0,
    refetchInterval: 60000,
  });
  const action = useMutation({
    mutationFn: ({ path, body }: Command) =>
      api(`/v1/customs/${path}`, { method: "POST", body, schema: saved }),
    onSuccess: async (_, cmd) => {
      cmd.form?.reset();
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const error = action.error ?? query.error ?? sources.error;
  const feedback = (
    <>
      <FormError error={error ? statusText(error) : ""} />
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Cambios guardados.
        </p>
      )}
    </>
  );
  const src = sources.data;
  if (!src) return feedback;
  const data = query.data;
  function send(path: string, label: string, body: object = {}) {
    return (
      <Button
        type="button"
        size="sm"
        className="justify-self-start"
        disabled={action.isPending}
        onClick={() => action.mutate({ path, body })}
      >
        {label}
      </Button>
    );
  }
  function form(path: string, label: string, children: ReactNode) {
    return (
      <form
        className={grid + " rounded-lg border p-3"}
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          action.mutate({
            path,
            body: payload(new FormData(event.currentTarget), path),
            form: event.currentTarget,
          });
        }}
      >
        {children}
        <Button disabled={action.isPending} className="justify-self-start">
          {label}
        </Button>
      </form>
    );
  }
  const documentField = (optional = false) => (
    <Select
      name="versionId"
      label="Evidencia aprobada"
      items={src.documents}
      optional={optional}
    />
  );
  const reason = (
    <Field name="reason" label="Justificación" required minLength={5} />
  );
  function holds(items: Item[], direct: boolean) {
    return (
      <>
        <Rows
          items={items}
          actions={(i) =>
            i.status !== "levantada" &&
            can("hold.lift") &&
            form(
              "holds/" + i.id + "/lift",
              "Levantar retención",
              i.status === "oficial" ? documentField() : null,
            )
          }
        />
        {can("hold.place") &&
          form(
            "holds",
            "Registrar retención",
            <>
              {direct ? (
                <Select
                  name="custodyId"
                  label="Custodia afectada"
                  items={src!.stock}
                />
              ) : (
                <input type="hidden" name="caseId" value={caseId} />
              )}
              <Select
                name="origin"
                label="Origen de la retención"
                items={choices("interna", "juridica", "oficial")}
              />
              {reason}
              {documentField(true)}
              <Field name="quantity" label="Cantidad afectada" />
            </>,
          )}
      </>
    );
  }
  if (!caseId)
    return (
      <section className="grid gap-3">
        {feedback}
        {can("catalog.manage") && (
          <details className="rounded-lg border p-4">
            <summary className="cursor-pointer font-semibold">
              Regímenes y permisos
            </summary>
            <div className="mt-3 grid gap-4">
              <Rows
                items={src.rules}
                actions={(i) =>
                  i.status === "borrador" &&
                  send("regimes/" + i.id + "/approve", "Publicar régimen")
                }
              />
              {form(
                "regimes",
                "Crear borrador de régimen",
                <>
                  <RuleFields />
                  <Field name="name" label="Nombre del régimen" required />
                  <Select
                    name="direction"
                    label="Operación"
                    items={choices(
                      "importacion",
                      "exportacion",
                      "transito",
                      "suspensivo",
                    )}
                  />
                  <Requirement types={src.types} optional />
                </>,
              )}
              <Rows
                items={src.permits}
                actions={(i) =>
                  i.status === "borrador" &&
                  send(
                    "permit-requirements/" + i.id + "/approve",
                    "Publicar permiso",
                  )
                }
              />
              {form(
                "permit-requirements",
                "Crear permiso",
                <>
                  <RuleFields />
                  <Field name="prefix" label="Prefijo arancelario" required />
                  <Field name="regime" label="Código del régimen" />
                  <Select
                    name="type"
                    label="Documento exigido"
                    items={src.types}
                  />
                </>,
              )}
            </div>
          </details>
        )}
        {can("hold.place") && (
          <details className="rounded-lg border p-4">
            <summary className="cursor-pointer font-semibold">
              Retenciones por custodia
            </summary>
            {holds(src.holds, true)}
          </details>
        )}
      </section>
    );
  if (!data) return feedback;
  const review = can("case.review");
  const internal = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId && m.kind === "agd",
  );
  // Cada régimen especial tiene su propia sección en el expediente.
  const special = {
    transito: "Tránsito",
    suspensivo: "Depósito In Bond",
    exportacion: "Exportación",
  }[data.direction ?? ""];
  const visible = [
    ...tabs.slice(0, 2),
    ...(special ? [special] : []),
    ...tabs.slice(2),
    ...(profile.permissions.includes("fiscal.record.read") ? ["Fiscal"] : []),
  ];
  const decisions = (path: string) => (
    <div className="flex flex-wrap gap-2">
      {send(path, "Dar conformidad", { approve: true })}
      {send(path, "Observar", { approve: false })}
    </div>
  );
  return (
    <section className="grid min-w-0 gap-4 border-t pt-4">
      {feedback}
      <p className="text-sm">
        Fase {data.phase} · {data.regime ?? "Sin régimen"} ·{" "}
        {data.status === "aprobado"
          ? "Revisión interna conforme"
          : data.status.replaceAll("_", " ")}
      </p>
      {!data.regime &&
        editable &&
        form(
          root + "regime",
          "Iniciar trámite",
          <Select
            name="ruleId"
            label="Régimen vigente"
            items={src.rules.filter((r) => r.status === "vigente")}
          />,
        )}
      <nav
        aria-label="Secciones del expediente"
        className="flex flex-wrap gap-1"
      >
        {visible.map((name) => (
          <Button
            key={name}
            variant={tab === name ? "default" : "outline"}
            size="sm"
            aria-pressed={tab === name}
            onClick={() => {
              setTab(name);
              action.reset();
            }}
          >
            {name}
          </Button>
        ))}
      </nav>
      {tab === "Transporte" && (
        <>
          <Rows
            items={data.issues.map((i) => ({
              ...i,
              title: issueNames[i.title] ?? i.title,
            }))}
            actions={(i) =>
              review &&
              i.status === "abierta" &&
              form(
                "discrepancies/" + i.id + "/resolve",
                "Aceptar diferencia",
                reason,
              )
            }
          />
          <h3 className="font-semibold">Situación de la carga</h3>
          {!data.transport.length && (
            <p className="text-sm text-muted-foreground">
              Registra el conocimiento de embarque y se cruzará solo con el
              manifiesto de la naviera.
            </p>
          )}
          <Rows items={data.transport} />
          {!!data.deadlines.length && (
            <>
              <h3 className="font-semibold">Plazos legales</h3>
              <Rows items={data.deadlines} />
            </>
          )}
        </>
      )}
      {tab === "Declaración" && (
        <Declarations
          caseId={caseId}
          data={data}
          bills={bills}
          documents={src.documents}
          editable={editable}
          annotate={editable && can("evidence.record")}
          internal={internal}
          pending={action.isPending}
          run={({ path, body }, done) =>
            action.mutate(
              { path: path === "declarations" ? root + path : path, body },
              { onSuccess: done },
            )
          }
        />
      )}
      {special && tab === special && (
        <SpecialRegimes
          record={{
            id: caseId,
            direction: data.direction,
            bills,
            drafts: data.declarations.filter(
              (d) => d.kind === "DUA" && d.status === "borrador",
            ),
            editable,
          }}
        />
      )}
      {tab === "Requisitos" && (
        <>
          <Rows
            items={data.requirements}
            actions={(i) => (
              <>
                {editable &&
                  i.status !== "no_aplica" &&
                  form(
                    "requirements/" + i.id + "/document",
                    "Vincular documento",
                    documentField(),
                  )}
                {editable &&
                  i.status === "pendiente" &&
                  form(
                    "requirements/" + i.id + "/waiver",
                    "Solicitar no aplicación",
                    reason,
                  )}
                {review &&
                  i.status === "justificación pendiente" &&
                  send(
                    "requirements/" + i.id + "/waiver/approve",
                    "Aprobar no aplicación",
                  )}
              </>
            )}
          />
          {editable &&
            internal &&
            data.regime &&
            form(
              root + "requirements",
              "Añadir requisito",
              <Requirement types={src.types} />,
            )}
        </>
      )}
      {tab === "Estados oficiales" && (
        <>
          <Rows
            items={data.events}
            actions={(i) =>
              review &&
              i.status === "pendiente" &&
              decisions("official-events/" + i.id + "/review")
            }
          />
          {editable &&
            can("evidence.record") &&
            form(
              root + "official-events",
              "Registrar evidencia",
              <>
                <Field name="reference" label="Referencia oficial" required />
                <Field
                  name="occurredAt"
                  type="datetime-local"
                  label="Fecha y hora del hecho"
                  required
                />
                {documentField()}
              </>,
            )}
        </>
      )}
      {tab === "Retenciones" && holds(data.holds, false)}
      {tab === "Fiscal" && <FiscalWorkspace caseId={caseId} />}
      {tab === "Historia" && <Rows items={data.history} />}
      {review &&
        data.status === "en_tramite" &&
        send(root + "approve", "Aprobar revisión interna")}
    </section>
  );
}
