"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { pageOf } from "@repo/contracts/common/page";
import { order } from "@repo/contracts/market/purchasing";
import { BentoGrid } from "@repo/ui/components/bento-grid";
import { BlurFade } from "@repo/ui/components/blur-fade";
import {
  IconArrowRight,
  IconBox,
  IconSearch,
  IconArrowUpRight,
} from "@repo/ui/components/portal-icons";
import { api } from "@/lib/api/client";
import { FormError, statusText } from "@/components/forms/fields";
import { useWorkspace } from "./workspace";
import { CargoArt } from "./cargo-art";
import { Distribution, colors } from "./distribution";

const states = {
  confirmado: "Confirmado",
  en_ejecucion: "En ejecución",
  cumplido: "Cumplido",
  cancelado: "Cancelado",
};
const names = Object.values(states);
const date = (s: string) =>
  new Date(s).toLocaleDateString("es-VE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "America/Caracas",
  });
export function BuyerInsights() {
  const session = useWorkspace();
  const [filter, setFilter] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const q = useQuery({
    queryKey: [
      session.active?.organizationId,
      session.active?.recintoId,
      "buyer-insights",
      session.user.id,
    ],
    queryFn: ({ signal }) =>
      api("/v1/market/orders?limit=50", { schema: pageOf(order), signal }),
    refetchInterval: 60000,
  });
  if (q.isPending)
    return (
      <div role="status" className="agd-card h-60 animate-pulse p-6">
        Consultando pedidos…
      </div>
    );
  if (q.isError) return <FormError error={statusText(q.error)} />;
  const orders = [...q.data.items].sort(
    (a, b) => Date.parse(b.confirmedAt) - Date.parse(a.confirmedAt),
  );
  const featured =
    orders.find(
      (x) => x.status === "en_ejecucion" || x.status === "confirmado",
    ) ?? orders[0];
  const groups: [string, number][] = names.map((name) => [
    name,
    orders.filter((x) => states[x.status] === name).length,
  ]);
  const rows = orders.filter(
    (x) =>
      (!filter || states[x.status] === filter) &&
      [x.code, ...x.sellerOrders.map((s) => s.supplier)]
        .join(" ")
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 5) - 1));
  const select = (s: string) => {
    setFilter(s);
    setPage(0);
  };
  return (
    <BlurFade className="agd-reveal space-y-5" duration={0.35} offset={6}>
      <BentoGrid className="agd-board-grid">
        <section
          className="relative isolate flex min-h-64 flex-col justify-between overflow-hidden rounded-2xl bg-[#0c2942] p-6 text-white sm:p-7"
          style={{
            backgroundImage:
              "radial-gradient(ellipse at 78% 30%, #175967 0%, transparent 58%)",
          }}
        >
          <CargoArt />
          <div className="relative flex items-center gap-2 text-xs font-semibold tracking-widest text-teal-200 uppercase">
            <IconBox size={18} />
            {featured &&
            ["confirmado", "en_ejecucion"].includes(featured.status)
              ? "Pedido activo"
              : "Último pedido"}
          </div>
          {featured ? (
            <>
              <div className="relative my-5 max-w-[62%]">
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  {featured.code}
                </h2>
                <p className="mt-1 text-sm text-slate-200">
                  {featured.sellerOrders.map((x) => x.supplier).join(", ")}
                </p>
                <p className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-200">
                  <span className="rounded-md border border-teal-200/30 bg-teal-300/10 px-2 py-1 font-medium text-teal-100">
                    {states[featured.status]}
                  </span>
                  {date(featured.confirmedAt)}
                </p>
              </div>
              <Link
                className="relative flex w-fit items-center gap-2 text-sm font-medium text-white hover:underline"
                href={"/app/compras?pedido=" + featured.id}
              >
                Ver detalle del pedido <IconArrowRight size={17} />
              </Link>
            </>
          ) : (
            <div className="relative max-w-[62%]">
              <h2 className="text-2xl font-semibold tracking-tight">
                Busca un servicio para tu operación
              </h2>
              <Link
                className="mt-5 flex items-center gap-2 text-sm text-teal-200"
                href="/buscar"
              >
                Explorar catálogo <IconArrowRight size={16} />
              </Link>
            </div>
          )}
        </section>
        <section className="agd-card flex flex-col justify-between gap-4 p-5 sm:p-6">
          <h2 className="font-semibold tracking-tight">Pedidos por estado</h2>
          <Distribution
            groups={groups}
            total={orders.length}
            selected={filter}
            choose={select}
          />
          <p className="text-xs text-slate-500">
            {q.data.nextCursor ? "Últimos 50 pedidos. " : ""}Selecciona un
            estado para filtrar la tabla.
          </p>
        </section>
      </BentoGrid>
      <section className="agd-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <h2 className="text-lg font-semibold tracking-tight">
            Pedidos recientes
          </h2>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {(term || filter) && (
              <button
                className="text-xs text-teal-800 underline"
                onClick={() => {
                  setTerm("");
                  select("");
                }}
              >
                Limpiar filtros
              </button>
            )}
            <label className="flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm text-slate-500">
              <IconSearch size={16} />
              <input
                type="search"
                aria-label="Buscar pedido o prestador"
                placeholder="Pedido o prestador"
                className="min-w-0 flex-1"
                value={term}
                onChange={(e) => {
                  setTerm(e.target.value);
                  setPage(0);
                }}
              />
            </label>
          </div>
        </div>
        <table className="w-full table-fixed text-left text-sm">
          <thead className="border-y bg-slate-50 text-xs font-medium text-slate-500">
            <tr>
              {["Pedido", "Prestador", "Fecha", "Estado", "Importe"].map(
                (t, i) => (
                  <th
                    key={t}
                    className={
                      "px-3 py-3 font-medium first:pl-5 last:pr-5 last:text-right " +
                      (i === 1 || i === 2 ? "hidden md:table-cell" : "")
                    }
                  >
                    {t}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * 5, current * 5 + 5).map((x) => (
              <tr
                key={x.id}
                className="border-b last:border-b-0 hover:bg-teal-50/40"
              >
                <td className="py-4 pr-2 pl-5">
                  <Link
                    href={"/app/compras?pedido=" + x.id}
                    className="font-semibold text-teal-800 hover:underline"
                  >
                    {x.code}
                    <IconArrowUpRight className="ml-1 inline" size={14} />
                  </Link>
                </td>
                <td className="hidden px-3 md:table-cell">
                  {x.sellerOrders.map((s) => s.supplier).join(", ")}
                </td>
                <td className="hidden px-3 text-slate-600 md:table-cell">
                  {date(x.confirmedAt)}
                </td>
                <td className="px-3 text-xs font-medium">
                  <span
                    className="mr-1.5 inline-block size-2 rounded-full"
                    style={{
                      background: colors[names.indexOf(states[x.status])],
                    }}
                  />
                  {states[x.status]}
                </td>
                <td className="pr-5 text-right font-semibold tabular-nums">
                  {x.currency} {x.total.replace(".", ",")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="p-5 text-sm text-slate-600">
            {orders.length
              ? "Sin coincidencias para este filtro."
              : "Aquí aparecerán los pedidos que confirmes."}
          </p>
        )}
        {rows.length > 5 && (
          <div className="flex justify-between p-4 text-sm">
            <button disabled={!current} onClick={() => setPage(current - 1)}>
              Anterior
            </button>
            {current + 1} / {Math.ceil(rows.length / 5)}
            <button
              disabled={(current + 1) * 5 >= rows.length}
              onClick={() => setPage(current + 1)}
            >
              Siguiente
            </button>
          </div>
        )}
      </section>
    </BlurFade>
  );
}
