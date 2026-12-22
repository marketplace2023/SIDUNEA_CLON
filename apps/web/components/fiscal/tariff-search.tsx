"use client";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  chapters,
  sections,
  tariffPage,
  type TariffPage,
} from "@repo/contracts/fiscal/tariff";
import { Button } from "@repo/ui/components/button";
import { IconSearch } from "@repo/ui/components/portal-icons";
import { FormError, inputStyle, statusText } from "@/components/forms/fields";
import { day } from "@/components/customs/format";
import { Reveal } from "@/components/portal/reveal";
import { api } from "@/lib/api/client";

const dotted = (code: string) =>
  [code.slice(0, 4), ...(code.slice(4).match(/.{2}/g) ?? [])].join(".");
const levels: Record<number, string> = {
  2: "font-semibold",
  4: "font-semibold",
  6: "sm:pl-6",
  8: "sm:pl-9",
  10: "sm:pl-12",
};
const percent = (rate: string) =>
  Number(rate).toLocaleString("es-VE", { maximumFractionDigits: 6 }) + " %";

function Lines({ items }: { items: TariffPage["items"] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-agd-line bg-white shadow-sm">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Partidas arancelarias</caption>
        <thead className="bg-agd-mist">
          <tr>
            <th className="p-3">Código</th>
            <th className="p-3">Mercancía</th>
            <th className="hidden p-3 sm:table-cell">Unidad</th>
            <th className="p-3 text-right">Tarifa</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.code} className="border-t align-top">
              <td className="p-3 font-medium whitespace-nowrap text-teal-800 tabular-nums">
                {dotted(item.code)}
              </td>
              <td className={"p-3 " + (levels[item.code.length] ?? "")}>
                {item.description}
              </td>
              <td className="hidden p-3 sm:table-cell">{item.unit ?? "—"}</td>
              <td className="p-3 text-right whitespace-nowrap tabular-nums">
                {item.rate === null ? "—" : percent(item.rate)}
                {item.inherited && (
                  <span className="block text-xs text-muted-foreground">
                    según {dotted(item.inherited)}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function TariffSearch() {
  const [filter, setFilter] = useState({ org: "", q: "", chapter: "" });
  const [trail, setTrail] = useState<string[]>([]);
  const after = trail.at(-1) ?? "";
  const query = useQuery({
    queryKey: ["tariff", filter, after],
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      api(
        `/v1/fiscal/tariff?${new URLSearchParams(
          Object.entries({ ...filter, after }).filter(([, text]) => text),
        ).toString()}`,
        { schema: tariffPage, signal },
      ),
  });
  const data = query.data;
  const change = (next: Partial<typeof filter>) => {
    setFilter({ ...filter, ...next });
    setTrail([]);
  };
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
        <Reveal className="mx-auto max-w-6xl px-5 pt-8 pb-14 sm:px-8 sm:pt-11 sm:pb-16">
          <Link
            href="/"
            className="text-sm font-semibold text-agd-signal underline-offset-4 hover:underline"
          >
            ← Inicio
          </Link>
          <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
            Arancel de aduanas
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-200 sm:text-base">
            Busca una mercancía por su código o su nombre y mira qué tarifa
            paga.
          </p>
          {data?.edition && (
            <form
              role="search"
              className="mt-6 flex max-w-2xl gap-2 rounded-xl bg-white p-1.5 text-agd-ink shadow-xl"
              onSubmit={(event) => {
                event.preventDefault();
                change({
                  q: String(new FormData(event.currentTarget).get("q")).trim(),
                });
              }}
            >
              <label className="flex min-w-0 flex-1 items-center gap-2 px-2 sm:px-3">
                <IconSearch
                  size={19}
                  className="shrink-0 text-teal-700"
                  aria-hidden="true"
                />
                <span className="sr-only">Código o mercancía</span>
                <input
                  name="q"
                  type="search"
                  maxLength={80}
                  placeholder="8471 o computadora"
                  className="min-w-0 flex-1 rounded px-1 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-teal-600"
                />
              </label>
              <Button className="h-10 bg-teal-700 px-4 font-semibold text-white hover:bg-teal-800">
                Buscar
              </Button>
            </form>
          )}
        </Reveal>
      </header>
      <div className="relative mx-auto -mt-5 grid max-w-6xl gap-5 px-5 pb-12 sm:px-8">
        <FormError error={query.error ? statusText(query.error) : ""} />
        {!data?.edition && !query.error && (
          <p
            role="status"
            className="rounded-2xl border border-agd-line bg-white p-6 shadow-sm"
          >
            {query.isPending
              ? "Consultando arancel…"
              : "Todavía no hay un arancel publicado y vigente."}
          </p>
        )}
        {data?.edition && (
          <>
            <section
              aria-label="Edición y filtros"
              className="grid items-end gap-4 rounded-2xl border border-agd-line bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5"
            >
              <div className="text-sm">
                <p className="text-base font-semibold">{data.edition.name}</p>
                <p className="mt-1 text-slate-600">
                  Vigente desde el {day(data.edition.from)}
                  {data.edition.until &&
                    " hasta el " + day(data.edition.until)}{" "}
                  · {data.edition.source}
                </p>
              </div>
              <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                Sección y capítulo
                <select
                  className={inputStyle}
                  value={filter.chapter}
                  onChange={(event) => change({ chapter: event.target.value })}
                >
                  <option value="">Todos</option>
                  {sections.map(([roman, title, first, last]) => {
                    const inside = data.chapters.filter(
                      (code) => Number(code) >= first && Number(code) <= last,
                    );
                    return inside.length ? (
                      <optgroup key={roman} label={`${roman}. ${title}`}>
                        {inside.map((code) => (
                          <option key={code} value={code}>
                            {code} · {chapters[code] ?? "Capítulo " + code}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                </select>
              </label>
              {data.publishers.length > 1 && (
                <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">
                  Almacén que lo aplica
                  <select
                    className={inputStyle}
                    value={data.edition.org}
                    onChange={(event) => change({ org: event.target.value })}
                  >
                    {data.publishers.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </section>
            {data.items.length ? (
              <Lines items={data.items} />
            ) : (
              <p
                role="status"
                className="rounded-2xl border border-agd-line bg-white p-6"
              >
                Ninguna partida coincide. Prueba con menos palabras.
              </p>
            )}
            <div className="flex gap-2 empty:hidden">
              {!!trail.length && (
                <Button
                  variant="outline"
                  onClick={() => setTrail(trail.slice(0, -1))}
                >
                  Anteriores
                </Button>
              )}
              {data.next && (
                <Button
                  variant="outline"
                  onClick={() => setTrail([...trail, data.next!])}
                >
                  Siguientes
                </Button>
              )}
            </div>
            <p className="text-sm text-slate-600">
              Es la edición con la que este sistema calcula los tributos. No
              sustituye al arancel publicado en Gaceta Oficial.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
