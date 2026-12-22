"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { roleHomes, type RoleCode } from "@repo/contracts/identity/role-homes";
import {
  IconArrowRight,
  IconChartBar,
  IconSearch,
} from "@repo/ui/components/portal-icons";
import { BlurFade } from "@repo/ui/components/blur-fade";
import { MagicCard } from "@repo/ui/components/magic-card";
import { NumberTicker } from "@repo/ui/components/number-ticker";
import { BorderBeam } from "@repo/ui/components/border-beam";
import { DotPattern } from "@repo/ui/components/dot-pattern";
import { ShimmerButton } from "@repo/ui/components/shimmer-button";
import { AnimatedShinyText } from "@repo/ui/components/animated-shiny-text";
import { Spotlight } from "@repo/ui/components/ui/spotlight-new";
import { HoverEffect } from "@repo/ui/components/ui/card-hover-effect";
import { useWorkspace } from "./workspace";
import { desks } from "./role-data";
import { focus } from "./role-focus";
import { statusText } from "@/components/forms/fields";

import { Distribution, colors } from "./distribution";
const label = (s?: string | null) => s?.replaceAll("_", " ") || "Sin estado";
const normalize = (s: string) =>
  s.toLocaleLowerCase("es").normalize("NFD").replace(/\p{M}/gu, "");

export type Shortcut = {
  url: string;
  title: string;
  description: string;
  icon: React.ReactNode;
};

function Kpi({
  label,
  value,
  note,
  beam,
}: {
  label: string;
  value: number | string;
  note: string;
  beam?: boolean;
}) {
  return (
    <MagicCard
      className="relative overflow-hidden rounded-xl"
      gradientColor="#ccfbf1"
      gradientFrom="#14b8a6"
      gradientTo="#2f8fb8"
    >
      <div className="p-3 sm:p-4">
        <p className="truncate text-xs font-medium tracking-wide text-slate-600 uppercase">
          {label}
        </p>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums sm:text-3xl">
          {typeof value === "number" && value > 0 ? (
            <NumberTicker value={value} className="text-slate-950" />
          ) : (
            value
          )}
        </p>
        <p className="mt-1 truncate text-xs text-slate-600">{note}</p>
      </div>
      {beam && (
        <BorderBeam
          size={90}
          duration={7}
          colorFrom="#14b8a6"
          colorTo="#2f8fb8"
        />
      )}
    </MagicCard>
  );
}

export function RoleBoard({
  code,
  shortcuts = [],
}: {
  code: RoleCode;
  shortcuts?: Shortcut[];
}) {
  const session = useWorkspace();
  const home = roleHomes[code],
    desk = desks[code],
    source = desk.source;
  const [filter, setFilter] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(0);
  const enabled = session.permissions.includes(source.permission);
  const query = useQuery({
    queryKey: [
      session.active?.organizationId,
      session.active?.recintoId,
      "role-board",
      session.user.id,
      code,
    ],
    enabled,
    queryFn: ({ signal }) => source.read(signal),
    staleTime: 0,
    refetchInterval: 60000,
    retry: false,
  });
  const items = query.data?.items ?? [];
  const counts = new Map<string, number>();
  for (const item of items) {
    const status = label(item.status);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  const groups = [...counts].sort((a, b) => b[1] - a[1]);
  const priority = focus[code];
  const focused = items.filter((x) => priority.states.includes(x.status ?? ""));
  const focusing = filter === ":focus";
  const matches = items.filter(
    (x) =>
      (!filter ||
        (focusing
          ? priority.states.includes(x.status ?? "")
          : label(x.status) === filter)) &&
      normalize([x.title, x.detail, label(x.status)].join(" ")).includes(
        normalize(term.trim()),
      ),
  );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(matches.length / 5) - 1),
  );
  const scope =
    home.scope === "plataforma"
      ? "Plataforma"
      : session.active?.recintoId
        ? "Recinto " + session.active.recintoId.slice(0, 8)
        : "Organización";
  return (
    <section
      aria-label="Panel de rol"
      className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-sm"
    >
      <div className="relative isolate overflow-hidden bg-[#0b2033] px-5 py-7 text-white sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute inset-0 -z-10 motion-reduce:hidden">
          <Spotlight
            gradientFirst="radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(170, 90%, 70%, .14) 0, hsla(170, 90%, 55%, .05) 50%, hsla(170, 90%, 45%, 0) 80%)"
            gradientSecond="radial-gradient(50% 50% at 50% 50%, hsla(200, 90%, 70%, .08) 0, hsla(200, 90%, 55%, .03) 80%, transparent 100%)"
            gradientThird="radial-gradient(50% 50% at 50% 50%, hsla(170, 90%, 70%, .05) 0, hsla(170, 90%, 45%, .02) 80%, transparent 100%)"
          />
        </div>
        <DotPattern
          width={22}
          height={22}
          className="-z-10 fill-white/10 [mask-image:radial-gradient(520px_circle_at_85%_20%,white,transparent)]"
        />
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-semibold tracking-wider uppercase">
              <IconChartBar size={15} className="text-teal-300" />
              <AnimatedShinyText className="mx-0 max-w-none text-teal-100/80">
                {home.id} · {scope}
              </AnimatedShinyText>
            </div>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              {home.name}
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
              {desk.description}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {enabled && (
              <button
                type="button"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
                className="rounded-full border border-white/20 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10"
              >
                {query.isFetching ? "Consultando…" : "Actualizar"}
              </button>
            )}
            <ShimmerButton
              type="button"
              background="#0f766e"
              shimmerColor="#99f6e4"
              className="px-5 py-2.5 text-sm font-semibold"
              onClick={() =>
                document
                  .getElementById("operacion")
                  ?.scrollIntoView({ behavior: "smooth" })
              }
            >
              <span className="flex items-center gap-2">
                {desk.action}
                <IconArrowRight size={17} />
              </span>
            </ShimmerButton>
          </div>
        </div>
      </div>
      {!enabled ? (
        <p className="p-5">El permiso de consulta no está activo.</p>
      ) : query.isError ? (
        <p role="alert" className="p-5 text-red-800">
          {statusText(query.error)}
        </p>
      ) : query.isPending ? (
        <p role="status" className="p-5">
          Cargando registros…
        </p>
      ) : (
        <BlurFade className="agd-reveal" duration={0.25} offset={3}>
          <div className="grid grid-cols-2 gap-3 border-b bg-slate-50/70 p-4 sm:p-5 xl:grid-cols-4">
            <Kpi
              label={source.name}
              value={items.length}
              note={
                query.data.partial
                  ? "Primera página; el módulo tiene más"
                  : "Registros visibles para tu rol"
              }
            />
            <Kpi
              label={priority.title}
              value={focused.length}
              note={
                focused.length ? "Requieren tu atención" : "Nada pendiente aquí"
              }
              beam={focused.length > 0}
            />
            <Kpi
              label="Estados distintos"
              value={groups.length}
              note={
                groups[0]
                  ? "El más frecuente: " + groups[0][0]
                  : "Sin registros"
              }
            />
            <Kpi
              label="Datos de las"
              value={new Date(query.dataUpdatedAt).toLocaleTimeString("es-VE", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
              note="Se actualizan cada minuto"
            />
          </div>
          <div className="grid min-w-0 xl:grid-cols-[minmax(320px,1fr)_minmax(0,2fr)]">
            <div className="min-w-0 border-b p-5 xl:border-r xl:border-b-0">
              <h3 className="text-sm font-semibold">Distribución por estado</h3>

              <button
                type="button"
                className="mt-3 flex w-full items-center justify-between gap-3 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-left text-sm font-medium text-teal-950 hover:border-teal-600 aria-pressed:bg-teal-800 aria-pressed:text-white"
                aria-pressed={focusing}
                onClick={() => {
                  setFilter(focusing ? "" : ":focus");
                  setPage(0);
                }}
              >
                {priority.title}
                <strong className="text-lg tabular-nums">
                  {focused.length}
                </strong>
              </button>
              <div className="mt-5">
                <Distribution
                  groups={groups}
                  total={items.length}
                  selected={filter}
                  choose={(s) => {
                    setFilter(s);
                    setPage(0);
                  }}
                />
                {!groups.length && (
                  <p className="text-sm text-slate-600">
                    La distribución aparecerá con el primer registro.
                  </p>
                )}
              </div>
            </div>
            <div className="min-w-0 p-5">
              <div
                role="search"
                className="mb-3 flex flex-wrap items-center gap-2 text-sm"
              >
                <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border px-3 py-2">
                  <IconSearch size={16} />
                  <input
                    type="search"
                    aria-label="Buscar en el panel"
                    placeholder="Buscar en el panel"
                    className="min-w-0 flex-1"
                    value={term}
                    onChange={(e) => {
                      setTerm(e.target.value);
                      setPage(0);
                    }}
                  />
                </label>
                {(term || filter) && (
                  <button
                    className="text-blue-800 underline"
                    onClick={() => {
                      setTerm("");
                      setFilter("");
                      setPage(0);
                    }}
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
              <table className="w-full table-fixed text-left text-sm wrap-anywhere">
                <caption className="sr-only">{source.name} por estado</caption>
                <thead className="text-xs text-slate-600">
                  <tr>
                    <th className="w-2/3 pb-2">Registro y detalle</th>
                    <th className="pb-2">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {matches.slice(current * 5, current * 5 + 5).map((x) => (
                    <tr key={x.id} className="border-t">
                      <td className="py-2 pr-2 font-medium">
                        {x.href ? (
                          <Link
                            className="text-blue-800 underline"
                            href={x.href}
                          >
                            {x.title}
                          </Link>
                        ) : (
                          x.title
                        )}
                        {x.detail && (
                          <span className="block text-xs font-normal text-slate-600">
                            {x.detail}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-xs capitalize">
                        <span
                          className="mr-1 inline-block size-2 rounded-full"
                          style={{
                            backgroundColor:
                              colors[
                                groups.findIndex(
                                  ([s]) => s === label(x.status),
                                ) % colors.length
                              ],
                          }}
                        />
                        {label(x.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!matches.length && (
                <p className="border-t py-5 text-sm text-slate-600">
                  {items.length
                    ? "Ningún registro coincide con los filtros."
                    : "Sin registros en esta consulta."}
                </p>
              )}
              {matches.length > 5 && (
                <div className="mt-2 flex justify-between gap-2 border-t pt-3 text-xs">
                  <button
                    disabled={!current}
                    className="disabled:opacity-40"
                    onClick={() => setPage(current - 1)}
                  >
                    Anterior
                  </button>
                  <span>
                    {current + 1} / {Math.ceil(matches.length / 5)}
                  </span>
                  <button
                    disabled={(current + 1) * 5 >= matches.length}
                    className="disabled:opacity-40"
                    onClick={() => setPage(current + 1)}
                  >
                    Siguiente
                  </button>
                </div>
              )}
            </div>
          </div>
          {shortcuts.length > 0 && (
            <div className="border-t bg-slate-50/70 px-3 pt-5 sm:px-4">
              <h3 className="px-2 text-sm font-semibold">Accesos de tu rol</h3>
              <HoverEffect
                className="py-3 md:grid-cols-2 xl:grid-cols-4"
                items={shortcuts.map((s) => ({
                  title: s.title,
                  description: s.description,
                  link: s.url,
                  icon: s.icon,
                }))}
              />
            </div>
          )}
        </BlurFade>
      )}
    </section>
  );
}
