"use client";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  availabilityReplace,
  availabilitySlot,
  listing,
  tariffBody,
} from "@repo/contracts/market/catalog";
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
import { chargeNames, displayAmount } from "./catalog";

type Listing = z.output<typeof listing>;
export function PriceFields({ optional = false }: { optional?: boolean }) {
  return (
    <>
      <label className="grid gap-1 text-sm">
        Moneda de la tarifa
        <select className={inputStyle} name="currency">
          <option value="VES">VES</option>
          <option value="USD">USD</option>
          <option value="UM">UM</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        Base de cobro
        <select className={inputStyle} name="chargeBasis">
          <option value="servicio">Por servicio</option>
          <option value="unidad">Por unidad</option>
          <option value="unidad_dia">Por unidad y día</option>
          <option value="peso">Por peso</option>
        </select>
      </label>
      <Field
        name="amount"
        label="Importe de la tarifa"
        inputMode="decimal"
        required={!optional}
      />
      <Field
        name="minimum"
        label="Cantidad mínima"
        inputMode="decimal"
        defaultValue="1"
        required
      />
      <Field
        name="validFrom"
        label="Vigente desde"
        type="date"
        required={!optional}
      />
      <Field name="validUntil" label="Vigente hasta" type="date" />
    </>
  );
}
export function priceForm(data: FormData) {
  return {
    currency: value(data, "currency"),
    amount: value(data, "amount"),
    chargeBasis: value(data, "chargeBasis"),
    minimum: value(data, "minimum"),
    validFrom: value(data, "validFrom"),
    validUntil: value(data, "validUntil") || null,
  };
}
export function PriceEditor({
  item,
  refresh,
}: {
  item: Listing;
  refresh: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(operation: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await operation();
      await refresh();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      parsed = tariffBody.safeParse(priceForm(new FormData(form)));
    if (!parsed.success) {
      setError("Revisa el importe, la base de cobro y la vigencia.");
      return;
    }
    void run(async () => {
      await api(`/v1/market/listings/${item.id}/price-lists`, {
        method: "POST",
        schema: listing,
        ifMatch: item.rowVersion,
        body: parsed.data,
      });
      form.reset();
    });
  }
  return (
    <details className="border-t pt-3">
      <summary className="cursor-pointer text-sm font-medium underline">
        Tarifas
      </summary>
      <div className="mt-3 space-y-3">
        <FormError error={error} />
        <ul className="divide-y">
          {item.tariffs.map((term) => (
            <li className="space-y-1 py-2 text-sm" key={term.id}>
              <p>
                <strong>
                  {displayAmount(term.amount)} {term.currency}
                </strong>{" "}
                {chargeNames[term.chargeBasis]} · {term.status} ·{" "}
                {term.validFrom}
                {term.validUntil ? ` a ${term.validUntil}` : ""}
              </p>
              {term.status === "borrador" &&
                item.status !== "en_moderacion" && (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        api(`/v1/market/price-lists/${term.id}/activate`, {
                          method: "POST",
                          schema: listing,
                          ifMatch: term.rowVersion,
                        }),
                      )
                    }
                  >
                    Activar tarifa
                  </Button>
                )}
            </li>
          ))}
        </ul>
        {item.status !== "en_moderacion" && (
          <form onSubmit={add} className="grid items-end gap-3 sm:grid-cols-3">
            <PriceFields />
            <Button type="submit" disabled={busy}>
              Guardar nueva tarifa
            </Button>
          </form>
        )}
      </div>
    </details>
  );
}

export function SlotEditor({
  item,
  refresh,
}: {
  item: Listing;
  refresh: () => Promise<unknown>;
}) {
  const profile = useWorkspace();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "listing-slots",
      item.id,
    ],
    enabled: open,
    queryFn: ({ signal }) =>
      api(`/v1/market/listings/${item.id}/availability`, {
        schema: z.array(availabilitySlot),
        signal,
      }),
  });
  type Slot = z.input<typeof availabilityReplace>["slots"][number];
  const current =
    query.data?.map(({ start, end, capacity }) => ({ start, end, capacity })) ??
    [];
  const reserved = query.data?.some((slot) => Number(slot.committed) > 0);
  async function save(slots: Slot[]) {
    const input = availabilityReplace.safeParse({ slots });
    if (!input.success) {
      setError(input.error.issues[0]?.message ?? "Revisa las franjas.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/v1/market/listings/${item.id}/availability`, {
        method: "PUT",
        schema: z.array(availabilitySlot),
        ifMatch: item.rowVersion,
        body: input.data,
      });
      await Promise.all([query.refetch(), refresh()]);
    } catch (error) {
      setError(statusText(error));
    } finally {
      setBusy(false);
    }
  }
  function append(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const start = new Date(value(data, "start") + "-04:00"),
      end = new Date(value(data, "end") + "-04:00");
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
      setError("Indica el inicio y fin de la franja.");
      return;
    }
    void save([
      ...current,
      {
        start: start.toISOString(),
        end: end.toISOString(),
        capacity: value(data, "capacity"),
      },
    ]);
  }
  function time(input: string) {
    return new Date(input).toLocaleString("es-VE", {
      timeZone: "America/Caracas",
    });
  }
  return (
    <details
      className="border-t pt-3"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium underline">
        Disponibilidad
      </summary>
      <div className="mt-3 space-y-3">
        {query.isPending && open && <p role="status">Cargando franjas…</p>}
        <FormError
          error={error || (query.error ? statusText(query.error) : "")}
        />
        {query.data?.length === 0 && (
          <p className="text-sm">Aún no hay franjas.</p>
        )}
        <ul className="divide-y">
          {query.data?.map((slot, index) => (
            <li
              key={slot.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <p>
                {time(slot.start)} a {time(slot.end)} · Cupo {slot.capacity}
              </p>
              {!reserved && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void save(
                      current.filter((_, position) => position !== index),
                    )
                  }
                >
                  Quitar franja
                </Button>
              )}
            </li>
          ))}
        </ul>
        {reserved && (
          <p className="text-sm">Hay franjas con capacidad reservada.</p>
        )}
        {query.data && !reserved && (
          <form
            className="grid items-end gap-3 sm:grid-cols-3"
            onSubmit={append}
          >
            <Field
              label="Inicio (Caracas)"
              name="start"
              type="datetime-local"
              required
            />
            <Field
              label="Fin (Caracas)"
              name="end"
              type="datetime-local"
              required
            />
            <Field label="Cupo" name="capacity" inputMode="decimal" required />
            <Button type="submit" disabled={busy}>
              Agregar franja
            </Button>
          </form>
        )}
      </div>
    </details>
  );
}
