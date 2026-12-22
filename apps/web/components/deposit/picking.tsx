"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { pickingOrder, pickingTask } from "@repo/contracts/agd/release";
import { Button } from "@repo/ui/components/button";
import { FormError, inputStyle, statusText } from "@/components/forms/fields";
import {
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

export function Picking() {
  const { scope } = usePurchasingScope();
  const client = useQueryClient();
  const [selected, select] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const listKey = [...scope, "picking-orders"];
  const taskKey = [...scope, "picking-tasks"];
  const orders = useQuery({
    queryKey: listKey,
    queryFn: ({ signal }) =>
      api("/v1/agd/picking-orders", { schema: z.array(pickingOrder), signal }),
  });
  const tasks = useQuery({
    queryKey: [...taskKey, selected],
    enabled: Boolean(selected),
    queryFn: ({ signal }) =>
      api(`/v1/agd/release-orders/${selected}/picking`, {
        schema: z.array(pickingTask),
        signal,
      }),
  });
  const scan = useMutation({
    mutationFn: ({ id, label }: { id: string; label: string }) =>
      api(`/v1/agd/release-orders/${id}/picking`, {
        method: "POST",
        schema: z.array(pickingTask),
        body: { label },
      }),
    onSuccess: async (items, scan) => {
      client.setQueryData([...taskKey, scan.id], items);
      await Promise.all([
        client.invalidateQueries({ queryKey: listKey }),
        client.invalidateQueries({ queryKey: [...scope, "release"] }),
      ]);
    },
    onSettled: () => input.current?.focus(),
  });
  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="grow font-semibold">Picking por escaneo</h2>
        <Button
          variant="outline"
          onClick={() => {
            void orders.refetch();
            if (selected) void tasks.refetch();
          }}
        >
          Actualizar picking
        </Button>
      </div>
      <QueryFeedback
        pending={orders.isPending}
        error={orders.error}
        empty={orders.data?.length === 0}
      >
        No hay salidas autorizadas con unidades reservadas.
      </QueryFeedback>
      {Boolean(orders.data?.length) && (
        <label className="grid gap-2 text-sm">
          Salida autorizada
          <select
            className={inputStyle}
            value={selected}
            onChange={(event) => {
              select(event.target.value);
              scan.reset();
            }}
            disabled={scan.isPending}
          >
            <option value="">Selecciona una salida</option>
            {orders.data?.map((order) => (
              <option key={order.id} value={order.id}>
                {order.code} · {order.confirmed}/{order.total}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <QueryFeedback pending={tasks.isPending} error={tasks.error} />
      )}
      {tasks.data && !tasks.isError && (
        <>
          <p role="status">
            {tasks.data.filter((task) => task.picked).length} de{" "}
            {tasks.data.length} unidades verificadas
          </p>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const label = input.current?.value.trim();
              if (!label || scan.isPending) return;
              if (input.current) input.current.value = "";
              scan.mutate({ id: selected, label });
            }}
          >
            <label className="grid min-w-0 grow gap-2 text-sm">
              Escanear LPN o SSCC-18
              <input
                ref={input}
                required
                maxLength={48}
                autoComplete="off"
                spellCheck={false}
                className={inputStyle}
              />
            </label>
            <Button type="submit" disabled={scan.isPending}>
              Confirmar escaneo
            </Button>
          </form>
          <FormError error={scan.error ? statusText(scan.error) : ""} />
          <ul className="divide-y">
            {tasks.data.map((task) => (
              <li
                key={task.id}
                className="grid min-w-0 gap-1 py-2 text-sm sm:grid-cols-[1fr_auto]"
              >
                <span>
                  <strong className="block break-all font-mono">
                    {task.lpn}
                  </strong>
                  {task.location ?? "Sin ubicación"} · {task.lot} ·{" "}
                  {task.quantity} {task.uom}
                </span>
                <span>{task.picked ? "Verificada" : "Por escanear"}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
