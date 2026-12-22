"use client";
import { ModuleTitle } from "@/components/shell/module-title";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import {
  cart,
  invitationRecord,
  quotation,
  quotationBody,
  receivedRfq,
  rfqBody,
  rfqDetail,
  rfqRecord,
  supplierOption,
} from "@repo/contracts/market/purchasing";
import { Button } from "@repo/ui/components/button";
import { Field, FormError, inputStyle, value } from "@/components/forms/fields";
import { api } from "@/lib/api/client";
import { chargeNames, displayAmount } from "./catalog";
import { BuyerOrders } from "./order-workspace";
import {
  instant,
  localTime,
  Pagination,
  QueryFeedback,
  usePurchaseAction,
  usePurchasingScope,
} from "./purchase-ui";

type Quote = z.output<typeof quotation>;
const labels: Record<string, string> = {
  abierta: "Abierta",
  respondida: "Respondida",
  adjudicada: "Adjudicada",
  vencida: "Vencida",
  cancelada: "Cancelada",
  enviada: "Enviada",
  cerrada: "Cerrada",
  declinada: "Declinada",
  emitida: "Emitida",
  reemplazada: "Reemplazada",
  aceptada: "Aceptada",
  rechazada: "Rechazada",
};

function NoteField({
  name,
  label,
  placeholder,
}: {
  name: string;
  label: string;
  placeholder?: string;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <textarea
        className={inputStyle}
        name={name}
        required
        minLength={3}
        maxLength={4000}
        rows={4}
        placeholder={placeholder}
      />
    </label>
  );
}
function QuoteSummary({
  quote,
  showSupplier = true,
}: {
  quote: Quote;
  showSupplier?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <p className="font-semibold">
            {showSupplier ? quote.supplier : quote.code}
          </p>
          <p className="text-sm text-muted-foreground">
            Versión {quote.version} · {labels[quote.status]}
          </p>
        </div>
        <p className="font-semibold">
          {displayAmount(quote.total)} {quote.currency}
        </p>
      </div>
      <p className="text-sm">Vigente hasta {localTime(quote.validUntil)}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{quote.terms}</p>
      <ul className="divide-y rounded-lg border">
        {quote.lines.map((line) => (
          <li
            className="flex flex-wrap justify-between gap-2 p-3 text-sm"
            key={line.id}
          >
            <div>
              <p className="font-medium">{line.description}</p>
              <p className="text-muted-foreground">
                {line.quantity}
                {line.days ? ` · ${line.days} día(s)` : ""} ·{" "}
                {displayAmount(line.unitPrice)} {quote.currency}{" "}
                {chargeNames[line.chargeBasis]}
              </p>
            </div>
            <p className="font-medium">
              {displayAmount(line.total)} {quote.currency}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RequestForm({
  seller,
  service,
  saved,
}: {
  seller?: string;
  service?: string;
  saved: (id: string) => Promise<void>;
}) {
  const { scope } = usePurchasingScope();
  const action = usePurchaseAction();
  const suppliers = useQuery({
    queryKey: [...scope, "rfq-suppliers"],
    queryFn: ({ signal }) =>
      api("/v1/market/quote-suppliers", {
        schema: z.array(supplierOption),
        signal,
      }),
  });
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string[]>(seller ? [seller] : []);
  const search = filter
    .toLocaleLowerCase("es-VE")
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  const options = suppliers.data?.filter(
    (item) =>
      selected.includes(item.slug) ||
      item.headline
        .toLocaleLowerCase("es-VE")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .includes(search),
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const input = rfqBody.safeParse({
      subject: value(data, "subject"),
      requirements: value(data, "requirements"),
      respondBy: instant(value(data, "deadline")),
      sellers: selected,
    });
    if (!input.success) {
      action.setMessage(
        "Completa los requisitos, la fecha y de uno a diez prestadores.",
      );
      return;
    }
    void action.run(async () => {
      const result = await api("/v1/market/rfqs", {
        method: "POST",
        schema: rfqDetail,
        body: input.data,
      });
      form.reset();
      setSelected([]);
      await saved(result.id);
    });
  }
  return (
    <form
      onSubmit={submit}
      className="grid max-w-3xl gap-4 rounded-xl border p-5"
    >
      <h2 className="text-xl font-semibold">Solicitar cotización</h2>
      <Field
        label="Asunto"
        name="subject"
        maxLength={180}
        required
        defaultValue={service}
      />
      <NoteField
        label="Requisitos del servicio"
        name="requirements"
        placeholder="Cantidad, fechas y condiciones de atención"
      />
      <Field
        label="Responder antes de (Caracas)"
        name="deadline"
        type="datetime-local"
        required
      />
      <fieldset className="space-y-3 rounded-lg border p-3">
        <legend className="px-1 font-medium">Prestadores invitados</legend>
        <Field
          label="Buscar prestador"
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        <QueryFeedback
          pending={suppliers.isPending}
          error={suppliers.error}
          empty={options?.length === 0}
        >
          No hay prestadores con este nombre.
        </QueryFeedback>
        <ul className="max-h-56 space-y-2 overflow-auto">
          {options?.map((item) => (
            <li key={item.slug}>
              <label className="flex items-start gap-2 rounded p-1 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.includes(item.slug)}
                  disabled={
                    selected.length >= 10 && !selected.includes(item.slug)
                  }
                  onChange={(event) =>
                    setSelected((list) =>
                      event.target.checked
                        ? [...list, item.slug]
                        : list.filter((slug) => slug !== item.slug),
                    )
                  }
                />
                <span>
                  {item.headline}{" "}
                  <span className="text-muted-foreground">
                    · {item.coverage.join(", ")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">
          {selected.length} de 10 seleccionados
        </p>
      </fieldset>
      <FormError error={action.message} />
      <Button type="submit" disabled={action.busy}>
        Enviar solicitud
      </Button>
    </form>
  );
}

function BuyerRequests({
  seller,
  service,
}: {
  seller?: string;
  service?: string;
}) {
  const { profile, scope } = usePurchasingScope();
  const cache = useQueryClient();
  const action = usePurchaseAction();
  const [cursor, setCursor] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const [added, setAdded] = useState<string>();
  const query = useQuery({
    queryKey: [...scope, "rfqs", cursor],
    queryFn: ({ signal }) =>
      api(cursor ? `/v1/market/rfqs?cursor=${cursor}` : "/v1/market/rfqs", {
        schema: pageOf(rfqRecord),
        signal,
      }),
  });
  const detail = useQuery({
    queryKey: [...scope, "rfq", selected],
    enabled: !!selected,
    queryFn: ({ signal }) =>
      api(`/v1/market/rfqs/${selected}`, { schema: rfqDetail, signal }),
  });
  const request = detail.data;
  const quotes = request?.quotations ?? [];
  const sorted = [...quotes].sort(
    (a, b) =>
      a.currency.localeCompare(b.currency) ||
      a.supplier.localeCompare(b.supplier) ||
      b.version - a.version,
  );
  async function refreshed() {
    await Promise.all([query.refetch(), detail.refetch()]);
  }
  return (
    <section className="space-y-5">
      <RequestForm
        seller={seller}
        service={service}
        saved={async (id) => {
          setSelected(id);
          setCursor(undefined);
          await query.refetch();
        }}
      />
      <div className="grid gap-5 xl:grid-cols-[minmax(240px,1fr)_minmax(0,2fr)]">
        <section className="space-y-3 rounded-xl border p-4">
          <h2 className="text-xl font-semibold">Solicitudes de la empresa</h2>
          <QueryFeedback
            pending={query.isPending}
            error={query.error}
            empty={query.data?.items.length === 0}
          >
            Todavía no hay solicitudes.
          </QueryFeedback>
          <ul className="divide-y">
            {query.data?.items.map((item) => (
              <li key={item.id} className="py-2">
                <button
                  type="button"
                  className="w-full rounded-md p-2 text-left hover:bg-muted"
                  aria-pressed={selected === item.id}
                  onClick={() => setSelected(item.id)}
                >
                  <span className="block font-medium">{item.subject}</span>
                  <span className="text-sm text-muted-foreground">
                    {item.code} · {labels[item.status]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination
            cursor={cursor}
            next={query.data?.nextCursor}
            change={setCursor}
          />
        </section>
        <section className="space-y-4">
          {selected ? (
            <QueryFeedback pending={detail.isPending} error={detail.error} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Selecciona una solicitud para comparar cotizaciones.
            </p>
          )}
          {request && (
            <>
              <div className="space-y-2 rounded-xl border p-5">
                <h2 className="text-xl font-semibold">{request.subject}</h2>
                <p className="text-sm">
                  {labels[request.status]} · Respuesta hasta{" "}
                  {localTime(request.respondBy)}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {request.requirements}
                </p>
                <ul className="flex flex-wrap gap-2 text-sm">
                  {request.invitations.map((item) => (
                    <li className="rounded-lg bg-muted p-2" key={item.id}>
                      {item.supplier} · {labels[item.status]}
                    </li>
                  ))}
                </ul>
                {["abierta", "respondida"].includes(request.status) && (
                  <Button
                    variant="outline"
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await api(`/v1/market/rfqs/${request.id}/cancel`, {
                          method: "POST",
                          schema: rfqDetail,
                          ifMatch: request.rowVersion,
                        });
                        await refreshed();
                      })
                    }
                  >
                    Cancelar solicitud
                  </Button>
                )}
              </div>
              <FormError error={action.message} />
              {sorted.length === 0 ? (
                <p>Sin cotizaciones recibidas.</p>
              ) : (
                <h3 className="text-lg font-semibold">
                  Cotizaciones por prestador y moneda
                </h3>
              )}
              {sorted.map((quote) => (
                <article
                  key={quote.id}
                  className="space-y-3 rounded-xl border p-5"
                >
                  <QuoteSummary quote={quote} />
                  {quote.status === "emitida" &&
                    request.status === "respondida" &&
                    profile.permissions.includes("market.quotation.accept") && (
                      <Button
                        disabled={action.busy}
                        onClick={() =>
                          void action.run(async () => {
                            await api(
                              `/v1/market/quotations/${quote.id}/accept`,
                              {
                                method: "POST",
                                schema: rfqDetail,
                                ifMatch: quote.rowVersion,
                              },
                            );
                            await refreshed();
                          })
                        }
                      >
                        Aceptar esta versión
                      </Button>
                    )}
                  {quote.status === "aceptada" &&
                    profile.permissions.includes("market.cart.manage") &&
                    (added === quote.id ? (
                      <p role="status" className="text-sm">
                        Cotización agregada.{" "}
                        <Link className="underline" href="/carrito">
                          Ver carrito
                        </Link>
                      </p>
                    ) : (
                      <Button
                        disabled={action.busy}
                        onClick={() =>
                          void action.run(async () => {
                            await api("/v1/market/cart/items", {
                              method: "POST",
                              schema: cart,
                              body: {
                                source: "quotation",
                                quotationId: quote.id,
                              },
                            });
                            await cache.invalidateQueries({
                              queryKey: [...scope, "market-cart"],
                            });
                            setAdded(quote.id);
                          })
                        }
                      >
                        Agregar cotización al carrito
                      </Button>
                    ))}
                </article>
              ))}
            </>
          )}
        </section>
      </div>
    </section>
  );
}

export function BuyerWorkspace({
  seller,
  service,
  orderId,
}: {
  seller?: string;
  service?: string;
  orderId?: string;
}) {
  const { profile } = usePurchasingScope();
  const showRequests = profile.permissions.includes("market.rfq.create");
  const showOrders = profile.permissions.includes("market.order.read");
  return (
    <section className="space-y-7">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <ModuleTitle>Compras</ModuleTitle>
        <div className="flex flex-wrap gap-4 text-sm">
          {showOrders && (
            <Link href="/app/compras#pedidos" className="underline">
              Pedidos
            </Link>
          )}
          {profile.permissions.includes("market.cart.manage") && (
            <Link href="/carrito" className="underline">
              Carrito
            </Link>
          )}
        </div>
      </header>
      {!showRequests && !showOrders && (
        <p>Selecciona una empresa con permiso para compras.</p>
      )}
      {!orderId && showRequests && (
        <BuyerRequests seller={seller} service={service} />
      )}
      {showOrders && <BuyerOrders selected={orderId} />}
      {orderId && (
        <Link href="/app/compras" className="text-sm underline">
          Volver a Compras
        </Link>
      )}
    </section>
  );
}

function QuoteForm({
  invitation,
  refresh,
}: {
  invitation: z.output<typeof receivedRfq>;
  refresh: () => Promise<unknown>;
}) {
  const action = usePurchaseAction();
  const [lines, setLines] = useState([1]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget,
      data = new FormData(form);
    const input = quotationBody.safeParse({
      currency: value(data, "currency"),
      validUntil: instant(value(data, "until")),
      terms: value(data, "terms"),
      lines: lines.map((id) => {
        const basis = value(data, `basis-${id}`);
        return {
          description: value(data, `description-${id}`),
          chargeBasis: basis,
          quantity: value(data, `quantity-${id}`),
          days:
            basis === "unidad_dia" ? Number(value(data, `days-${id}`)) : null,
          unitPrice: value(data, `price-${id}`),
        };
      }),
    });
    if (!input.success) {
      action.setMessage(
        input.error.issues[0]?.message ?? "Revisa los datos de la cotización.",
      );
      return;
    }
    void action.run(async () => {
      await api(`/v1/market/rfq-invitations/${invitation.id}/quotations`, {
        method: "POST",
        schema: receivedRfq,
        ifMatch: invitation.rowVersion,
        body: input.data,
      });
      form.reset();
      setLines([1]);
      await refresh();
    });
  }
  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border p-5">
      <h2 className="text-xl font-semibold">
        {invitation.quotations.length
          ? "Emitir nueva versión"
          : "Emitir cotización"}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">
          Moneda
          <select name="currency" className={inputStyle}>
            <option value="USD">USD</option>
            <option value="VES">VES</option>
            <option value="UM">UM</option>
          </select>
        </label>
        <Field
          label="Vigente hasta (Caracas)"
          name="until"
          type="datetime-local"
          required
        />
      </div>
      <NoteField label="Condiciones de la cotización" name="terms" />
      {lines.map((id, index) => (
        <fieldset
          key={id}
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
        >
          <legend className="px-1 text-sm font-medium">
            Línea {index + 1}
          </legend>
          <Field
            label="Descripción de la línea"
            name={`description-${id}`}
            maxLength={180}
            required
          />
          <label className="grid gap-1 text-sm">
            Base de cobro
            <select name={`basis-${id}`} className={inputStyle}>
              {Object.entries(chargeNames).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Field
            label="Cantidad cotizada"
            name={`quantity-${id}`}
            inputMode="decimal"
            defaultValue="1"
            required
          />
          <Field
            label="Días (para cobro por unidad y día)"
            name={`days-${id}`}
            type="number"
            min={1}
            max={3660}
          />
          <Field
            label="Precio unitario"
            name={`price-${id}`}
            inputMode="decimal"
            required
          />
          {lines.length > 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setLines((list) => list.filter((line) => line !== id))
              }
            >
              Quitar línea {index + 1}
            </Button>
          )}
        </fieldset>
      ))}
      <FormError error={action.message} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={lines.length >= 50}
          onClick={() => setLines((list) => [...list, Math.max(...list) + 1])}
        >
          Agregar línea
        </Button>
        <Button type="submit" disabled={action.busy}>
          Enviar cotización
        </Button>
      </div>
    </form>
  );
}

export function SupplierQuotations() {
  const { profile, scope } = usePurchasingScope();
  const allowed = profile.permissions.includes("market.quotation.issue");
  const [selected, setSelected] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const list = useQuery({
    enabled: allowed,
    queryKey: [...scope, "rfq-invitations", cursor],
    queryFn: ({ signal }) =>
      api(
        cursor
          ? `/v1/market/rfq-invitations?cursor=${cursor}`
          : "/v1/market/rfq-invitations",
        { schema: pageOf(invitationRecord), signal },
      ),
  });
  const detail = useQuery({
    enabled: allowed && !!selected,
    queryKey: [...scope, "rfq-invitation", selected],
    queryFn: ({ signal }) =>
      api(`/v1/market/rfq-invitations/${selected}`, {
        schema: receivedRfq,
        signal,
      }),
  });
  const record = detail.data;
  return (
    <section className="space-y-5">
      <ModuleTitle>Cotizaciones recibidas</ModuleTitle>
      {!allowed ? (
        <p>Tu rol no tiene acceso a las solicitudes de prestadores.</p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)]">
          <section className="space-y-3 rounded-xl border p-4">
            <h2 className="font-semibold">Solicitudes recibidas</h2>
            <QueryFeedback
              pending={list.isPending}
              error={list.error}
              empty={list.data?.items.length === 0}
            >
              Todavía no hay solicitudes.
            </QueryFeedback>
            <ul className="divide-y">
              {list.data?.items.map((item) => (
                <li className="py-2" key={item.id}>
                  <button
                    type="button"
                    className="w-full rounded p-2 text-left hover:bg-muted"
                    aria-pressed={selected === item.id}
                    onClick={() => setSelected(item.id)}
                  >
                    <span className="block font-medium">{item.subject}</span>
                    <span className="text-sm text-muted-foreground">
                      {item.code} · {labels[item.status]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Pagination
              cursor={cursor}
              next={list.data?.nextCursor}
              change={setCursor}
            />
          </section>
          <section className="space-y-4">
            {selected && (
              <QueryFeedback pending={detail.isPending} error={detail.error} />
            )}
            {record && (
              <>
                <article className="space-y-2 rounded-xl border p-5">
                  <h2 className="text-xl font-semibold">{record.subject}</h2>
                  <p className="text-sm">
                    Responder antes de {localTime(record.respondBy)} ·{" "}
                    {labels[record.status]}
                  </p>
                  <p className="whitespace-pre-wrap break-words">
                    {record.requirements}
                  </p>
                </article>
                {["enviada", "respondida"].includes(record.status) &&
                  !record.quotations.some(
                    (quote) => quote.status === "aceptada",
                  ) && (
                    <QuoteForm
                      key={record.id + "-" + record.rowVersion}
                      invitation={record}
                      refresh={async () => {
                        await Promise.all([list.refetch(), detail.refetch()]);
                      }}
                    />
                  )}
                {record.quotations.map((quote) => (
                  <article key={quote.id} className="rounded-xl border p-5">
                    <QuoteSummary quote={quote} showSupplier={false} />
                  </article>
                ))}
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
