"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  cycleCountDetail,
  cycleCountInput,
  cycleCountReading,
  cycleCountSession,
} from "@repo/contracts/agd/cycle-counts";
import { layout } from "@repo/contracts/agd/setup";
import { pageOf } from "@repo/contracts/common/page";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import {
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { Select } from "@/components/support/support-ui";
import { api } from "@/lib/api/client";
import { RequestAdjustment } from "./adjustments";

const states = {
  abierta: "Abierta",
  en_reconteo: "Reconteo pendiente",
  conciliada: "Lista para cerrar",
  cerrada: "Cerrada",
};

export function CycleCounts() {
  const { scope, profile } = usePurchasingScope();
  const manager = profile.permissions.includes("wms.count.manage");
  const queryClient = useQueryClient();
  const [warehouseId, setWarehouse] = useState("");
  const [zoneId, setZone] = useState("");
  const [selected, setSelected] = useState("");
  const [cursor, setCursor] = useState<string>();
  const key = [...scope, "cycle-counts"];
  const facilities = useQuery({
    queryKey: [...scope, "cycle-count-layout"],
    queryFn: ({ signal }) => api("/v1/wms/layout", { schema: layout, signal }),
    enabled: manager,
  });
  const list = useQuery({
    queryKey: [...key, "list", cursor],
    queryFn: ({ signal }) =>
      api(
        `/v1/wms/count-sessions?limit=12${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(cycleCountSession), signal },
      ),
  });
  const detail = useQuery({
    queryKey: [...key, "detail", selected],
    queryFn: ({ signal }) =>
      api(`/v1/wms/count-sessions/${selected}`, {
        schema: cycleCountDetail,
        signal,
      }),
    enabled: Boolean(selected),
  });
  const mutation = useMutation({
    mutationFn: (
      cmd:
        | { kind: "open"; data: FormData }
        | {
            kind: "register";
            id: string;
            stage: "conteo" | "reconteo";
            quantity: string;
            version: number;
          }
        | { kind: "close"; id: string; version: number },
    ) => {
      if (cmd.kind === "open")
        return api("/v1/wms/count-sessions", {
          method: "POST",
          schema: cycleCountDetail,
          body: cycleCountInput.parse({
            warehouseId,
            zoneId: zoneId || undefined,
            locationId: value(cmd.data, "location") || undefined,
          }),
        });
      if (cmd.kind === "close")
        return api(`/v1/wms/count-sessions/${cmd.id}/close`, {
          method: "POST",
          schema: cycleCountDetail,
          ifMatch: cmd.version,
        });
      return api(`/v1/wms/count-lines/${cmd.id}/register`, {
        method: "POST",
        schema: cycleCountDetail,
        ifMatch: cmd.version,
        body: cycleCountReading.parse({
          stage: cmd.stage,
          quantity: cmd.quantity,
        }),
      });
    },
    onSuccess: async (count) => {
      setSelected(count.id);
      queryClient.setQueryData([...key, "detail", count.id], count);
      await queryClient.invalidateQueries({ queryKey: [...key, "list"] });
    },
    onError: (_, cmd) => {
      if (cmd.kind !== "open") void detail.refetch();
    },
  });
  const warehouses = facilities.data?.warehouses ?? [];
  const zones = warehouses.find((item) => item.id === warehouseId)?.zones ?? [];
  const locations = zones
    .filter((item) => !zoneId || zoneId === item.id)
    .flatMap((zone) =>
      zone.locations.map(
        (item) => [item.id, zone.code + " / " + item.code] as const,
      ),
    );
  const count = detail.data;
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
      <section className="grid min-w-0 content-start gap-3 rounded-xl border p-4">
        {manager && (
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              mutation.mutate({
                kind: "open",
                data: new FormData(event.currentTarget),
              });
            }}
          >
            <h2 className="font-semibold">Abrir un conteo cíclico</h2>
            <Select
              name="warehouse"
              label="Almacén del conteo"
              required
              value={warehouseId}
              onChange={(e) => {
                setWarehouse(e.target.value);
                setZone("");
              }}
              options={Object.fromEntries(
                warehouses.map((item) => [item.id, item.name]),
              )}
            >
              <option value="">Selecciona un almacén</option>
            </Select>
            <Select
              name="zone"
              label="Zona del conteo"
              value={zoneId}
              onChange={(e) => setZone(e.target.value)}
              options={Object.fromEntries(
                zones.map((zone) => [zone.id, zone.code]),
              )}
            >
              <option value="">Todas las zonas</option>
            </Select>
            <Select
              key={warehouseId + zoneId}
              name="location"
              label="Ubicación del conteo"
              options={Object.fromEntries(locations)}
            >
              <option value="">Todas las ubicaciones</option>
            </Select>
            <Button
              type="submit"
              className="justify-self-start"
              disabled={!warehouseId || mutation.isPending}
            >
              Abrir conteo
            </Button>
          </form>
        )}
        <QueryFeedback
          pending={list.isPending}
          error={list.error}
          empty={list.data?.items.length === 0}
        >
          Todavía no hay conteos cíclicos.
        </QueryFeedback>
        <ul className="grid gap-1">
          {list.data?.items.map((item) => (
            <li key={item.id}>
              <Button
                type="button"
                variant={selected === item.id ? "default" : "outline"}
                aria-pressed={selected === item.id}
                className="h-auto w-full justify-start whitespace-normal text-left"
                onClick={() => setSelected(item.id)}
              >
                {item.warehouse}
                {item.location ? " / " + item.location : ""} ·{" "}
                {states[item.status]} · {item.pending}/{item.total} por contar
              </Button>
            </li>
          ))}
        </ul>
        <Pagination
          cursor={cursor}
          next={list.data?.nextCursor}
          change={setCursor}
        />
      </section>
      <section className="grid min-w-0 content-start gap-3 rounded-xl border p-4">
        <FormError
          error={
            mutation.error instanceof Error ? statusText(mutation.error) : ""
          }
        />
        <QueryFeedback
          pending={detail.isFetching && !count}
          error={detail.error}
        />
        {count && (
          <>
            <h2 className="font-semibold">
              {count.warehouse} · {states[count.status]}
            </h2>
            {manager && count.status === "conciliada" && (
              <Button
                className="justify-self-start"
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate({
                    kind: "close",
                    id: count.id,
                    version: count.rowVersion,
                  })
                }
              >
                Cerrar conteo
              </Button>
            )}
            <ul className="grid gap-3">
              {count.lines.map((line) => (
                <li
                  key={line.id}
                  className="grid min-w-0 gap-2 rounded-lg border p-3 text-sm"
                >
                  <strong className="break-all font-mono">{line.lpn}</strong>
                  <p>
                    {line.location} · {line.description}
                  </p>
                  {line.stale && (
                    <p className="font-medium text-destructive">
                      La unidad cambió desde que se abrió el conteo.
                    </p>
                  )}
                  {count.status === "cerrada" &&
                    !line.stale &&
                    line.difference !== null &&
                    Number(line.difference) !== 0 &&
                    profile.permissions.includes("wms.adjustment.request") && (
                      <RequestAdjustment lineId={line.id} />
                    )}
                  {line.expected !== null && (
                    <p>
                      Sistema {line.expected} · Conteo{" "}
                      {line.first ?? "pendiente"} · Reconteo{" "}
                      {line.second ?? "pendiente"}
                      {line.difference !== null
                        ? " · Diferencia " + line.difference
                        : ""}{" "}
                      {line.uom}
                    </p>
                  )}
                  {line.canCount && line.stage !== "completa" ? (
                    <form
                      className="flex flex-wrap items-end gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (line.stage === "completa") return;
                        mutation.mutate({
                          kind: "register",
                          id: line.id,
                          stage: line.stage,
                          version: count.rowVersion,
                          quantity: value(
                            new FormData(event.currentTarget),
                            "quantity",
                          ),
                        });
                      }}
                    >
                      <Field
                        name="quantity"
                        label={`Cantidad física (${line.uom})`}
                        type="number"
                        step="0.0001"
                        min="0"
                        required
                      />
                      <Button type="submit" disabled={mutation.isPending}>
                        {line.stage === "conteo"
                          ? "Registrar conteo"
                          : "Registrar reconteo"}
                      </Button>
                    </form>
                  ) : (
                    <p>
                      {line.stage === "completa"
                        ? "Lecturas completas"
                        : line.stage === "reconteo"
                          ? "Reconteo pendiente por otra persona"
                          : "Conteo pendiente"}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
