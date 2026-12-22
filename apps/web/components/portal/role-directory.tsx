import Link from "next/link";
import { roleHomes } from "@repo/contracts/identity/role-homes";
import { panels, type Panel } from "@repo/contracts/ops/dashboards";
import {
  IconArrowUpRight,
  IconLayoutDashboard,
} from "@repo/ui/components/portal-icons";

const groups: { title: string; roles: [Panel, string][] }[] = [
  {
    title: "Operación",
    roles: [
      ["operaciones", "Ingresos y capacidad"],
      ["wms", "Inventario y cuarentena"],
      ["despacho", "Autorizaciones y entregas"],
      ["tos", "Escalas, patio y puerta"],
    ],
  },
  {
    title: "Gestión",
    roles: [
      ["cliente", "Pedidos y documentación"],
      ["gerencia", "Custodia y discrepancias"],
      ["finanzas", "Vencimientos y cobros"],
    ],
  },
  {
    title: "Cumplimiento y soporte",
    roles: [
      ["aduana", "Expedientes y retenciones"],
      ["formacion", "Vigencias y competencias"],
      ["ti", "Servicios y recuperación"],
    ],
  },
];

export function RoleDirectory() {
  return (
    <section
      id="perfiles"
      aria-labelledby="perfiles-titulo"
      className="scroll-mt-6 rounded-2xl border border-agd-line bg-white"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-agd-line px-5 py-6 sm:px-7">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-agd-blue">
            <IconLayoutDashboard className="size-4" aria-hidden="true" />
            Espacios por rol
          </div>
          <h2
            id="perfiles-titulo"
            className="text-3xl font-semibold tracking-tight text-agd-ink"
          >
            Encuentra tu panel operativo
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#435a73]">
            Abre el panel de tu función con una cuenta habilitada por tu
            organización.
          </p>
        </div>
        <Link
          href="/app"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-agd-line px-3 text-sm font-semibold text-agd-blue hover:border-agd-blue"
        >
          Ir a mis paneles{" "}
          <IconArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="grid divide-y divide-agd-line md:grid-cols-3 md:divide-x md:divide-y-0">
        {groups.map((group) => (
          <section key={group.title} className="min-w-0 px-5 py-5 sm:px-7">
            <h3 className="mb-2 text-sm font-semibold text-[#435a73]">
              {group.title}
            </h3>
            <ul className="divide-y divide-agd-line">
              {group.roles.map(([code, detail]) => (
                <li key={code}>
                  <Link
                    href={`/app/paneles?panel=${code}`}
                    className="group flex items-center justify-between gap-2 rounded py-3 text-agd-ink hover:text-agd-blue focus-visible:outline-2 focus-visible:outline-agd-blue"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">
                        {panels.find((entry) => entry[0] === code)?.[1]}
                      </span>
                      <span className="block text-xs text-[#516b86]">
                        {detail}
                      </span>
                    </span>
                    <IconArrowUpRight
                      className="size-4 shrink-0 text-agd-blue transition-transform group-hover:-translate-y-0.5 motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <details className="border-t border-agd-line px-5 py-5 sm:px-7">
        <summary className="cursor-pointer font-semibold text-agd-blue">
          Ver los {Object.keys(roleHomes).length} perfiles y sus áreas de
          trabajo
        </summary>
        <p className="my-3 text-sm text-slate-600">
          Necesitas una membresía activa con el rol elegido. Si trabajas en
          varios recintos, selecciona el correspondiente al entrar.
        </p>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(roleHomes).map(([code, role]) => (
            <li key={code}>
              <Link
                prefetch={false}
                className="flex h-full items-center justify-between gap-2 rounded-lg border p-3 text-sm font-medium hover:border-agd-blue"
                href={"/app/perfiles/" + code}
              >
                <span>
                  <span className="block text-xs text-slate-600">
                    {role.id} ·{" "}
                    {role.scope === "organizacion"
                      ? "organización"
                      : role.scope}
                  </span>
                  {role.name}
                </span>
                <IconArrowUpRight
                  className="size-4 shrink-0"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
