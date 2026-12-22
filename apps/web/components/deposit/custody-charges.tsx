"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  charge,
  chargeInput,
  chargeOptions,
  chargeResult,
} from "@repo/contracts/agd/operations";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import {
  Pagination,
  QueryFeedback,
  usePurchasingScope,
} from "@/components/market/purchase-ui";
import { api } from "@/lib/api/client";

type Charge = z.output<typeof charge>;
const statuses = {
  calculado: "Calculado",
  aprobado: "Aprobado",
  facturado: "Facturado",
  anulado: "Anulado",
};
const number = new Intl.NumberFormat("es-VE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const money = (amount: string, currency: string) =>
  `${number.format(Number(amount))} ${currency}`;

export function CustodyCharges({ contractId }: { contractId: string }) {
  const { scope, profile } = usePurchasingScope();
  const client = useQueryClient();
  const [cursor, setCursor] = useState<string>();
  const canManage =
    profile.permissions.includes("agd.charge.manage") &&
    profile.memberships.some(
      (member) =>
        member.kind === "agd" &&
        member.organizationId === profile.active?.organizationId,
    );
  const key = [...scope, "custody-charges", contractId];
  const listing = useQuery({
    queryKey: [...key, cursor],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api(
        `/v1/agd/contracts/${contractId}/charges?limit=15${cursor ? "&cursor=" + cursor : ""}`,
        { schema: pageOf(charge), signal },
      ),
  });
  const options = useQuery({
    enabled: canManage,
    queryKey: [...scope, "charge-rates", contractId],
    queryFn: ({ signal }) =>
      api(`/v1/agd/contracts/${contractId}/charge-rates`, {
        schema: chargeOptions,
        signal,
      }),
  });
  const calculate = useMutation({
    mutationFn: (form: FormData) =>
      api("/v1/agd/charges/calculate", {
        method: "POST",
        schema: chargeResult,
        body: chargeInput.parse({
          contractId,
          from: value(form, "from"),
          through: value(form, "through"),
          rateIds: form.getAll("rates"),
        }),
      }),
    onSuccess: async () => {
      setCursor(undefined);
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const approve = useMutation({
    mutationFn: (item: Charge) =>
      api(`/v1/agd/charges/${item.id}/approve`, {
        method: "POST",
        ifMatch: item.rowVersion,
        schema: charge,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const [selectedRates, setSelectedRates] = useState<string[]>([]);
  const error = calculate.error ?? approve.error;
  return (
    <section
      className="grid gap-4 border-t pt-4"
      aria-label="Cargos de custodia"
    >
      <h3 className="font-semibold">Cargos de custodia</h3>
      {canManage && (
        <>
          <QueryFeedback
            pending={options.isPending}
            error={options.error}
            empty={options.data?.rates.length === 0}
          >
            Este contrato no tiene tarifas de almacenaje o entrada.
          </QueryFeedback>
          {!!options.data?.rates.length && (
            <form
              className="grid gap-3 rounded-lg border p-3"
              onSubmit={(event) => {
                event.preventDefault();
                calculate.mutate(new FormData(event.currentTarget));
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field name="from" label="Desde" type="date" required />
                <Field
                  name="through"
                  label="Hasta, inclusive"
                  type="date"
                  required
                />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">
                  Tarifas por aplicar
                </legend>
                {options.data.rates.map((rate) => (
                  <label
                    className="flex items-start gap-2 text-sm"
                    key={rate.id}
                  >
                    <input
                      type="checkbox"
                      name="rates"
                      value={rate.id}
                      className="mt-0.5"
                      checked={selectedRates.includes(rate.id)}
                      onChange={(event) =>
                        setSelectedRates(
                          event.target.checked
                            ? [...selectedRates, rate.id]
                            : selectedRates.filter((id) => id !== rate.id),
                        )
                      }
                    />
                    <span>
                      {rate.concept} ·{" "}
                      {rate.chargeBasis === "unidad_dia"
                        ? "Almacenaje por día"
                        : "Entrada por unidad"}{" "}
                      · {rate.unitPrice} {options.data.currency}
                    </span>
                  </label>
                ))}
              </fieldset>
              <Button
                type="submit"
                className="justify-self-start"
                disabled={!selectedRates.length || calculate.isPending}
              >
                Calcular cargos
              </Button>
            </form>
          )}
        </>
      )}
      {calculate.data && (
        <p role="status" className="rounded-lg bg-muted/60 p-3 text-sm">
          Total calculado{" "}
          <strong>
            {money(calculate.data.total, calculate.data.currency)}
          </strong>{" "}
          · {calculate.data.items.length} cargos
        </p>
      )}
      <FormError error={error ? statusText(error) : ""} />
      <QueryFeedback
        pending={listing.isPending}
        error={listing.error}
        empty={listing.data?.items.length === 0}
      >
        Todavía no hay cargos para el contrato.
      </QueryFeedback>
      <ul className="divide-y">
        {listing.data?.items.map((item) => (
          <li key={item.id} className="grid gap-2 py-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <p className="font-medium">{item.concept}</p>
                <p className="text-muted-foreground">
                  {item.custodyCode} · {statuses[item.status]}
                </p>
              </div>
              <strong>{money(item.amount, item.currency)}</strong>
            </div>
            <p>
              {item.from && item.through
                ? `${item.from} al ${item.through} · ${item.days} días cobrables`
                : `${item.quantity} unidades recibidas`}
            </p>
            {item.calculation.segments.length > 0 && (
              <details>
                <summary className="cursor-pointer text-muted-foreground underline underline-offset-4">
                  Ver tramos de cálculo
                </summary>
                <ul className="mt-2 space-y-1">
                  {item.calculation.segments.map((segment) => (
                    <li key={segment.from}>
                      {segment.from} al {segment.through} · {segment.quantity}{" "}
                      unidades × {segment.days} días × {item.unitPrice}{" "}
                      {item.currency}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {canManage && item.status === "calculado" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-self-start"
                disabled={approve.isPending}
                onClick={() => approve.mutate(item)}
              >
                Aprobar cargo
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Pagination
        cursor={cursor}
        next={listing.data?.nextCursor}
        change={setCursor}
      />
    </section>
  );
}
