"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import { order, sellerOrder } from "@repo/contracts/market/purchasing";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, value } from "@/components/forms/fields";
import { api } from "@/lib/api/client";
import { chargeNames, displayAmount } from "./catalog";
import {
  localTime,
  Pagination,
  QueryFeedback,
  usePurchaseAction,
  usePurchasingScope,
} from "./purchase-ui";

type Suborder = z.output<typeof sellerOrder>;
const statusLabels = {
  confirmado: "Confirmado",
  en_ejecucion: "En ejecución",
  cumplido: "Cumplido",
  cancelado: "Cancelado",
};

function SuborderCard({
  item,
  canCancel,
  refresh,
}: {
  item: Suborder;
  canCancel: boolean;
  refresh: () => Promise<unknown>;
}) {
  const action = usePurchaseAction();
  function cancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = value(new FormData(event.currentTarget), "reason").trim();
    void action.run(async () => {
      await api(`/v1/market/seller-orders/${item.id}/cancel`, {
        method: "POST",
        ifMatch: item.rowVersion,
        schema: sellerOrder,
        body: { reason },
      });
      await refresh();
    });
  }
  return (
    <article className="space-y-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            {item.code} · {item.supplier}
          </h3>
          <p className="text-sm text-muted-foreground">
            {item.customer} · {statusLabels[item.status]}
          </p>
        </div>
        <p className="font-semibold tabular-nums">
          {displayAmount(item.total)} {item.currency}
        </p>
      </div>
      <ul className="divide-y rounded-lg border">
        {item.items.map((line) => (
          <li
            key={line.id}
            className="flex flex-wrap justify-between gap-2 p-3 text-sm"
          >
            <div>
              <p className="font-medium">{line.description}</p>
              <p className="text-muted-foreground">
                {line.quantity} {line.uom ?? ""}{" "}
                {line.days ? ` · ${line.days} día(s)` : ""} ·{" "}
                {displayAmount(line.unitPrice)} {item.currency}{" "}
                {chargeNames[line.chargeBasis]}
              </p>
            </div>
            <p className="font-medium">
              {displayAmount(line.total)} {item.currency}
            </p>
          </li>
        ))}
      </ul>
      {item.status !== "cancelado" && (
        <dl className="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-muted-foreground">Pago</dt>
            <dd>Pendiente</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Custodia</dt>
            <dd>
              {item.custody === "sin_iniciar" ? "Sin iniciar" : "No aplica"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Aduana</dt>
            <dd>
              {item.customs === "sin_iniciar" ? "Sin iniciar" : "No aplica"}
            </dd>
          </div>
        </dl>
      )}
      {item.cancelReason && <p className="text-sm">{item.cancelReason}</p>}
      <FormError error={action.message} />
      {canCancel && item.status === "confirmado" && (
        <details>
          <summary className="cursor-pointer text-sm underline">
            Cancelar subpedido
          </summary>
          <form
            className="mt-3 flex flex-wrap items-end gap-3"
            onSubmit={cancel}
          >
            <Field
              name="reason"
              label="Motivo de cancelación"
              required
              minLength={3}
              maxLength={1000}
            />
            <Button type="submit" variant="destructive" disabled={action.busy}>
              Confirmar cancelación
            </Button>
          </form>
        </details>
      )}
    </article>
  );
}

export function BuyerOrders({ selected }: { selected?: string }) {
  const { profile, scope } = usePurchasingScope();
  const [cursor, setCursor] = useState<string>();
  const allowed = profile.permissions.includes("market.order.read");
  const canCancel = profile.permissions.includes("market.order.cancel");
  const orders = useQuery({
    enabled: allowed && !selected,
    queryKey: [...scope, "orders", cursor],
    queryFn: ({ signal }) =>
      api(
        cursor
          ? `/v1/market/orders?limit=12&cursor=${cursor}`
          : "/v1/market/orders?limit=12",
        { schema: pageOf(order), signal },
      ),
  });
  const detail = useQuery({
    enabled: allowed && !!selected,
    queryKey: [...scope, "order", selected],
    queryFn: ({ signal }) =>
      api(`/v1/market/orders/${encodeURIComponent(selected ?? "")}`, {
        schema: order,
        signal,
      }),
  });
  if (!allowed) return <p>Tu rol no tiene acceso a pedidos.</p>;
  const current = selected ? detail : orders;
  const items = selected
    ? detail.data
      ? [detail.data]
      : []
    : (orders.data?.items ?? []);
  return (
    <section id="pedidos" className="space-y-5" aria-label="Pedidos">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-2xl font-semibold">
          {selected ? "Detalle del pedido" : "Pedidos"}
        </h2>
        {selected && (
          <Link href="/app/compras#pedidos" className="text-sm underline">
            Ver todos los pedidos
          </Link>
        )}
      </div>
      <QueryFeedback
        pending={current.isPending}
        error={current.error}
        empty={items.length === 0}
      >
        Todavía no hay pedidos confirmados.
      </QueryFeedback>
      {items.map((item) => (
        <section
          key={item.id}
          className="space-y-3 rounded-xl bg-muted/55 p-4 sm:p-5"
        >
          <div className="flex flex-wrap justify-between gap-2">
            <div>
              <h3 className="text-lg font-semibold">
                <Link
                  href={`/app/compras?pedido=${item.id}#pedidos`}
                  className="hover:underline"
                >
                  {item.code}
                </Link>
              </h3>
              <p className="text-sm text-muted-foreground">
                {localTime(item.confirmedAt)} · {statusLabels[item.status]}
              </p>
            </div>
            <div className="text-sm">
              <p>Total confirmado</p>
              <p className="font-semibold">
                {displayAmount(item.total)} {item.currency}
              </p>
            </div>
          </div>
          {item.sellerOrders.map((sub) => (
            <SuborderCard
              key={sub.id}
              item={sub}
              canCancel={canCancel}
              refresh={current.refetch}
            />
          ))}
        </section>
      ))}
      {!selected && (
        <Pagination
          cursor={cursor}
          next={orders.data?.nextCursor}
          change={setCursor}
        />
      )}
    </section>
  );
}

export function SellerOrders() {
  const { profile, scope } = usePurchasingScope();
  const [cursor, setCursor] = useState<string>();
  const allowed = profile.permissions.includes("market.order.read");
  const query = useQuery({
    enabled: allowed,
    queryKey: [...scope, "seller-orders", cursor],
    queryFn: ({ signal }) =>
      api(
        cursor
          ? `/v1/market/seller-orders?limit=15&cursor=${cursor}`
          : "/v1/market/seller-orders?limit=15",
        { schema: pageOf(sellerOrder), signal },
      ),
  });
  return (
    <section className="space-y-5">
      <ModuleTitle>Pedidos recibidos</ModuleTitle>
      {!allowed ? (
        <p>Tu rol no tiene acceso a pedidos.</p>
      ) : (
        <>
          <QueryFeedback
            pending={query.isPending}
            error={query.error}
            empty={query.data?.items.length === 0}
          >
            Todavía no hay subpedidos para esta empresa.
          </QueryFeedback>
          {query.data?.items.map((item) => (
            <SuborderCard
              key={item.id}
              item={item}
              refresh={query.refetch}
              canCancel={profile.permissions.includes("market.order.cancel")}
            />
          ))}
          <Pagination
            cursor={cursor}
            next={query.data?.nextCursor}
            change={setCursor}
          />
        </>
      )}
    </section>
  );
}
