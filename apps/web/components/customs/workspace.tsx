"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { Operations } from "./operations";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { options, workspace, saved } from "@repo/contracts/customs/cases";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { usePurchasingScope } from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

const panel = "grid min-w-0 content-start gap-4 rounded-xl border bg-card p-5";
const formStyle = "grid items-end gap-3 sm:grid-cols-2";
type Command = {
  path: string;
  body: object;
  version?: number;
  form?: HTMLFormElement;
};
function Select({
  name,
  label,
  items,
}: {
  name: string;
  label: string;
  items: { id: string; label: string }[];
}) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      <select required name={name} className={inputStyle} defaultValue="">
        <option value="" disabled>
          Seleccionar
        </option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function CustomsWorkspace() {
  const { profile, scope } = usePurchasingScope();
  const can = (permission: string) =>
    profile.permissions.includes("customs." + permission);
  const cache = useQueryClient();
  const key = [...scope, "customs"];
  const [selection, setSelection] = useState<string>();
  const data = useQuery({
    queryKey: key,
    enabled: can("case.read"),
    staleTime: 0,
    refetchInterval: 60000,
    queryFn: ({ signal }) =>
      api("/v1/customs/cases", { schema: workspace, signal }),
  });
  const sources = useQuery({
    queryKey: [...key, "options"],
    enabled: can("mandate.create"),
    staleTime: 0,
    queryFn: ({ signal }) =>
      api("/v1/customs/mandate-options", { schema: options, signal }),
  });
  const action = useMutation({
    mutationFn: ({ path, body, version }: Command) =>
      api(`/v1/customs/${path}`, {
        schema: saved,
        method: "POST",
        body,
        ifMatch: version,
      }),
    onSuccess: async (item, command) => {
      command.form?.reset();
      if (command.path === "cases") setSelection(item.id);
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  function submit(path: string, extra: object = {}) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const body = {
        ...Object.fromEntries(fields),
        ...extra,
        ...(path === "mandates" ? { powers: fields.getAll("powers") } : {}),
      };
      action.mutate({ path, body, form });
    };
  }
  function review(
    path: string,
    version: number,
    approve: boolean,
    label: string,
  ) {
    return (
      <Button
        size="sm"
        variant={approve ? "default" : "outline"}
        disabled={action.isPending}
        onClick={() =>
          action.mutate({ path: path + "/review", version, body: { approve } })
        }
      >
        {label}
      </Button>
    );
  }
  const info = data.data;
  const current = info?.cases.find((c) => c.id === selection) ?? info?.cases[0];
  const mandate = info?.mandates.find((m) => m.id === current?.mandateId);
  const isAgent = profile.memberships.some(
    (m) =>
      m.organizationId === profile.active?.organizationId &&
      m.kind === "agente_aduanal",
  );
  const editable =
    can("case.edit") &&
    mandate?.active &&
    (!isAgent || mandate.powers.includes("editar"));
  const bills = info?.bills.filter((b) => b.caseId === current?.id) ?? [];
  const links = info?.links.filter((l) => l.caseId === current?.id) ?? [];
  const stock = info?.stock.filter((s) => s.caseId === current?.id) ?? [];
  const error = action.error ?? data.error ?? sources.error;
  return (
    <section className="grid gap-5">
      <header>
        <ModuleTitle>Aduana</ModuleTitle>
        <p className="text-sm text-muted-foreground">
          Expedientes, declaraciones y representación aduanera. Control interno,
          sin validez oficial.
        </p>
      </header>
      <FormError error={error ? statusText(error) : ""} />
      {action.isSuccess && (
        <p role="status" className="text-sm">
          Registro guardado.
        </p>
      )}
      {(sources.isLoading || data.isLoading) && (
        <p role="status">Consultando expedientes…</p>
      )}
      {can("case.read") && (can("catalog.manage") || can("hold.place")) && (
        <Operations />
      )}
      {sources.data && (
        <details className={panel}>
          <summary className="cursor-pointer font-semibold">
            Otorgar mandato
          </summary>
          {!sources.data.contracts.length ? (
            <p>Necesitas un contrato de depósito vigente.</p>
          ) : !sources.data.documents.length ? (
            <p>
              Carga un mandato vigente en{" "}
              <Link className="underline" href="/app/documentos">
                Documentos
              </Link>
              .
            </p>
          ) : !sources.data.agents.length ? (
            <p>Falta una agencia aduanal verificada.</p>
          ) : (
            <form className={formStyle} onSubmit={submit("mandates")}>
              <Select
                name="contractId"
                label="Contrato de depósito"
                items={sources.data.contracts}
              />
              <Select
                name="agentId"
                label="Agente aduanal"
                items={sources.data.agents}
              />
              <Field
                name="license"
                label="Licencia del agente"
                required
                maxLength={120}
              />
              <Select
                name="versionId"
                label="Documento de mandato"
                items={sources.data.documents}
              />
              <Field name="from" label="Vigente desde" type="date" required />
              <Field name="until" label="Vigente hasta" type="date" required />
              <fieldset className="grid gap-1 text-sm">
                <legend className="font-medium">Facultades del agente</legend>
                <label>
                  <input
                    type="checkbox"
                    name="powers"
                    value="crear"
                    defaultChecked
                  />{" "}
                  Abrir expedientes
                </label>
                <label>
                  <input
                    type="checkbox"
                    name="powers"
                    value="editar"
                    defaultChecked
                  />{" "}
                  Declarar y proponer vínculos
                </label>
              </fieldset>
              <Button disabled={action.isPending}>Enviar a Jurídico</Button>
            </form>
          )}
        </details>
      )}
      {info && (
        <>
          <section className={panel}>
            <h2 className="font-semibold">Mandatos</h2>
            {!info.mandates.length && (
              <p className="text-sm">Sin mandatos disponibles.</p>
            )}
            {info.mandates.map((m) => (
              <article
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm"
              >
                <div>
                  <strong>
                    {m.contract} · {m.agent}
                  </strong>
                  <p>
                    Licencia {m.license} · {m.powers.join(" y ")} expedientes
                  </p>
                  <p>
                    {m.from} al {m.until} ·{" "}
                    {m.active
                      ? "Vigente"
                      : m.status === "vigente"
                        ? "Inactivo"
                        : m.status}
                  </p>
                  {!isAgent && (
                    <Link
                      className="underline"
                      href={`/app/documentos/${m.documentId}`}
                    >
                      Consultar documento
                    </Link>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {can("mandate.review") &&
                    m.status === "pendiente" &&
                    review(
                      "mandates/" + m.id,
                      m.rowVersion,
                      true,
                      "Aprobar mandato",
                    )}
                  {can("mandate.review") &&
                    ["pendiente", "vigente"].includes(m.status) &&
                    review(
                      "mandates/" + m.id,
                      m.rowVersion,
                      false,
                      m.status === "pendiente" ? "Rechazar" : "Revocar mandato",
                    )}
                </div>
                {can("case.create") &&
                  m.active &&
                  (!isAgent || m.powers.includes("crear")) && (
                    <form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={submit("cases", { mandateId: m.id })}
                    >
                      <Field
                        name="code"
                        label="Código de expediente"
                        required
                        maxLength={120}
                      />
                      <Button disabled={action.isPending}>
                        Abrir expediente
                      </Button>
                    </form>
                  )}
              </article>
            ))}
          </section>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(225px,1fr)_minmax(0,2.5fr)]">
            <section className={panel}>
              <h2 className="font-semibold">Expedientes</h2>
              {info.cases.map((c) => (
                <button
                  key={c.id}
                  className="rounded-lg border p-3 text-left text-sm aria-pressed:bg-muted"
                  aria-pressed={current?.id === c.id}
                  onClick={() => setSelection(c.id)}
                >
                  {c.code}
                </button>
              ))}
              {!current && (
                <p className="text-sm">Sin expedientes asignados.</p>
              )}
            </section>
            {current && (
              <article className={panel} key={current.id}>
                <header>
                  <h2 className="text-xl font-semibold">{current.code}</h2>
                  <p className="text-sm text-muted-foreground">
                    {mandate?.contract} ·{" "}
                    {current.status === "no_iniciado"
                      ? "Pendiente de régimen"
                      : current.status === "aprobado"
                        ? "Revisión interna conforme"
                        : current.status}
                  </p>
                </header>
                <Operations
                  caseId={current.id}
                  editable={!!editable}
                  bills={bills}
                />
                <h3 className="font-semibold">Conocimientos de embarque</h3>
                {bills.map((b) => (
                  <details key={b.id} className="text-sm">
                    <summary className="cursor-pointer">
                      {b.number} · {b.packages} {b.uom} · {b.goods}
                    </summary>
                    <p>
                      {b.issuer} · {b.issuedOn} · {b.loading} → {b.discharge} ·{" "}
                      {b.weight} kg
                    </p>
                  </details>
                ))}
                {editable && (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium underline">
                      Registrar conocimiento de embarque
                    </summary>
                    <form
                      className={formStyle + " mt-3"}
                      onSubmit={submit(
                        "cases/" + current.id + "/bills-of-lading",
                        { caseId: current.id },
                      )}
                    >
                      <Field
                        name="number"
                        label="Número del B/L del cliente"
                        required
                      />
                      <Field name="issuer" label="Emisor" required />
                      <Field
                        name="issuedOn"
                        label="Fecha de emisión"
                        type="date"
                        required
                      />
                      <Field name="goods" label="Mercancía" required />
                      <Field
                        name="loading"
                        label="Puerto de carga (UN/LOCODE)"
                        pattern="[A-Za-z]{2}[A-Za-z0-9]{3}"
                        required
                      />
                      <Field
                        name="discharge"
                        label="Puerto de descarga (UN/LOCODE)"
                        pattern="[A-Za-z]{2}[A-Za-z0-9]{3}"
                        required
                      />
                      <Field
                        name="packages"
                        label="Cantidad"
                        type="number"
                        min="0.0001"
                        step="0.0001"
                        required
                      />
                      <Field
                        name="uom"
                        label="Unidad"
                        placeholder="PAL"
                        required
                      />
                      <Field
                        name="weight"
                        label="Peso bruto (kg)"
                        type="number"
                        min="0.0001"
                        step="0.0001"
                        required
                      />
                      <Button disabled={action.isPending}>Guardar B/L</Button>
                    </form>
                  </details>
                )}
                <h3 className="border-t pt-4 font-semibold">
                  Vínculos de custodia
                </h3>
                {editable && !!bills.length && !!stock.length && (
                  <form
                    className={formStyle}
                    onSubmit={submit("custody-dossiers", {
                      caseId: current.id,
                    })}
                  >
                    <Select
                      name="blId"
                      label="B/L"
                      items={bills.map((b) => ({ id: b.id, label: b.number }))}
                    />
                    <Select
                      name="custodyId"
                      label="Custodia"
                      items={stock.map((s) => ({
                        id: s.id,
                        label: [s.code, s.reference, s.balance + " " + s.uom]
                          .filter(Boolean)
                          .join(" · "),
                      }))}
                    />
                    <Button disabled={action.isPending}>
                      Proponer vínculo
                    </Button>
                  </form>
                )}
                {!links.length && (
                  <p className="text-sm text-muted-foreground">
                    Sin vínculos registrados.
                  </p>
                )}
                {links.map((l) => (
                  <div key={l.id} className="grid gap-2 text-sm">
                    <p>
                      {l.custody} · {l.number} · Versión {l.version} ·{" "}
                      {l.status}
                    </p>
                    {l.status === "propuesto" && can("case.review") && (
                      <div className="flex flex-wrap gap-2">
                        {review(
                          "custody-dossiers/" + l.id,
                          l.rowVersion,
                          true,
                          "Aprobar vínculo",
                        )}
                        {review(
                          "custody-dossiers/" + l.id,
                          l.rowVersion,
                          false,
                          "Rechazar vínculo",
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </article>
            )}
          </div>
        </>
      )}
    </section>
  );
}
