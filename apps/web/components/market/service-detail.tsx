"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { publicListing } from "@repo/contracts/market/catalog";
import { purchasableListing } from "@repo/contracts/market/purchasing";
import { AddListingToCart } from "./cart-workspace";
import { Button } from "@repo/ui/components/button";
import { MagicCard } from "@repo/ui/components/magic-card";
import {
  IconArrowUpRight,
  IconBuildingWarehouse,
  IconFileText,
  IconHeart,
  IconReceipt,
} from "@repo/ui/components/portal-icons";
import { Reveal } from "@/components/portal/reveal";
import { Field, FormError, statusText, value } from "@/components/forms/fields";
import { api, ApiError } from "@/lib/api/client";
import { categoryPhoto, chargeNames, displayAmount } from "./catalog";

const favoriteList = z.array(z.object({ slug: z.string(), title: z.string() }));
function estimate(
  event: FormEvent<HTMLFormElement>,
  rate: NonNullable<z.output<typeof publicListing>["tariff"]>,
) {
  const form = new FormData(event.currentTarget);
  const quantity =
    rate.chargeBasis === "servicio" ? "1" : value(form, "quantity");
  const days = rate.chargeBasis === "unidad_dia" ? value(form, "days") : "1";
  if (
    !/^\d{1,14}(?:\.\d{1,4})?$/.test(quantity) ||
    !/^\d{1,4}$/.test(days) ||
    Number(days) < 1
  )
    return { error: "Revisa la cantidad y los días." };
  function integer(input: string, scale: number) {
    const [whole = "0", decimal = ""] = input.split(".");
    return BigInt(whole + decimal.padEnd(scale, "0"));
  }
  const size = integer(quantity, 4);
  if (size < integer(rate.minimum, 4))
    return { error: `La cantidad mínima es ${rate.minimum}.` };
  const scaled = size * BigInt(days) * integer(rate.amount, 6);
  const cents = (scaled + 50_000_000n) / 100_000_000n;
  return {
    total: displayAmount(
      `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`,
    ),
  };
}

export function ServiceDetail({ slug }: { slug: string }) {
  const [error, setError] = useState("");
  const [total, setTotal] = useState<string>();
  const [busy, setBusy] = useState(false);
  const detail = useQuery({
    queryKey: [null, null, "market-service", slug],
    queryFn: ({ signal }) =>
      api(`/v1/market/services/${encodeURIComponent(slug)}`, {
        schema: purchasableListing,
        signal,
      }),
  });
  const saved = useQuery({
    queryKey: [null, null, "market-favorites"],
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await api("/v1/market/favorites", {
          schema: favoriteList,
          signal,
        });
      } catch (failure) {
        if (failure instanceof ApiError && failure.status === 401) return null;
        throw failure;
      }
    },
  });
  const favorite = !!saved.data?.some((item) => item.slug === slug);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await api(`/v1/market/favorites/${encodeURIComponent(slug)}`, {
        method: favorite ? "DELETE" : "PUT",
        schema: z.void(),
      });
      await saved.refetch();
    } catch (failure) {
      setError(statusText(failure));
    } finally {
      setBusy(false);
    }
  }

  const item = detail.data;
  const price = item?.tariff;
  return (
    <main className="min-h-[80vh] bg-[#f1f5f8] text-agd-ink">
      <div className="mx-auto max-w-7xl px-5 pt-6 pb-12 sm:px-8 sm:pt-8">
        <nav
          aria-label="Ruta del servicio"
          className="mb-5 flex flex-wrap items-center gap-2 text-sm text-slate-600"
        >
          <Link
            href="/buscar"
            className="font-semibold text-teal-800 hover:underline"
          >
            ← Volver al catálogo
          </Link>
          {item && (
            <>
              <span aria-hidden="true">/</span>
              <Link
                href={`/categorias/${item.category.slug}`}
                className="hover:underline"
              >
                {item.category.name}
              </Link>
            </>
          )}
        </nav>
        {detail.isPending && <p role="status">Cargando servicio…</p>}
        <FormError error={detail.error ? statusText(detail.error) : ""} />
        {item && (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(320px,360px)] lg:gap-7">
            <Reveal className="min-w-0 space-y-5">
              <header className="relative isolate flex min-h-[19rem] flex-col justify-end overflow-hidden rounded-2xl bg-agd-night p-5 text-white sm:min-h-[24rem] sm:p-8">
                <Image
                  src={categoryPhoto(item.category.slug)}
                  alt=""
                  fill
                  preload
                  sizes="(min-width: 1024px) 66vw, 100vw"
                  className="-z-20 object-cover object-center"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 -z-10 bg-linear-to-t from-[#061725] via-[#061725]/77 via-42% to-[#061725]/10"
                />
                <span className="absolute top-4 right-4 rounded bg-agd-night/95 px-2 py-1 text-xs text-white">
                  Imagen ilustrativa
                </span>
                <p className="mb-3 w-fit rounded-md bg-teal-200 px-2.5 py-1 text-xs font-semibold text-teal-950">
                  {item.category.name}
                </p>
                <h1 className="max-w-[23ch] text-3xl leading-tight font-semibold tracking-[-0.04em] text-pretty wrap-anywhere sm:text-5xl">
                  {item.title}
                </h1>
              </header>
              <Link
                href={`/agd/${item.seller.slug}`}
                className="group flex min-w-0 items-center gap-3 rounded-xl border border-agd-line bg-white p-4 hover:border-teal-500 sm:p-5"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-teal-50 text-teal-800">
                  <IconBuildingWarehouse size={23} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 wrap-anywhere">
                  <span className="block text-xs text-slate-600">
                    Prestador
                  </span>
                  <strong className="font-semibold">
                    {item.seller.headline}
                  </strong>
                </span>
                <IconArrowUpRight
                  size={18}
                  aria-hidden="true"
                  className="shrink-0 text-teal-800"
                />
              </Link>
            </Reveal>
            <aside
              aria-label="Contratar servicio"
              className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"
            >
              <MagicCard
                gradientFrom="#59dfc3"
                gradientTo="#1f617d"
                className="rounded-2xl"
              >
                <div className="grid gap-4 overflow-hidden rounded-[inherit] bg-white p-5 sm:p-6">
                  <div className="flex items-center gap-2 text-sm font-semibold text-teal-800">
                    <IconReceipt size={20} aria-hidden="true" /> Contratación
                  </div>
                  {price ? (
                    <>
                      <h2 className="text-sm font-medium text-slate-600">
                        Tarifa
                      </h2>
                      <p className="-mt-3 text-3xl font-semibold tabular-nums">
                        {displayAmount(price.amount)} {price.currency}
                      </p>
                      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm">
                        <dt>Base de cobro</dt>
                        <dd>{chargeNames[price.chargeBasis]}</dd>
                        <dt>Unidad</dt>
                        <dd>{item.uomCode}</dd>
                        <dt>Vigente desde</dt>
                        <dd>
                          <time dateTime={price.validFrom}>
                            {price.validFrom}
                          </time>
                        </dd>
                        <dt>Vigente hasta</dt>
                        <dd>
                          {price.validUntil ? (
                            <time dateTime={price.validUntil}>
                              {price.validUntil}
                            </time>
                          ) : (
                            "Indefinida"
                          )}
                        </dd>
                      </dl>
                      {price.chargeBasis !== "servicio" && (
                        <form
                          className="space-y-3 border-t pt-4"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const result = estimate(event, price);
                            setError(result.error ?? "");
                            setTotal(result.total);
                          }}
                        >
                          <h3 className="font-medium">Estimar importe</h3>
                          <Field
                            label="Cantidad"
                            name="quantity"
                            inputMode="decimal"
                            defaultValue={price.minimum}
                            required
                          />
                          {price.chargeBasis === "unidad_dia" && (
                            <Field
                              label="Días"
                              name="days"
                              type="number"
                              min={1}
                              max={9999}
                              defaultValue={1}
                              required
                            />
                          )}
                          <Button type="submit" variant="outline">
                            Calcular estimado
                          </Button>
                          {total && (
                            <p role="status" className="font-medium">
                              Estimado {total} {price.currency}
                            </p>
                          )}
                        </form>
                      )}
                    </>
                  ) : (
                    <div className="space-y-2">
                      <h2 className="text-2xl font-semibold tracking-tight">
                        {item.mode === "cotizacion"
                          ? "Precio por cotización"
                          : "La tarifa está fuera de vigencia"}
                      </h2>
                      <p className="text-sm leading-relaxed text-slate-600">
                        Comparte los detalles de tu operación con el prestador
                        para recibir una propuesta.
                      </p>
                    </div>
                  )}
                  <FormError error={error} />
                  {price && <AddListingToCart listing={item} />}
                  <Button
                    asChild
                    variant={price ? "outline" : "default"}
                    className={
                      price
                        ? "h-11"
                        : "h-11 bg-teal-700 text-white hover:bg-teal-800"
                    }
                  >
                    <Link
                      href={`/app/compras?${new URLSearchParams({ prestador: item.seller.slug, servicio: item.title })}`}
                    >
                      Solicitar cotización
                      <IconArrowUpRight size={17} aria-hidden="true" />
                    </Link>
                  </Button>
                  {saved.data && (
                    <Button
                      type="button"
                      variant="outline"
                      aria-pressed={favorite}
                      disabled={busy}
                      onClick={() => void toggle()}
                    >
                      {favorite
                        ? "Quitar de favoritos"
                        : "Guardar en favoritos"}
                    </Button>
                  )}
                  {saved.data === null && (
                    <Link
                      href={`/conectarse?volver=${encodeURIComponent(`/servicios/${slug}`)}`}
                      className="flex items-center justify-center gap-2 border-t pt-4 text-center text-sm font-medium text-teal-800 underline-offset-4 hover:underline"
                    >
                      <IconHeart
                        size={17}
                        className="shrink-0"
                        aria-hidden="true"
                      />
                      Inicia sesión para guardar favoritos
                    </Link>
                  )}
                </div>
              </MagicCard>
            </aside>
            <section className="space-y-3 lg:col-start-1 lg:row-start-2 rounded-xl border border-agd-line bg-white p-5 sm:p-7">
              <h2 className="flex items-center gap-2 text-xl font-semibold">
                <IconFileText
                  size={21}
                  aria-hidden="true"
                  className="text-teal-800"
                />
                Descripción del servicio
              </h2>
              <p className="max-w-[66ch] whitespace-pre-line wrap-anywhere text-slate-700">
                {item.description}
              </p>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
