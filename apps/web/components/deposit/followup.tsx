"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  discrepancyAssignee,
  discrepancyRecord,
  discrepancyResolution,
  receptionFollowup,
  reconciliation,
} from "@repo/contracts/agd/followup";
import { contractEvidence } from "@repo/contracts/agd/setup";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { Select, TextArea } from "@/components/support/support-ui";
import {
  localTime,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

const parties = {
  transportista: "Transportista",
  terminal: "Terminal",
  depositante: "Depositante",
  agd: "AGD",
};
const labels = {
  faltante: "Faltante",
  sobrante: "Sobrante",
  dano: "Daño",
  identidad: "Identidad",
  peso: "Peso",
};
const states = {
  abierta: "Abierta",
  en_analisis: "En análisis",
  resuelta: "Resuelta",
};
type Discrepancy = z.output<typeof discrepancyRecord>;

function DiscrepancyActions({
  item,
  refresh,
}: {
  item: Discrepancy;
  refresh: () => Promise<unknown>;
}) {
  const { scope } = usePurchasingScope();
  const [showResolution, setShowResolution] = useState(false);
  const [search, setSearch] = useState("");
  const evidence = useQuery({
    enabled: showResolution,
    queryKey: [...scope, "discrepancy-evidence", search],
    queryFn: ({ signal }) =>
      api(`/v1/agd/discrepancy-evidence?search=${encodeURIComponent(search)}`, {
        schema: z.array(contractEvidence),
        signal,
      }),
  });
  const assign = useMutation({
    mutationFn: (form: FormData) =>
      api(`/v1/agd/discrepancies/${item.id}`, {
        method: "PATCH",
        ifMatch: item.rowVersion,
        schema: discrepancyRecord,
        body: discrepancyAssignee.parse({
          responsible: value(form, "responsible"),
        }),
      }),
    onSuccess: refresh,
  });
  const resolve = useMutation({
    mutationFn: (form: FormData) =>
      api(`/v1/agd/discrepancies/${item.id}/resolve`, {
        method: "POST",
        ifMatch: item.rowVersion,
        schema: discrepancyRecord,
        body: discrepancyResolution.parse({
          resolution: value(form, "resolution"),
          evidenceVersionId: value(form, "evidence"),
        }),
      }),
    onSuccess: refresh,
  });
  const error = assign.error ?? resolve.error ?? evidence.error;
  return (
    <div className="grid gap-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          assign.mutate(new FormData(event.currentTarget));
        }}
      >
        <Select
          label="Responsable"
          name="responsible"
          options={parties}
          required
          defaultValue={
            item.responsible === "por_determinar" ? "" : item.responsible
          }
        >
          <option value="">Selecciona un responsable</option>
        </Select>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={assign.isPending || resolve.isPending}
        >
          Asignar responsable
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={showResolution}
          onClick={() => setShowResolution(!showResolution)}
        >
          {showResolution ? "Ocultar resolución" : "Registrar resolución"}
        </Button>
      </form>
      {showResolution && (
        <div className="grid gap-3 rounded-lg border p-3">
          <form
            role="search"
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(
                value(new FormData(event.currentTarget), "search").trim(),
              );
            }}
          >
            <Field
              label="Buscar acta de diferencias"
              type="search"
              name="search"
              maxLength={150}
            />
            <Button type="submit" size="sm" variant="outline">
              Buscar evidencia
            </Button>
          </form>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              resolve.mutate(new FormData(event.currentTarget));
            }}
          >
            <TextArea
              label="Resolución"
              name="resolution"
              required
              minLength={3}
              maxLength={1500}
              rows={3}
            />
            <Select
              key={search}
              label="Versión de la evidencia"
              name="evidence"
              required
              options={Object.fromEntries(
                (evidence.data ?? []).map((doc) => [
                  doc.id,
                  `${doc.title} · versión ${doc.version}`,
                ]),
              )}
            >
              <option value="">Selecciona una versión</option>
            </Select>
            <Link
              href="/app/documentos"
              className="justify-self-start text-sm underline underline-offset-4"
            >
              Cargar acta de diferencias en Documentos
            </Link>
            <Button
              type="submit"
              size="sm"
              className="justify-self-start"
              disabled={
                assign.isPending || resolve.isPending || !evidence.data?.length
              }
            >
              Resolver discrepancia
            </Button>
          </form>
        </div>
      )}
      <FormError error={error ? statusText(error) : ""} />
    </div>
  );
}

export function ReceptionFollowup({ orderId }: { orderId: string }) {
  const { scope, profile } = usePurchasingScope();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...scope, "reception-followup", orderId],
    queryFn: ({ signal }) =>
      api(`/v1/agd/inbound-orders/${orderId}/follow-up`, {
        schema: receptionFollowup,
        signal,
      }),
  });
  async function refresh() {
    await Promise.all([
      query.refetch(),
      client.invalidateQueries({ queryKey: [...scope, "deposit-inbounds"] }),
      client.invalidateQueries({ queryKey: [...scope, "reception-queue"] }),
    ]);
  }
  const close = useMutation({
    mutationFn: (version: number) =>
      api(`/v1/agd/inbound-orders/${orderId}/close`, {
        method: "POST",
        ifMatch: version,
        schema: receptionFollowup,
      }),
    onSuccess: refresh,
  });
  if (!query.data)
    return <QueryFeedback pending={query.isPending} error={query.error} />;
  const followup = query.data;
  const manage = profile.permissions.includes("agd.discrepancy.resolve");
  const canClose =
    profile.permissions.includes("agd.inbound.authorize") &&
    followup.status === "recibida";
  const unassigned = followup.discrepancies.filter(
    (item) =>
      item.responsible === "por_determinar" && item.status !== "resuelta",
  ).length;
  const format = new Intl.NumberFormat("es-VE", { maximumFractionDigits: 4 });
  return (
    <section
      className="grid gap-3 border-t pt-4"
      aria-label="Seguimiento del ingreso"
    >
      <h4 className="font-semibold">Discrepancias y cierre</h4>
      {followup.status === "cerrada" && (
        <p role="status" className="text-sm">
          Ingreso cerrado
          {followup.closedAt ? ` el ${localTime(followup.closedAt)}` : ""}
        </p>
      )}
      {followup.discrepancies.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Sin discrepancias registradas.
        </p>
      )}
      {followup.discrepancies.map((item) => (
        <article
          key={item.id}
          aria-label={`${labels[item.kind]} de la línea ${item.lineNo}`}
          className="grid gap-3 rounded-lg border p-3 text-sm"
        >
          <div>
            <h5 className="font-medium">
              Línea {item.lineNo} · {labels[item.kind]} ·{" "}
              {format.format(Number(item.quantity))} {item.uom}
            </h5>
            <p className="text-muted-foreground">
              {item.code} · {states[item.status]} ·{" "}
              {item.responsible === "por_determinar"
                ? "Responsable pendiente"
                : parties[item.responsible]}
            </p>
          </div>
          {item.resolution && (
            <p className="whitespace-pre-wrap break-words">{item.resolution}</p>
          )}
          {item.evidenceVersionId &&
            profile.permissions.includes("docs.document.read") && (
              <Link
                href={`/v1/document-versions/${item.evidenceVersionId}/content?inline=1`}
                className="justify-self-start underline underline-offset-4"
              >
                Consultar evidencia
              </Link>
            )}
          {manage && item.status !== "resuelta" && (
            <DiscrepancyActions
              key={item.rowVersion}
              item={item}
              refresh={refresh}
            />
          )}
        </article>
      ))}
      {canClose && (
        <div className="grid gap-2">
          {unassigned > 0 && (
            <p className="text-sm text-muted-foreground">
              Asigna un responsable o resuelve las discrepancias pendientes
              antes de cerrar el ingreso.
            </p>
          )}
          <Button
            type="button"
            className="justify-self-start"
            disabled={close.isPending || unassigned > 0}
            onClick={() => close.mutate(followup.rowVersion)}
          >
            Cerrar ingreso
          </Button>
        </div>
      )}
      <FormError error={close.error ? statusText(close.error) : ""} />
    </section>
  );
}

export function ReconciliationWorkspace() {
  const { scope, profile } = usePurchasingScope();
  const isAgd = profile.memberships.some(
    (member) =>
      member.organizationId === profile.active?.organizationId &&
      member.kind === "agd",
  );
  const allowed = isAgd && profile.permissions.includes("ops.reconcile.manage");
  const reports = useQuery({
    enabled: allowed,
    queryKey: [...scope, "custody-reconciliation"],
    queryFn: ({ signal }) =>
      api("/v1/agd/custody-reconciliation", {
        schema: z.array(reconciliation),
        signal,
      }),
  });
  if (!allowed)
    return <p>Tu rol no tiene acceso a la conciliación de custodia.</p>;
  return (
    <section className="grid gap-4">
      <ModuleTitle>Conciliación de almacén y custodia</ModuleTitle>
      <QueryFeedback
        pending={reports.isPending}
        error={reports.error}
        empty={reports.data?.length === 0}
      >
        Aún no hay una conciliación en este contexto. El worker la ejecuta a la
        01:00, hora de Caracas.
      </QueryFeedback>
      {reports.data?.map((report) => (
        <article
          key={report.siteId}
          className="grid gap-3 rounded-xl border bg-card p-5"
        >
          <div>
            <h2 className="text-lg font-semibold">{report.recinto}</h2>
            <p className="text-sm text-muted-foreground">
              {localTime(report.checkedAt)} · {report.checkedLots} lotes
              revisados
            </p>
          </div>
          {report.differences.length === 0 ? (
            <p className="text-sm">Sin diferencias.</p>
          ) : (
            <>
              <p className="text-sm">
                {report.differences.length} lotes con diferencias
                {report.incidentCode
                  ? ` · Incidente ${report.incidentCode}`
                  : ""}
              </p>
              <ul className="divide-y rounded-lg border">
                {report.differences.map((item) => (
                  <li
                    key={item.lot}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                  >
                    <div>
                      <p className="font-medium">{item.lot}</p>
                      <p className="text-muted-foreground">
                        {item.custody ?? "Sin registro de custodia"}
                      </p>
                    </div>
                    <p>
                      WMS {item.wms} {item.uom} · Custodia{" "}
                      {item.agd ?? "sin saldo registrado"}
                    </p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
