"use client";

import { ModuleTitle } from "@/components/shell/module-title";
import { BlurFade } from "@repo/ui/components/blur-fade";
import { BentoGrid } from "@repo/ui/components/bento-grid";
import {
  IconRefresh,
  IconBox,
  IconCalendarDue,
  IconWallet,
  IconAlertTriangle,
  IconListCheck,
  IconActivity,
  IconArrowUpRight,
} from "@repo/ui/components/portal-icons";
import { BuyerInsights } from "@/components/shell/buyer-insights";
import Link from "next/link";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import {
  dashboard,
  metricSections,
  panels,
  visiblePanels,
  type MetricSection,
  type Panel,
} from "@repo/contracts/ops/dashboards";
import { Button } from "@repo/ui/components/button";
import { useWorkspace } from "@/components/shell/workspace";
import { api } from "@/lib/api/client";
import { FormError, statusText } from "@/components/forms/fields";

type Metric = z.output<typeof dashboard>["metrics"][number];
type Workspace = ReturnType<typeof useWorkspace>;
type Action = {
  href: string;
  title: string;
  permission: string;
  kind?: string;
  organizationWide?: boolean;
};

const roles: Record<Panel, { description: string; actions: Action[] }> = {
  cliente: {
    description:
      "Sigue tus pedidos, la mercancía bajo custodia y los documentos que debes aportar.",
    actions: [
      {
        href: "/app/compras",
        title: "Abrir Compras",
        permission: "market.rfq.create",
      },
      {
        href: "/app/depositos",
        title: "Consultar depósitos",
        permission: "agd.contract.read",
      },
    ],
  },
  gerencia: {
    description:
      "Revisa discrepancias, capacidad y cargos del depósito antes de decidir qué atender.",
    actions: [
      {
        href: "/app/agd/gerencia",
        title: "Gestionar recintos",
        permission: "agd.site.manage",
      },
      {
        href: "/app/conciliaciones",
        title: "Revisar conciliaciones",
        permission: "ops.reconcile.manage",
      },
    ],
  },
  operaciones: {
    description:
      "Organiza los ingresos previstos y revisa la capacidad disponible del recinto.",
    actions: [
      {
        href: "/app/agd/operaciones",
        title: "Gestionar ingresos",
        permission: "agd.inbound.authorize",
      },
      {
        href: "/app/transferencias",
        title: "Abrir transferencias",
        permission: "agd.inbound.create",
      },
    ],
  },
  wms: {
    description:
      "Identifica cuarentenas y revisa la ocupación y concordancia del inventario.",
    actions: [
      {
        href: "/app/wms/supervisor",
        title: "Abrir almacén",
        permission: "wms.stock.read",
      },
      {
        href: "/app/wms/operacion",
        title: "Ir a operación WMS",
        permission: "wms.stock.move",
      },
    ],
  },
  aduana: {
    description:
      "Ubica expedientes retenidos, requisitos críticos y documentos que necesitan revisión.",
    actions: [
      {
        href: "/app/aduanas",
        title: "Abrir expedientes",
        permission: "customs.case.read",
      },
      {
        href: "/app/documentos",
        title: "Ir a Documentos",
        permission: "docs.document.read",
      },
    ],
  },
  despacho: {
    description:
      "Revisa qué salidas están bloqueadas, cuáles se pueden atender y qué autorizaciones vencen hoy.",
    actions: [
      {
        href: "/app/agd/despacho",
        title: "Abrir mesa de despacho",
        permission: "agd.dispatch.execute",
      },
    ],
  },
  finanzas: {
    description:
      "Prioriza comprobantes y vencimientos, y consulta facturación y cobros por moneda.",
    actions: [
      {
        href: "/app/erp",
        title: "Abrir ERP",
        permission: "erp.ledger.read",
        organizationWide: true,
      },
      {
        href: "/app/agd/finanzas",
        title: "Consultar cargos AGD",
        permission: "agd.charge.manage",
        kind: "agd",
      },
    ],
  },
  tos: {
    description:
      "Coordina las citas de puerta y sigue las escalas y la capacidad del patio.",
    actions: [
      {
        href: "/app/tos/gate",
        title: "Abrir puerta de terminal",
        permission: "tos.gate.operate",
      },
      {
        href: "/app/tos/plan",
        title: "Consultar plan de terminal",
        permission: "tos.call.manage",
      },
      {
        href: "/app/tos/patio",
        title: "Abrir estiba y patio",
        permission: "tos.yard.operate",
      },
    ],
  },
  formacion: {
    description:
      "Consulta competencias próximas a vencer, brechas por puesto y aprobaciones.",
    actions: [
      {
        href: "/app/organizacion",
        title: "Abrir matriz de competencias",
        permission: "lms.competency.validate",
      },
      {
        href: "/app/academia",
        title: "Gestionar cursos",
        permission: "lms.course.publish",
        kind: "academia",
      },
    ],
  },
  ti: {
    description:
      "Detecta fallos operativos y revisa el estado del worker, el almacenamiento y las copias.",
    actions: [
      {
        href: "/app/ti",
        title: "Abrir operaciones de TI",
        permission: "ops.job.manage",
      },
    ],
  },
};

const sections: Record<MetricSection, { title: string; style: string }> = {
  blocked: { title: "Bloqueos y alertas", style: "border-l-[#aa421e]" },
  due: { title: "Agenda y vencimientos", style: "border-l-[#083d91]" },
  approval: { title: "Por revisar o aprobar", style: "border-l-[#7c5b14]" },
  overview: { title: "Estado de la operación", style: "border-l-[#527b86]" },
};

const amount = (value: string, unit = "") => {
  const [whole, fraction] = value.split(".");
  const number =
    whole!.replace(/\B(?=(\d{3})+(?!\d))/g, " ") +
    (fraction ? "," + fraction : "");
  return number + (unit === "%" ? "%" : unit ? " " + unit : "");
};

export default function Panels() {
  return (
    <Suspense fallback={<p role="status">Abriendo paneles…</p>}>
      <PanelDirectory />
    </Suspense>
  );
}

function PanelDirectory() {
  const session = useWorkspace();
  const router = useRouter();
  const requested = useSearchParams().get("panel");
  const active = session.active;
  const membership = session.memberships.find(
    (m) => m.organizationId === active?.organizationId,
  );
  const options = visiblePanels(session.permissions, membership?.kind);
  const panel = options.find(([code]) => code === requested) ?? options[0];
  const restricted =
    requested &&
    panels.some(([code]) => code === requested) &&
    panel?.[0] !== requested;
  if (!panel || !active) {
    return (
      <section className="rounded-2xl border bg-card p-6 sm:p-8">
        <ModuleTitle>Paneles operativos</ModuleTitle>
        <p className="mt-2 text-sm text-muted-foreground">
          {active
            ? "No tienes acceso a estos indicadores compartidos. Abre tu panel desde Mis roles."
            : "Selecciona una organización en el encabezado para ver sus paneles."}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link href={session.homePath}>Ir a mi espacio</Link>
        </Button>
      </section>
    );
  }
  return (
    <section aria-label="Paneles operativos" className="min-w-0 space-y-5">
      {options.length > 1 && (
        <nav aria-label="Cambiar panel" className="flex flex-wrap gap-2">
          {options.map(([code, title]) => (
            <Button
              key={code}
              aria-pressed={code === panel[0]}
              variant={code === panel[0] ? "default" : "outline"}
              className={
                code === panel[0]
                  ? "bg-[#083d91] text-white hover:bg-[#062e70]"
                  : "bg-white"
              }
              onClick={() =>
                router.replace(`/app/paneles?panel=${code}`, { scroll: false })
              }
            >
              {title}
            </Button>
          ))}
        </nav>
      )}
      {restricted && (
        <p
          role="status"
          className="rounded-lg border border-agd-line bg-agd-mist px-4 py-3 text-sm"
        >
          El panel solicitado requiere otro permiso. Estás viendo {panel[1]},
          que está disponible para tu perfil.
        </p>
      )}
      <Board
        key={[panel[0], active.organizationId, active.recintoId].join(":")}
        code={panel[0]}
        title={panel[1]}
        session={session}
        organization={membership?.organizationName}
        kind={membership?.kind}
      />
    </section>
  );
}

function Board({
  code,
  title,
  session,
  organization,
  kind,
}: {
  code: Panel;
  title: string;
  session: Workspace;
  organization?: string;
  kind?: string;
}) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: [
      session.active?.organizationId,
      session.active?.recintoId,
      "dashboard",
      session.user.id,
      session.permissions,
      code,
    ],
    queryFn: ({ signal }) =>
      api(`/v1/dashboards/${code}`, { schema: dashboard, signal }),
    refetchInterval: 60000,
  });
  const actions = roles[code].actions.filter(
    (action) =>
      session.permissions.includes(action.permission) &&
      (!action.kind || kind === action.kind) &&
      (!action.organizationWide || !session.active?.recintoId),
  );
  const metrics = q.data?.metrics ?? [];
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <ModuleTitle>{title}</ModuleTitle>
          <p className="mt-1 text-sm text-slate-500">
            {organization}
            {q.data && (
              <>
                {" "}
                · Actualizado{" "}
                <time dateTime={q.data.asOf}>
                  {new Date(q.data.asOf).toLocaleTimeString("es-VE", {
                    timeZone: "America/Caracas",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>{" "}
                · Caracas
              </>
            )}
          </p>
        </div>
        <nav
          aria-label="Acciones del panel"
          className="flex flex-wrap items-center gap-2"
        >
          <Button
            variant="outline"
            size="icon"
            aria-label="Actualizar panel"
            title="Actualizar panel"
            className="rounded-lg bg-white"
            disabled={q.isFetching}
            onClick={() => {
              void q.refetch();
              if (code === "cliente")
                void client.invalidateQueries({
                  queryKey: [
                    session.active?.organizationId,
                    session.active?.recintoId,
                    "buyer-insights",
                  ],
                });
            }}
          >
            <IconRefresh className={q.isFetching ? "animate-spin" : ""} />
          </Button>
          {actions.map((action, i) => (
            <Button
              asChild
              key={action.href}
              variant={i ? "outline" : "default"}
              className={
                i ? "bg-white" : "bg-teal-700 text-white hover:bg-teal-800"
              }
            >
              <Link href={action.href}>
                {action.title}
                <IconArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          ))}
        </nav>
      </header>
      {code !== "cliente" && (
        <p className="max-w-3xl text-sm text-slate-600">
          {roles[code].description}
        </p>
      )}
      {q.error && <FormError error={statusText(q.error)} />}
      {q.isPending ? (
        <div role="status" className="grid animate-pulse gap-4 sm:grid-cols-3">
          <span className="sr-only">Cargando indicadores…</span>
          {[1, 2, 3].map((i) => (
            <div key={i} className="agd-card h-32" />
          ))}
        </div>
      ) : (
        q.data &&
        (code === "cliente" ? (
          <>
            <BlurFade className="agd-reveal" duration={0.28} offset={4}>
              <BentoGrid className="max-w-none md:auto-rows-auto">
                {[...metrics]
                  .sort(
                    (a, b) =>
                      Number(b.label === "Pedidos en curso") -
                      Number(a.label === "Pedidos en curso"),
                  )
                  .map((m) => (
                    <MetricCard key={m.label} metric={m} />
                  ))}
              </BentoGrid>
            </BlurFade>
            {session.permissions.includes("market.order.read") && (
              <BuyerInsights />
            )}
          </>
        ) : metrics.length ? (
          <div className="space-y-8">
            {metricSections.map((section) => {
              const group = metrics.filter(
                (metric) => metric.section === section,
              );
              if (!group.length) return null;
              const { title, style } = sections[section];
              return (
                <section
                  key={section}
                  aria-labelledby={`metricas-${section}`}
                  className="space-y-3"
                >
                  <h2
                    id={`metricas-${section}`}
                    className={`border-l-4 pl-3 text-lg font-semibold tracking-tight ${style}`}
                  >
                    {title}
                  </h2>
                  <BlurFade className="agd-reveal" duration={0.24} offset={4}>
                    <BentoGrid className="max-w-none items-start md:auto-rows-auto md:grid-cols-2 xl:grid-cols-3">
                      {group.map((metric) => (
                        <MetricCard key={metric.label} metric={metric} />
                      ))}
                    </BentoGrid>
                  </BlurFade>
                </section>
              );
            })}
          </div>
        ) : (
          <p className="rounded-xl border bg-[#f4f7fa] p-5 text-sm">
            Esta organización aún no tiene indicadores disponibles para el
            panel.
          </p>
        ))
      )}
    </>
  );
}

function MetricCard({ metric }: { metric: Metric }) {
  const [title, ...context] = metric.label.replaceAll("_", " ").split(" · ");
  const value =
    metric.value === null
      ? metric.note.startsWith("Sin ")
        ? "Sin evidencia"
        : "Sin muestra"
      : amount(metric.value, metric.unit);
  const hasDetails = Boolean(metric.note || metric.rows.length);
  const alert =
    (metric.section === "blocked" || metric.section === "approval") &&
    Number(metric.value) > 0;
  const Icon =
    title === "Pedidos en curso"
      ? IconBox
      : metric.section === "due"
        ? IconCalendarDue
        : title === "Saldo por pagar"
          ? IconWallet
          : metric.section === "blocked"
            ? IconAlertTriangle
            : metric.section === "approval"
              ? IconListCheck
              : IconActivity;
  const tone = alert
    ? "bg-rose-50 text-rose-700"
    : metric.section === "due"
      ? "bg-amber-50 text-amber-700"
      : Icon === IconWallet
        ? "bg-blue-50 text-blue-700"
        : "bg-teal-50 text-teal-700";
  const contents = (
    <span className="flex items-start justify-between gap-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-slate-600">
          {title}
        </span>
        {context.length > 0 && (
          <span className="text-xs text-slate-500">{context.join(" · ")}</span>
        )}
        <strong
          className={
            "mt-2 block font-semibold tracking-tight tabular-nums " +
            (metric.value === null ? "text-xl" : "text-3xl")
          }
        >
          {value}
        </strong>
        {metric.unit === "%" && metric.value !== null && (
          <meter
            aria-label={metric.label}
            className="mt-2 block w-full accent-teal-600"
            min={0}
            max={100}
            value={Math.min(100, Math.max(0, Number(metric.value)))}
          />
        )}
      </span>
      <span
        className={
          "grid size-11 shrink-0 place-items-center rounded-xl " + tone
        }
      >
        <Icon size={23} stroke={1.7} />
      </span>
    </span>
  );
  const cardClass = "agd-card h-full text-agd-ink";
  if (!hasDetails) return <div className={`${cardClass} p-5`}>{contents}</div>;
  return (
    <details className={`group ${cardClass} open:border-[#789ac4]`}>
      <summary className="cursor-pointer list-none rounded-xl p-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#083d91] [&::-webkit-details-marker]:hidden">
        {contents}
        <span className="mt-3 block text-sm font-medium text-teal-700 group-open:hidden">
          {metric.rows.length
            ? `Ver registros (${metric.rows.length})`
            : "Ver nota"}{" "}
          <span aria-hidden="true">↓</span>
        </span>
        <span className="mt-3 hidden text-sm font-medium text-teal-700 group-open:block">
          Cerrar detalle <span aria-hidden="true">↑</span>
        </span>
      </summary>
      <div className="border-t border-[#dce5ef] px-4 py-3 text-sm">
        {metric.note && <p className="text-muted-foreground">{metric.note}</p>}
        {metric.rows.length > 0 && (
          <ul className="max-h-72 divide-y overflow-y-auto">
            {metric.rows.map((row, index) => (
              <li
                key={row.id + index}
                className="flex items-start justify-between gap-3 py-2.5"
              >
                <span className="min-w-0 break-words">{row.title}</span>
                <span className="shrink-0 text-right font-medium tabular-nums">
                  {amount(row.amount, row.base === null ? metric.unit : "")}
                  {row.base !== null && <> / {amount(row.base)}</>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
