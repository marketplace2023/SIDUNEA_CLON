"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  incidentBody,
  incidentPatch,
  incidentRecord,
} from "@repo/contracts/ops/operations";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
  value,
} from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";

const types = {
  seguridad: "Seguridad",
  operativo: "Operativo",
  hse: "Salud, seguridad y ambiente",
  datos: "Datos",
};
const severity = {
  baja: "Baja",
  media: "Media",
  alta: "Alta",
  critica: "Crítica",
};
const statuses = {
  abierto: "Abierto",
  contenido: "Contenido",
  resuelto: "Resuelto",
  cerrado: "Cerrado",
};

export function IncidentDesk({ kind }: { kind?: "operativo" | "hse" }) {
  const client = useQueryClient();
  const profile = useWorkspace();
  const allowed = profile.permissions.includes("ops.incident.create");
  const canManage = profile.permissions.includes("ops.incident.manage");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const incidents = useQuery({
    enabled: allowed,
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "incidents",
      cursor,
    ],
    queryFn: ({ signal }) =>
      api(
        cursor
          ? `/v1/incidents?cursor=${encodeURIComponent(cursor)}`
          : "/v1/incidents",
        { schema: pageOf(incidentRecord), signal },
      ),
  });
  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await task();
      await incidents.refetch();
      await client.invalidateQueries({
        queryKey: [
          profile.active?.organizationId,
          profile.active?.recintoId,
          "role-board",
        ],
      });
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = incidentBody.safeParse({
      kind: value(data, "kind"),
      severity: value(data, "severity"),
      summary: value(data, "summary"),
    });
    if (!body.success) {
      setError("Completa la clase, la severidad y el resumen.");
      return;
    }
    void run(async () => {
      await api("/v1/incidents", {
        method: "POST",
        schema: incidentRecord,
        body: body.data,
      });
      form.reset();
      setCursor(undefined);
    });
  }
  function update(
    event: FormEvent<HTMLFormElement>,
    item: z.output<typeof incidentRecord>,
  ) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const correctiveAction = value(data, "corrective").trim();
    const body = incidentPatch.safeParse({
      status: value(data, "status"),
      ...(correctiveAction ? { correctiveAction } : {}),
    });
    if (!body.success) {
      setError("Para cerrar un incidente, describe la acción correctiva.");
      return;
    }
    void run(() =>
      api(`/v1/incidents/${item.id}`, {
        method: "PATCH",
        schema: incidentRecord,
        ifMatch: item.rowVersion,
        body: body.data,
      }),
    );
  }
  return (
    <section className="space-y-5">
      <ModuleTitle>Incidentes</ModuleTitle>
      {!allowed ? (
        <p>Tu cuenta no tiene permiso para consultar incidentes.</p>
      ) : (
        <>
          <FormError
            error={
              error || (incidents.error ? statusText(incidents.error) : "")
            }
          />
          <form
            className="grid gap-3 rounded-xl border p-5 md:grid-cols-2"
            onSubmit={report}
          >
            <h2 className="font-semibold md:col-span-2">Registrar incidente</h2>
            <label className="grid gap-1 text-sm">
              Clase
              <select
                className={inputStyle}
                name="kind"
                defaultValue={kind ?? "operativo"}
              >
                {Object.entries(types)
                  .filter(([key]) => !kind || key === kind)
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Severidad
              <select
                className={inputStyle}
                name="severity"
                defaultValue="media"
              >
                {Object.entries(severity).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm md:col-span-2">
              Resumen
              <textarea
                className={inputStyle}
                name="summary"
                required
                minLength={3}
                maxLength={1000}
                rows={3}
              />
            </label>
            <Button type="submit" disabled={busy}>
              Registrar incidente
            </Button>
          </form>
          {incidents.isPending && <p role="status">Cargando incidentes…</p>}
          {incidents.data?.items.filter((x) => !kind || x.kind === kind)
            .length === 0 && <p>No hay incidentes registrados.</p>}
          <ul className="divide-y rounded-xl border [&:empty]:hidden">
            {incidents.data?.items
              .filter((x) => !kind || x.kind === kind)
              .map((item) => (
                <li key={item.id} className="space-y-2 p-5">
                  <h2 className="font-medium">
                    {item.code} · {item.summary}
                  </h2>
                  <p className="text-sm">
                    {types[item.kind]} · {severity[item.severity]} ·{" "}
                    {statuses[item.status]}
                  </p>
                  {canManage && (
                    <form
                      className="flex flex-wrap items-end gap-2"
                      key={item.rowVersion}
                      onSubmit={(event) => update(event, item)}
                    >
                      <label className="grid gap-1 text-sm">
                        Estado
                        <select
                          className={inputStyle}
                          name="status"
                          defaultValue={item.status}
                        >
                          {Object.entries(statuses).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Field
                        label="Acción correctiva"
                        name="corrective"
                        defaultValue={item.correctiveAction ?? ""}
                        maxLength={1000}
                      />
                      <Button type="submit" variant="outline" disabled={busy}>
                        Guardar decisión
                      </Button>
                    </form>
                  )}
                </li>
              ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {cursor && (
              <Button variant="outline" onClick={() => setCursor(undefined)}>
                Volver al inicio
              </Button>
            )}
            {incidents.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() =>
                  setCursor(incidents.data?.nextCursor ?? undefined)
                }
              >
                Siguiente página
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
