"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { newRate, rateResult } from "@repo/contracts/identity/catalogs";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";

export function ExchangeRates() {
  const profile = useWorkspace();
  const allowed = profile.permissions.includes("identity.catalog.manage");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const rates = useQuery({
    queryKey: [
      profile.active?.organizationId ?? null,
      profile.active?.recintoId ?? null,
      "exchange-rates",
    ],
    enabled: allowed,
    queryFn: ({ signal }) =>
      api("/v1/catalogs/exchange-rates", {
        schema: z.array(rateResult),
        signal,
      }),
  });

  async function run(operation: () => Promise<unknown>) {
    setPending(true);
    setError("");
    try {
      await operation();
      await rates.refetch();
    } catch (error) {
      setError(statusText(error));
    } finally {
      setPending(false);
    }
  }
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const documentId = value(values, "document").trim();
    const data = newRate.safeParse({
      fromCurrency: value(values, "from").trim().toUpperCase(),
      toCurrency: value(values, "to").trim().toUpperCase(),
      rate: value(values, "rate").trim(),
      validOn: value(values, "date"),
      source: value(values, "source"),
      ...(documentId ? { documentId } : {}),
    });
    if (!data.success) {
      setError(
        "Comprueba las monedas, el valor decimal, la fecha y la fuente.",
      );
      return;
    }
    void run(async () => {
      await api("/v1/catalogs/exchange-rates", {
        method: "POST",
        schema: rateResult,
        body: data.data,
      });
      form.reset();
    });
  }

  if (!allowed) return null;
  return (
    <section className="space-y-4 rounded-xl border p-5">
      <h2 className="font-semibold">Tasas de cambio</h2>
      <FormError
        error={error || (rates.error ? statusText(rates.error) : "")}
      />
      {rates.isPending && <p role="status">Cargando tasas…</p>}
      {rates.data?.length === 0 && (
        <p className="text-sm">Aún no hay tasas registradas.</p>
      )}
      <form className="grid gap-3 md:grid-cols-3" onSubmit={add}>
        <Field name="from" label="Moneda de origen" required maxLength={3} />
        <Field name="to" label="Moneda de destino" required maxLength={3} />
        <Field
          name="rate"
          label="Tasa (punto decimal)"
          inputMode="decimal"
          required
        />
        <Field name="date" label="Fecha de vigencia" type="date" required />
        <Field name="source" label="Fuente" required maxLength={200} />
        <Field name="document" label="Identificador de respaldo (opcional)" />
        <Button type="submit" disabled={pending}>
          Registrar tasa
        </Button>
      </form>
      <ul className="divide-y">
        {rates.data?.map((rate) => (
          <li key={rate.id} className="space-y-2 py-3 text-sm">
            <p>
              <strong>
                {rate.fromCurrency} → {rate.toCurrency}
              </strong>{" "}
              · {rate.rate} · {rate.validOn}
            </p>
            <p>
              {rate.source} ·{" "}
              {rate.approvedBy ? "Aprobada" : "Pendiente de aprobación"}
            </p>
            {!rate.approvedBy && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() =>
                  void run(() =>
                    api(`/v1/catalogs/exchange-rates/${rate.id}/approve`, {
                      method: "POST",
                      schema: rateResult,
                      ifMatch: rate.rowVersion,
                    }),
                  )
                }
              >
                Aprobar tasa
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
