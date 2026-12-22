"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  cart,
  cartAmount,
  cartItemBody,
  order,
  priceUpdate,
  purchasableListing,
} from "@repo/contracts/market/purchasing";
import type { Problem } from "@repo/contracts/common/problem";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, inputStyle, value } from "@/components/forms/fields";
import { api, ApiError } from "@/lib/api/client";
import { chargeNames, displayAmount } from "./catalog";
import {
  localTime,
  QueryFeedback,
  usePurchaseAction,
  usePurchasingScope,
} from "./purchase-ui";

type Cart = z.output<typeof cart>;
type CartItem = z.output<typeof cartAmount>;
type Listing = z.output<typeof purchasableListing>;
type PriceChange = NonNullable<Problem["priceChanges"]>[number];

function QuantityFields({
  basis,
  quantity,
  days,
}: {
  basis: string;
  quantity: string;
  days?: number | null;
}) {
  return (
    <>
      {basis === "servicio" ? (
        <input type="hidden" name="quantity" value="1" />
      ) : (
        <Field
          label="Cantidad a contratar"
          name="quantity"
          inputMode="decimal"
          defaultValue={quantity}
          required
        />
      )}
      {basis === "unidad_dia" && (
        <Field
          label="Días de servicio"
          name="days"
          type="number"
          min={1}
          max={3660}
          defaultValue={days ?? 1}
          required
        />
      )}
    </>
  );
}
function SlotField({
  listing,
  selected,
}: {
  listing: Listing;
  selected?: string | null;
}) {
  return listing.requiresSlot ? (
    <label className="grid gap-1 text-sm">
      Franja disponible
      <select
        name="slot"
        className={inputStyle}
        required
        defaultValue={selected ?? ""}
      >
        <option value="">Selecciona una franja</option>
        {listing.slots.map((slot) => (
          <option key={slot.id} value={slot.id}>
            {localTime(slot.start)} a {localTime(slot.end)} · Cupo{" "}
            {slot.available}
          </option>
        ))}
      </select>
    </label>
  ) : null;
}

export function AddListingToCart({ listing }: { listing: Listing }) {
  const router = useRouter();
  const cache = useQueryClient();
  const action = usePurchaseAction();
  const [added, setAdded] = useState(false);
  const rate = listing.tariff;
  if (!rate) return null;

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!rate) return;
    const data = new FormData(event.currentTarget);
    const input = cartItemBody.safeParse({
      source: "offer",
      listingSlug: listing.slug,
      offerId: rate.offerId,
      quantity: value(data, "quantity"),
      days:
        rate.chargeBasis === "unidad_dia" ? Number(value(data, "days")) : null,
      slotId: value(data, "slot") || null,
    });
    if (!input.success) {
      action.setMessage("Revisa la cantidad, los días y la franja disponible.");
      return;
    }
    void action.run(
      async () => {
        await api("/v1/market/cart/items", {
          method: "POST",
          schema: cart,
          body: input.data,
        });
        await cache.invalidateQueries({
          predicate: ({ queryKey }) => queryKey[3] === "market-cart",
        });
        setAdded(true);
      },
      (error) => {
        if (error instanceof ApiError && error.status === 401) {
          router.push(
            "/conectarse?volver=" +
              encodeURIComponent("/servicios/" + listing.slug),
          );
          return true;
        }
        return false;
      },
    );
  }
  return (
    <section
      aria-labelledby="purchase-listing"
      className="space-y-3 border-t pt-4"
    >
      <h3 id="purchase-listing" className="font-semibold">
        Agregar servicio al carrito
      </h3>
      {listing.requiresSlot && listing.slots.length === 0 ? (
        <p className="text-sm">No hay cupos disponibles.</p>
      ) : (
        <form className="space-y-3" onSubmit={add}>
          <QuantityFields basis={rate.chargeBasis} quantity={rate.minimum} />
          <SlotField listing={listing} />
          <Button
            type="submit"
            className="w-full"
            disabled={action.busy || added}
          >
            Agregar al carrito
          </Button>
        </form>
      )}
      <FormError error={action.message} />
      {added && (
        <p role="status" className="text-sm">
          Servicio agregado.{" "}
          <Link href="/carrito" className="font-medium underline">
            Ver carrito
          </Link>
        </p>
      )}
    </section>
  );
}

function CartItemRow({
  item,
  head,
  change,
  refresh,
  clearChange,
}: {
  item: CartItem;
  head: Cart;
  change?: PriceChange;
  refresh: () => Promise<unknown>;
  clearChange: () => void;
}) {
  const action = usePurchaseAction();
  const [open, setOpen] = useState(false);
  const [offer, setOffer] = useState<typeof change>();
  const changed = change ?? offer;
  const listing = useQuery({
    queryKey: [null, null, "market-service", item.listingSlug],
    enabled: !!item.listingSlug && (open || !!changed),
    queryFn: ({ signal }) =>
      api(`/v1/market/services/${item.listingSlug}`, {
        schema: purchasableListing,
        signal,
      }),
  });
  const price = changed ? changed.current : item.price;
  const basis = price?.chargeBasis ?? "unidad";
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!price) return;
    const data = new FormData(event.currentTarget);
    const body = priceUpdate.safeParse({
      offerId: price.offerId,
      quantity: value(data, "quantity"),
      days: basis === "unidad_dia" ? Number(value(data, "days")) : null,
      slotId: listing.data?.requiresSlot
        ? value(data, "slot") || null
        : listing.data
          ? null
          : item.slotId,
    });
    if (!body.success) {
      action.setMessage("Revisa la cantidad, los días y el cupo.");
      return;
    }
    void action.run(
      async () => {
        await api(`/v1/market/cart/items/${item.id}`, {
          method: "PUT",
          ifMatch: head.rowVersion,
          schema: cart,
          body: body.data,
        });
        setOffer(undefined);
        clearChange();
        setOpen(false);
        await refresh();
      },
      (error) => {
        if (error instanceof ApiError && error.problem?.priceChanges?.[0]) {
          setOffer(error.problem.priceChanges[0]);
          clearChange();
          void listing.refetch();
          return true;
        }
        return false;
      },
    );
  }
  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{item.description}</p>
          <p className="text-sm text-muted-foreground">
            {item.price
              ? `${item.quantity}${item.days ? ` · ${item.days} día(s)` : ""} · ${chargeNames[item.price.chargeBasis]}`
              : "Cotización aceptada"}
          </p>
        </div>
        <p className="font-semibold">
          {displayAmount(item.total)} {head.currency}
        </p>
      </div>
      {changed && (
        <div
          role="status"
          className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
        >
          <p className="font-medium">
            {changed.current
              ? "La tarifa cambió"
              : "El servicio dejó de estar disponible"}
          </p>
          <p>
            Anterior {displayAmount(changed.previous.amount)}{" "}
            {changed.previous.currency}
            {changed.current
              ? ` · Actual ${displayAmount(changed.current.amount)} ${changed.current.currency}`
              : ""}
          </p>
        </div>
      )}
      {(open || changed?.current) && price && (
        <form
          onSubmit={save}
          className="grid items-end gap-3 sm:grid-cols-3"
          key={price.offerId}
        >
          <QuantityFields
            basis={basis}
            quantity={item.quantity}
            days={item.days}
          />
          {listing.data && (
            <SlotField listing={listing.data} selected={item.slotId} />
          )}
          <Button type="submit" disabled={action.busy || listing.isFetching}>
            {changed ? "Aceptar nueva tarifa" : "Guardar cantidad"}
          </Button>
        </form>
      )}
      <FormError error={action.message} />
      <div className="flex flex-wrap gap-2">
        {item.price && !changed && !open && (
          <Button variant="outline" onClick={() => setOpen(true)}>
            Editar cantidad o franja
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={action.busy}
          onClick={() =>
            void action.run(async () => {
              await api(`/v1/market/cart/items/${item.id}`, {
                method: "DELETE",
                ifMatch: head.rowVersion,
                schema: cart,
              });
              clearChange();
              await refresh();
            })
          }
        >
          Quitar del carrito
        </Button>
      </div>
    </li>
  );
}

export function CartWorkspace() {
  const { profile, scope } = usePurchasingScope();
  const cache = useQueryClient();
  const canCart = profile.permissions.includes("market.cart.manage");
  const canConfirm = profile.permissions.includes("market.order.confirm");
  const confirmation = usePurchaseAction();
  const [changes, setChanges] = useState<PriceChange[]>([]);
  const [receipt, setReceipt] = useState<z.output<typeof order>>();
  const keys = useRef(new Map<string, string>());
  const query = useQuery({
    enabled: canCart,
    queryKey: [...scope, "market-cart"],
    queryFn: ({ signal }) =>
      api("/v1/market/cart", { schema: z.array(cart), signal }),
  });
  const carts = query.data?.filter((item) => item.items.length > 0) ?? [];
  function confirm(head: Cart) {
    const signature = head.id + ":" + head.rowVersion;
    const key = keys.current.get(signature) ?? crypto.randomUUID();
    keys.current.set(signature, key);
    void confirmation.run(
      async () => {
        const result = await api("/v1/market/orders/confirm", {
          method: "POST",
          idempotencyKey: key,
          schema: order,
          body: { cartId: head.id, rowVersion: head.rowVersion },
        });
        setReceipt(result);
        setChanges([]);
        await Promise.all([
          query.refetch(),
          cache.invalidateQueries({ queryKey: [...scope, "orders"] }),
        ]);
      },
      (error) => {
        if (error instanceof ApiError && error.problem?.priceChanges) {
          setChanges(error.problem.priceChanges);
          return true;
        }
        return false;
      },
    );
  }
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <ModuleTitle>Carrito</ModuleTitle>
        <Link href="/buscar" className="text-sm text-blue-700 underline">
          Buscar servicios
        </Link>
      </div>
      {!canCart ? (
        <p>Selecciona una empresa con permiso de compra.</p>
      ) : (
        <>
          <FormError error={confirmation.message} />
          {receipt && (
            <div
              role="status"
              className="rounded-xl border bg-muted p-4 text-sm"
            >
              Pedido <strong>{receipt.code}</strong> confirmado por{" "}
              {displayAmount(receipt.total)} {receipt.currency}.{" "}
              <Link
                href={`/app/compras?pedido=${receipt.id}#pedidos`}
                className="font-medium underline"
              >
                Ver pedido
              </Link>
            </div>
          )}
          <QueryFeedback
            pending={query.isPending}
            error={query.error}
            empty={carts.length === 0}
          >
            Todavía no hay servicios ni cotizaciones en el carrito.
          </QueryFeedback>
          {carts.map((head) => {
            const groups = new Map<string, CartItem[]>();
            for (const item of head.items) {
              const items = groups.get(item.sellerId) ?? [];
              items.push(item);
              groups.set(item.sellerId, items);
            }
            return (
              <section
                key={head.id}
                aria-label={`Carrito ${head.currency}`}
                className="space-y-4 rounded-xl border p-5"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <h2 className="text-xl font-semibold">
                    Carrito {head.currency}
                  </h2>
                  <p className="font-semibold">
                    Estimado {displayAmount(head.total)} {head.currency}
                  </p>
                </div>
                {[...groups.entries()].map(([seller, items]) => (
                  <div key={seller} className="rounded-lg bg-muted/45 p-4">
                    <h3 className="font-semibold">{items[0]?.supplier}</h3>
                    <ul className="divide-y">
                      {items.map((item) => (
                        <CartItemRow
                          key={item.id}
                          item={item}
                          head={head}
                          refresh={query.refetch}
                          change={changes.find(
                            (change) => change.itemId === item.id,
                          )}
                          clearChange={() =>
                            setChanges((list) =>
                              list.filter(
                                (change) => change.itemId !== item.id,
                              ),
                            )
                          }
                        />
                      ))}
                    </ul>
                  </div>
                ))}
                {canConfirm && (
                  <Button
                    onClick={() => confirm(head)}
                    disabled={
                      confirmation.busy ||
                      head.items.some((item) =>
                        changes.some((change) => change.itemId === item.id),
                      )
                    }
                  >
                    Confirmar pedido {head.currency}
                  </Button>
                )}
              </section>
            );
          })}
        </>
      )}
    </section>
  );
}
