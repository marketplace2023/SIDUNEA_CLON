"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  adjustmentApproval,
  adjustmentInput,
  stockAdjustment,
} from "@repo/contracts/agd/cycle-counts";
import { quarantineEvidence } from "@repo/contracts/agd/reception";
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

const causes = {
  merma: "Merma",
  dano: "Daño",
  caducidad: "Caducidad",
  error_conteo: "Error de conteo",
  hallazgo: "Hallazgo",
};

export function RequestAdjustment({ lineId }: { lineId: string }) {
  const { scope } = usePurchasingScope();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const evidence = useQuery({
    queryKey: [...scope, "adjustment-evidence"],
    enabled: open,
    queryFn: ({ signal }) =>
      api("/v1/wms/adjustment-evidence", {
        schema: z.array(quarantineEvidence),
        signal,
      }),
  });
  const request = useMutation({
    mutationFn: (data: FormData) =>
      api("/v1/wms/adjustments", {
        method: "POST",
        schema: stockAdjustment,
        body: adjustmentInput.parse({
          countLineId: lineId,
          versionId: value(data, "versionId"),
          cause: value(data, "cause"),
        }),
      }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: [...scope, "adjustments"] }),
  });
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">Solicitar ajuste</summary>
      <form
        className="mt-2 grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          request.mutate(new FormData(event.currentTarget));
        }}
      >
        <Select label="Causa del ajuste" name="cause" required options={causes}>
          <option value="">Selecciona una causa</option>
        </Select>
        <Select
          label="Acta de ajuste aprobada"
          name="versionId"
          required
          options={Object.fromEntries(
            (evidence.data ?? []).map((item) => [item.id, item.title]),
          )}
        >
          <option value="">Selecciona un acta</option>
        </Select>
        <FormError
          error={
            request.error || evidence.error
              ? statusText(request.error ?? evidence.error)
              : ""
          }
        />
        {evidence.data?.length === 0 && (
          <p>Carga y revisa un acta de ajuste en Documentos.</p>
        )}
        {request.isSuccess && <p role="status">Ajuste enviado a aprobación.</p>}
        <Button
          type="submit"
          className="justify-self-start"
          disabled={
            request.isPending || request.isSuccess || !evidence.data?.length
          }
        >
          Enviar solicitud
        </Button>
      </form>
    </details>
  );
}

export function Adjustments() {
  const { scope, profile } = usePurchasingScope();
  const client = useQueryClient();
  const [cursor, setCursor] = useState<string>();
  const key = [...scope, "adjustments"];
  const canApprove = profile.permissions.includes("wms.adjustment.approve");
  const list = useQuery({
    queryKey: [...key, cursor],
    queryFn: ({ signal }) =>
      api(`/v1/wms/adjustments?limit=25${cursor ? "&cursor=" + cursor : ""}`, {
        schema: pageOf(stockAdjustment),
        signal,
      }),
  });
  const approve = useMutation({
    mutationFn: ({
      id,
      rowVersion,
      weight,
    }: {
      id: string;
      rowVersion: number;
      weight: string;
    }) =>
      api(`/v1/wms/adjustments/${id}/approve`, {
        method: "POST",
        ifMatch: rowVersion,
        schema: stockAdjustment,
        body: adjustmentApproval.parse({ grossWeightKg: weight || undefined }),
      }),
    onSuccess: () =>
      Promise.all(
        ["adjustments", "warehouse-units", "warehouse-kardex"].map((name) =>
          client.invalidateQueries({ queryKey: [...scope, name] }),
        ),
      ),
  });
  return (
    <section className="grid gap-3 rounded-xl border p-4">
      <QueryFeedback
        pending={list.isPending}
        error={list.error}
        empty={list.data?.items.length === 0}
      >
        Sin solicitudes de ajuste.
      </QueryFeedback>
      <FormError error={approve.error ? statusText(approve.error) : ""} />
      {list.data?.items.map((item) => (
        <article
          key={item.id}
          className="grid min-w-0 gap-2 rounded-lg border p-3"
        >
          <h2 className="break-all font-medium">{item.lpn}</h2>
          <p>
            {item.warehouse} · {causes[item.cause]} · {item.delta} {item.uom} ·{" "}
            {item.status === "aprobado" ? "Aprobado" : "Pendiente"}
          </p>
          {canApprove && item.status === "solicitado" && (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                approve.mutate({
                  id: item.id,
                  rowVersion: item.rowVersion,
                  weight: value(new FormData(event.currentTarget), "weight"),
                });
              }}
            >
              <Field
                name="weight"
                label="Nuevo peso bruto medido (kg)"
                type="number"
                step="0.0001"
                min="0.0001"
              />
              <Button type="submit" disabled={approve.isPending}>
                Aprobar ajuste
              </Button>
            </form>
          )}
        </article>
      ))}
      <Pagination
        cursor={cursor}
        next={list.data?.nextCursor}
        change={setCursor}
      />
    </section>
  );
}
