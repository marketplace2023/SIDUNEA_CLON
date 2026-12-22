"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  custodyStock,
  reservation,
  reservationInput,
} from "@repo/contracts/agd/operations";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import {
  localTime,
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

type Stock = z.output<typeof custodyStock>;
type Hold = z.output<typeof reservation>;
const statuses = { activa: "Activa", liberada: "Liberada", vencida: "Vencida" };

function LotHolds({ lot }: { lot: Stock }) {
  const { scope } = usePurchasingScope();
  const cache = useQueryClient();
  const [cursor, setCursor] = useState<string>();
  const request = useRef<{ key: string; input: string } | undefined>(undefined);
  const key = [...scope, "custody-reservations", lot.id];
  const holds = useQuery({
    queryKey: [...key, cursor],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/custody-reservations?custodyId=${lot.id}&limit=12${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(reservation), signal },
      ),
  });
  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: key }),
      cache.invalidateQueries({ queryKey: [...scope, "custody-stock"] }),
    ]);
  }
  const reserve = useMutation({
    mutationFn: ({ data }: { data: FormData; form: HTMLFormElement }) => {
      const details = {
        custodyId: lot.id,
        quantity: value(data, "quantity"),
        reason: value(data, "reason").trim(),
      };
      const input = JSON.stringify(details);
      if (request.current?.input !== input)
        request.current = { input, key: crypto.randomUUID() };
      return api("/v1/agd/custody-reservations", {
        method: "POST",
        schema: reservation,
        body: reservationInput.parse({
          ...details,
          requestId: request.current.key,
        }),
      });
    },
    onSuccess: async (_, submitted) => {
      submitted.form.reset();
      request.current = undefined;
      setCursor(undefined);
      await refresh();
    },
  });
  const release = useMutation({
    mutationFn: (item: Hold) =>
      api(`/v1/agd/custody-reservations/${item.id}/release`, {
        method: "POST",
        ifMatch: item.rowVersion,
        schema: reservation,
      }),
    onSuccess: refresh,
  });
  return (
    <article className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
      <div>
        <h2 className="text-xl font-semibold">{lot.goods}</h2>
        <p className="text-sm text-muted-foreground">
          Lote {lot.lot} · {lot.code}
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted/60 p-3 text-sm">
        <div>
          <dt>En custodia</dt>
          <dd className="font-semibold">
            {lot.balance} {lot.uom}
          </dd>
        </div>
        <div>
          <dt>Disponible</dt>
          <dd className="font-semibold">
            {lot.available} {lot.uom}
          </dd>
        </div>
        <div>
          <dt>Reservado</dt>
          <dd className="font-semibold">
            {lot.reserved} {lot.uom}
          </dd>
        </div>
      </dl>
      <form
        className="grid gap-3 rounded-lg border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          reserve.mutate({
            form: event.currentTarget,
            data: new FormData(event.currentTarget),
          });
        }}
      >
        <Field
          label={`Cantidad para reservar (${lot.uom})`}
          type="number"
          name="quantity"
          required
          min="0.0001"
          max={lot.available}
          step="0.0001"
        />
        <Field
          label="Motivo o referencia"
          name="reason"
          required
          minLength={3}
          maxLength={500}
        />
        <Button
          type="submit"
          className="justify-self-start"
          disabled={reserve.isPending || Number(lot.available) <= 0}
        >
          Reservar inventario
        </Button>
      </form>
      <FormError
        error={
          reserve.error
            ? statusText(reserve.error)
            : release.error
              ? statusText(release.error)
              : ""
        }
      />
      <QueryFeedback
        pending={holds.isPending}
        error={holds.error}
        empty={holds.data?.items.length === 0}
      >
        Aún no hay reservas para este lote.
      </QueryFeedback>
      <ul className="divide-y">
        {holds.data?.items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
          >
            <div className="min-w-0">
              <p className="break-words font-medium">{item.reason}</p>
              <p>
                {item.quantity} {lot.uom} · {statuses[item.status]}
              </p>
              {item.status === "activa" && (
                <p className="text-muted-foreground">
                  Vence el {localTime(item.expiresAt)}
                </p>
              )}
            </div>
            {item.status === "activa" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={release.isPending}
                onClick={() => release.mutate(item)}
              >
                Liberar reserva
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Pagination
        cursor={cursor}
        next={holds.data?.nextCursor}
        change={setCursor}
      />
    </article>
  );
}

export function CustodyReservations() {
  const { scope, profile } = usePurchasingScope();
  const [selected, setSelected] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const allowed = profile.permissions.includes("agd.release.authorize");
  const lots = useQuery({
    enabled: allowed,
    queryKey: [...scope, "custody-stock", cursor],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/custody-stock?limit=15${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(custodyStock), signal },
      ),
  });
  const lot = lots.data?.items.find((item) => item.id === selected);
  if (!allowed)
    return <p>Tu rol no tiene acceso a las reservas de custodia.</p>;
  return (
    <section className="grid gap-5">
      <div>
        <ModuleTitle>Reservas de inventario</ModuleTitle>
        <p className="mt-1 text-sm text-muted-foreground">
          La reserva retiene existencias durante 24 horas. La autorización de
          salida se gestiona por separado.
        </p>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(240px,0.8fr)_minmax(0,1.4fr)]">
        <section className="grid gap-4 rounded-xl border p-4">
          <h2 className="font-semibold">Lotes en custodia</h2>
          <QueryFeedback
            pending={lots.isPending}
            error={lots.error}
            empty={lots.data?.items.length === 0}
          >
            No hay lotes en este contexto.
          </QueryFeedback>
          <ul className="divide-y">
            {lots.data?.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={item.id === selected}
                  onClick={() => setSelected(item.id)}
                  className="w-full rounded-md p-3 text-left hover:bg-muted"
                >
                  <span className="block break-words font-medium">
                    {item.goods}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {item.lot} · {item.available} {item.uom} disponibles
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination
            cursor={cursor}
            next={lots.data?.nextCursor}
            change={setCursor}
          />
        </section>
        {lot ? (
          <LotHolds key={lot.id} lot={lot} />
        ) : (
          <p className="rounded-xl border border-dashed p-5 text-sm">
            Selecciona un lote para consultar su saldo y crear una reserva.
          </p>
        )}
      </div>
    </section>
  );
}
