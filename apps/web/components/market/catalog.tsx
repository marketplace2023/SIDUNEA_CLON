"use client";

import Image from "next/image";
import {
  IconArrowUpRight,
  IconSearch,
  IconX,
} from "@repo/ui/components/portal-icons";
import Link from "next/link";
import { PortMap } from "./port-map";
import { MagicCard } from "@repo/ui/components/magic-card";
import { Reveal } from "@/components/portal/reveal";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  category,
  publicListing,
  publicSeller,
} from "@repo/contracts/market/catalog";
import { pageOf } from "@repo/contracts/common/page";
import { Button } from "@repo/ui/components/button";
import {
  Field,
  FormError,
  inputStyle,
  statusText,
} from "@/components/forms/fields";
import { api } from "@/lib/api/client";

type Listing = z.output<typeof publicListing>;
export const chargeNames = {
  unidad: "por unidad",
  unidad_dia: "por unidad y día",
  servicio: "por servicio",
  peso: "por peso",
};

export function displayAmount(amount: string) {
  const [whole = "0", fraction = ""] = amount.split(".");
  const decimals = fraction.replace(/0+$/, "").padEnd(2, "0");
  return `${BigInt(whole).toLocaleString("es-VE")},${decimals}`;
}

export function useCategories() {
  return useQuery({
    queryKey: [null, null, "market-categories"],
    queryFn: ({ signal }) =>
      api("/v1/market/categories", { schema: z.array(category), signal }),
  });
}
export function CatalogSearch({
  query = "",
  prominent = false,
}: {
  query?: string;
  prominent?: boolean;
}) {
  return (
    <form
      action="/buscar"
      className={
        prominent
          ? "grid gap-2 sm:flex sm:items-end"
          : "flex flex-wrap items-end gap-3"
      }
    >
      <div className="min-w-0 flex-1 text-foreground">
        {prominent ? (
          <input
            className={inputStyle + " h-12 border-[#bacbe0] bg-white"}
            type="search"
            name="q"
            aria-label="Servicio o palabra clave"
            placeholder="Almacenaje, transporte, terminal…"
            maxLength={140}
            defaultValue={query}
          />
        ) : (
          <Field
            name="q"
            label="Servicio o palabra clave"
            type="search"
            maxLength={140}
            defaultValue={query}
          />
        )}
      </div>
      <Button
        type="submit"
        size={prominent ? "lg" : "default"}
        className={prominent ? "h-12 bg-[#083d91] hover:bg-[#062e70]" : ""}
      >
        Buscar servicios
      </Button>
    </form>
  );
}

const categoryPhotos: Record<string, string> = {
  almacenaje: "warehouse",
  "operaciones-de-almacen": "scanner",
  "servicios-de-terminal": "terminal",
  transporte: "truck",
  "servicios-aduaneros": "customs",
  "cumplimiento-fiscal": "finance",
  formacion: "training",
  "otros-servicios": "port",
};

export function categoryPhoto(slug: string) {
  return `/portada/${categoryPhotos[slug] ?? "port"}.webp`;
}

export function Categories() {
  const categories = useCategories();
  return (
    <section
      id="categorias"
      className="scroll-mt-6 space-y-4"
      aria-label="Categorías del catálogo"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">
          Explora por categoría
        </h2>
        <Link
          href="/buscar"
          className="text-sm font-medium text-blue-700 underline-offset-4 hover:underline"
        >
          Ver todos los servicios
        </Link>
      </div>
      {categories.isPending && <p role="status">Cargando categorías…</p>}
      <FormError error={categories.error ? statusText(categories.error) : ""} />
      {categories.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Todavía no hay categorías disponibles.
        </p>
      )}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {categories.data?.map((item) => (
          <li key={item.id} className="min-w-0">
            <Link
              href={`/categorias/${item.slug}`}
              className="group relative isolate flex min-h-28 items-end justify-between gap-2 overflow-hidden rounded-xl bg-agd-night p-3 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700 sm:min-h-36 sm:p-4"
            >
              <Image
                src={categoryPhoto(item.slug)}
                alt=""
                fill
                sizes="(min-width: 1024px) 24vw, 48vw"
                className="-z-20 object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 -z-10 bg-linear-to-t from-[#051520] via-[#051520]/65 to-transparent"
              />
              {item.name}
              <IconArrowUpRight
                size={17}
                aria-hidden="true"
                className="shrink-0 text-agd-signal"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ListingCard({
  item,
  illustrated,
}: {
  item: Listing;
  illustrated: boolean;
}) {
  return (
    <article className="group relative h-full flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl border border-agd-line bg-card p-5 focus-within:ring-2 focus-within:ring-teal-700 focus-within:ring-inset">
      {illustrated && (
        <div className="relative -mx-5 -mt-5 mb-1 aspect-[2/1] overflow-hidden bg-agd-night">
          <Image
            src={categoryPhoto(item.category.slug)}
            alt=""
            fill
            sizes="(min-width: 1280px) 400px, (min-width: 640px) 48vw, 95vw"
            className="object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transition-none"
          />
          <span className="absolute bottom-2 left-2 rounded bg-agd-night/95 px-2 py-1 text-[10px] font-medium text-white">
            Imagen ilustrativa
          </span>
        </div>
      )}
      <p className="text-xs font-semibold text-blue-700">
        {item.category.name}
      </p>
      <div className="space-y-1">
        <h3 className="break-words text-lg leading-tight font-semibold">
          <Link
            className={
              illustrated
                ? "underline-offset-4 group-hover:text-teal-800 group-hover:underline after:absolute after:inset-0 after:z-10"
                : "underline-offset-4 hover:underline"
            }
            href={`/servicios/${item.slug}`}
          >
            {item.title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">{item.seller.headline}</p>
      </div>
      <p className="line-clamp-2 break-words text-sm text-muted-foreground">
        {item.description}
      </p>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <span className="flex flex-wrap items-baseline gap-x-2">
          {item.tariff ? (
            <>
              <strong>
                {displayAmount(item.tariff.amount)} {item.tariff.currency}
              </strong>
              <span className="text-xs text-muted-foreground">
                {chargeNames[item.tariff.chargeBasis]}
              </span>
            </>
          ) : (
            <span className="text-sm font-medium">Precio por cotización</span>
          )}
        </span>
        {illustrated && (
          <span
            aria-hidden="true"
            className="ml-auto grid size-9 shrink-0 place-items-center rounded-full bg-teal-50 text-teal-800 transition-colors group-hover:bg-teal-700 group-hover:text-white"
          >
            <IconArrowUpRight size={18} />
          </span>
        )}
      </div>
    </article>
  );
}

export function Listings({
  params,
  compact = false,
  catalog = false,
}: {
  params: Record<string, string>;
  compact?: boolean;
  catalog?: boolean;
}) {
  const search = new URLSearchParams(params).toString();
  const offerings = useQuery({
    queryKey: [null, null, "market-search", search],
    queryFn: ({ signal }) =>
      api(`/v1/market/search?${search}`, {
        schema: pageOf(publicListing),
        signal,
      }),
  });
  const next = new URLSearchParams(params);
  if (offerings.data?.nextCursor) next.set("cursor", offerings.data.nextCursor);
  const items = offerings.data?.items ?? [];
  return (
    <div className="space-y-4">
      {offerings.isPending && <p role="status">Cargando servicios…</p>}
      <FormError error={offerings.error ? statusText(offerings.error) : ""} />
      {offerings.data?.items.length === 0 &&
        (compact ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-agd-line bg-agd-mist p-5">
            <div className="max-w-lg">
              <p className="font-semibold text-agd-ink">
                Todavía no hay servicios publicados
              </p>
              <p className="mt-1 text-sm leading-relaxed text-[#435a73]">
                Explora qué servicios admite el marketplace o entra al espacio
                de prestadores para gestionar tus publicaciones.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="#categorias">Ver categorías</Link>
              </Button>
              <Button
                asChild
                className="bg-agd-blue text-white hover:bg-agd-ink"
              >
                <Link href="/app/ventas">Espacio de prestadores</Link>
              </Button>
            </div>
          </div>
        ) : catalog ? (
          <div className="rounded-2xl border border-agd-line bg-white p-7">
            <IconSearch
              size={26}
              className="text-teal-700"
              aria-hidden="true"
            />
            <h3 className="mt-3 text-lg font-semibold">
              Sin servicios para esta búsqueda
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Prueba otra palabra o ajusta los filtros.
            </p>
            <Link
              href="/buscar"
              className="mt-4 inline-block text-sm font-semibold text-teal-800 underline"
            >
              Ver todo el catálogo
            </Link>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            No hay servicios con estos filtros.
          </p>
        ))}
      {catalog && offerings.data && (
        <p role="status" className="text-sm text-slate-600">
          {items.length} {items.length === 1 ? "servicio" : "servicios"}
          {" en esta página"}
        </p>
      )}
      <ul
        className={
          catalog
            ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            : "grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        }
      >
        {items.map((item) =>
          catalog ? (
            <li key={item.slug} className="min-w-0">
              <MagicCard
                gradientFrom="#52dbbb"
                gradientTo="#3084a1"
                className="h-full rounded-xl [&>div:last-child]:h-full"
              >
                <ListingCard item={item} illustrated />
              </MagicCard>
            </li>
          ) : (
            <li key={item.slug}>
              <ListingCard item={item} illustrated={compact} />
            </li>
          ),
        )}
      </ul>
      {!compact && (params.cursor || offerings.data?.nextCursor) && (
        <div className="flex flex-wrap gap-2">
          {params.cursor && (
            <Button asChild variant="outline">
              <Link
                href={`/buscar?${new URLSearchParams(Object.entries(params).filter(([key]) => key !== "cursor"))}`}
              >
                Volver al inicio
              </Link>
            </Button>
          )}
          {offerings.data?.nextCursor && (
            <Button asChild variant="outline">
              <Link href={`/buscar?${next}`}>Siguiente página</Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

export function SearchPage({ params }: { params: Record<string, string> }) {
  const categories = useCategories();
  const selected = categories.data?.find(
    (item) => item.slug === params.category,
  );
  const filterLabels: Record<string, string | undefined> = {
    q: params.q,
    category: selected?.name ?? params.category,
    currency: params.currency,
    minPrice: params.minPrice && "Precio desde " + params.minPrice,
    maxPrice: params.maxPrice && "Precio hasta " + params.maxPrice,
    rating: params.rating && "Desde " + params.rating + "/5",
    seller: params.seller && "Prestador seleccionado",
    recintoId: params.recintoId && "Recinto seleccionado",
  };
  const filters = Object.entries(filterLabels).filter(([, label]) => label);
  return (
    <main className="min-h-[75vh] bg-[#f1f5f8] text-agd-ink">
      <header className="relative isolate overflow-hidden bg-agd-night text-white">
        <Image
          src="/portada/hero.webp"
          alt=""
          fill
          preload
          sizes="100vw"
          className="-z-20 object-cover object-[center_57%]"
        />
        <div className="absolute inset-0 -z-10 bg-linear-to-r from-[#061725] via-[#061725]/90 to-[#061725]/30" />
        <Reveal className="mx-auto max-w-7xl px-5 pt-8 pb-14 sm:px-8 sm:pt-11 sm:pb-16">
          <Link
            href="/"
            className="text-sm font-semibold text-agd-signal underline-offset-4 hover:underline"
          >
            ← Inicio
          </Link>
          <h1 className="mt-4 max-w-[22ch] text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
            {selected?.name ?? "Buscar servicios"}
          </h1>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-200 sm:text-base">
            Encuentra prestadores de almacenaje, transporte, terminal y aduana.
          </p>
          <form
            key={params.q ?? ""}
            action="/buscar"
            className="mt-6 flex max-w-2xl gap-2 rounded-xl bg-white p-1.5 text-agd-ink shadow-xl"
          >
            <label className="flex min-w-0 flex-1 items-center gap-2 px-2 sm:px-3">
              <IconSearch
                size={19}
                className="shrink-0 text-teal-700"
                aria-hidden="true"
              />
              <span className="sr-only">Servicio o palabra clave</span>
              <input
                name="q"
                type="search"
                defaultValue={params.q}
                maxLength={140}
                placeholder="¿Qué servicio necesitas?"
                className="min-w-0 flex-1 rounded px-1 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-teal-600"
              />
            </label>
            {Object.entries(params)
              .filter(([key]) => key !== "q" && key !== "cursor")
              .map(([key, value]) => (
                <input key={key} type="hidden" name={key} value={value} />
              ))}
            <Button
              type="submit"
              className="h-10 bg-teal-700 px-4 font-semibold text-white hover:bg-teal-800"
            >
              Buscar
            </Button>
          </form>
        </Reveal>
      </header>
      <div className="relative mx-auto -mt-5 max-w-7xl space-y-6 px-5 pb-12 sm:px-8">
        <form
          action="/buscar"
          aria-label="Filtros del catálogo"
          className="grid grid-cols-2 items-end gap-3 rounded-2xl border border-agd-line bg-white p-4 shadow-sm sm:p-5 lg:grid-cols-[1.4fr_0.8fr_1fr_1fr_1.05fr_auto]"
          key={new URLSearchParams(params).toString()}
        >
          <label className="grid gap-1 text-sm">
            Categoría
            <select
              name="category"
              className={inputStyle}
              defaultValue={params.category ?? ""}
            >
              <option value="">Todas</option>
              {categories.data?.map((item) => (
                <option key={item.id} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Moneda
            <select
              name="currency"
              className={inputStyle}
              defaultValue={params.currency ?? ""}
            >
              <option value="">Todas</option>
              <option value="VES">VES</option>
              <option value="USD">USD</option>
              <option value="UM">UM</option>
            </select>
          </label>
          <Field
            label="Precio mínimo"
            name="minPrice"
            inputMode="decimal"
            defaultValue={params.minPrice}
          />
          <Field
            label="Precio máximo"
            name="maxPrice"
            inputMode="decimal"
            defaultValue={params.maxPrice}
          />
          <label className="grid gap-1 text-sm">
            Valoración mínima
            <select
              name="rating"
              className={inputStyle}
              defaultValue={params.rating ?? ""}
            >
              <option value="">Cualquiera</option>
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {value}/5
                </option>
              ))}
            </select>
          </label>

          {["q", "seller", "recintoId"].map(
            (key) =>
              params[key] && (
                <input key={key} type="hidden" name={key} value={params[key]} />
              ),
          )}
          <Button
            type="submit"
            variant="outline"
            className="h-10 border-teal-700 bg-white font-semibold text-teal-800 hover:bg-teal-50"
          >
            Aplicar filtros
          </Button>
        </form>
        {categories.error && <FormError error={statusText(categories.error)} />}
        <PortMap />
        <section aria-labelledby="catalog-results" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2
              id="catalog-results"
              className="text-2xl font-semibold tracking-tight"
            >
              Servicios del catálogo AGD
            </h2>
            {filters.length > 0 && (
              <Link
                href="/buscar"
                className="text-sm font-semibold text-teal-800 underline-offset-4 hover:underline"
              >
                Limpiar filtros
              </Link>
            )}
          </div>
          {filters.length > 0 && (
            <ul aria-label="Filtros activos" className="flex flex-wrap gap-2">
              {filters.map(([key, label]) => {
                const next = new URLSearchParams(params);
                next.delete(key);
                next.delete("cursor");
                return (
                  <li key={key}>
                    <Link
                      aria-label={"Quitar filtro " + label}
                      href={
                        next.size ? "/buscar?" + next.toString() : "/buscar"
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100"
                    >
                      {label}
                      <IconX size={14} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <Listings params={params} catalog />
        </section>
      </div>
    </main>
  );
}

export function SellerPage({ slug }: { slug: string }) {
  const query = useQuery({
    queryKey: [null, null, "market-seller", slug],
    queryFn: ({ signal }) =>
      api(`/v1/market/sellers/${encodeURIComponent(slug)}`, {
        schema: publicSeller,
        signal,
      }),
  });
  return (
    <main className="mx-auto max-w-6xl space-y-8 px-5 py-9">
      <Link href="/buscar" className="text-sm text-blue-700 underline">
        Volver al catálogo
      </Link>
      {query.isPending && <p role="status">Cargando prestador…</p>}
      <FormError error={query.error ? statusText(query.error) : ""} />
      {query.data && (
        <>
          <header className="space-y-4 rounded-2xl border bg-slate-50 p-6 sm:p-9">
            <h1 className="break-words text-3xl font-semibold tracking-tight">
              {query.data.headline}
            </h1>
            <p className="max-w-3xl whitespace-pre-line text-muted-foreground">
              {query.data.description}
            </p>
            <h2 className="text-sm font-semibold">Cobertura</h2>
            <ul className="flex flex-wrap gap-2">
              {query.data.coverage.map((place) => (
                <li
                  key={place}
                  className="rounded-full border bg-white px-3 py-1 text-sm"
                >
                  {place}
                </li>
              ))}
            </ul>
            {query.data.rating && (
              <p className="text-sm">
                Valoración {query.data.rating}/5 · {query.data.ratingCount}{" "}
                reseñas
              </p>
            )}
          </header>
          <section className="space-y-4">
            <h2 className="text-xl font-semibold">Servicios publicados</h2>
            <Listings params={{ seller: slug }} />
          </section>
        </>
      )}
    </main>
  );
}
