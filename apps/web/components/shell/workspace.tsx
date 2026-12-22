"use client";
import { roleHomes, isRole } from "@repo/contracts/identity/role-homes";
import { RoleBoard } from "./role-board";
import { AgdMark } from "@/components/brand/agd-logo";
import { moduleIcon } from "./module-icons";
import * as I from "@repo/ui/components/portal-icons";
import Link from "next/link";
import { visiblePanels } from "@repo/contracts/ops/dashboards";
import { usePathname } from "next/navigation";
import { useEffect, useState, createContext, useContext } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { meResult } from "@repo/contracts/identity/auth";
import { Button } from "@repo/ui/components/button";
import { api, ApiError } from "@/lib/api/client";
import { FormError, statusText } from "@/components/forms/fields";

type Profile = z.output<typeof meResult>;
const Context = createContext<Profile | null>(null);
export function useWorkspace() {
  const profile = useContext(Context);
  if (!profile) throw new Error("Workspace unavailable");
  return profile;
}

export function Workspace({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const pathname = usePathname();
  const client = useQueryClient();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const profile = useQuery({
    queryKey: [null, null, "profile"],
    queryFn: ({ signal }) => api("/v1/auth/me", { schema: meResult, signal }),
  });
  const requiresLogin =
    (profile.error instanceof ApiError && profile.error.status === 401) ||
    (profile.data && profile.data.next !== "app");
  useEffect(() => {
    // Brillo que sigue al cursor en las tarjetas de los módulos.
    const move = (event: PointerEvent) => {
      const card = (event.target as Element | null)?.closest?.<HTMLElement>(
        "#operacion :is(.rounded-lg, .rounded-xl, .rounded-2xl).border",
      );
      if (!card) return;
      const box = card.getBoundingClientRect();
      card.style.setProperty("--mx", event.clientX - box.left + "px");
      card.style.setProperty("--my", event.clientY - box.top + "px");
    };
    document.addEventListener("pointermove", move, { passive: true });
    return () => document.removeEventListener("pointermove", move);
  }, []);
  useEffect(() => {
    if (!requiresLogin) return;
    const resume = profile.data?.next && profile.data.next !== "app";
    client.clear();
    window.location.replace(
      "/conectarse?volver=" +
        encodeURIComponent(pathname + window.location.search) +
        (resume ? "&continuar=1" : ""),
    );
  }, [requiresLogin, pathname, client, profile.data?.next]);
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  if (requiresLogin || profile.isPending)
    return (
      <main className="mx-auto max-w-5xl px-5 py-10">
        <p role="status">Comprobando la sesión…</p>
      </main>
    );
  if (!profile.data)
    return (
      <main className="mx-auto max-w-5xl px-5 py-10 space-y-3">
        <FormError error={statusText(profile.error)} />
        <Button onClick={() => void profile.refetch()}>Reintentar</Button>
      </main>
    );

  const session = profile.data;
  const options = new Map(
    session.memberships.map((member) => [
      member.organizationId + ":" + (member.recintoId ?? ""),
      {
        organizationId: member.organizationId,
        recintoId: member.recintoId,
        label:
          member.organizationName +
          (member.recintoId
            ? " · Recinto " + member.recintoId.slice(0, 8)
            : ""),
      },
    ]),
  );
  if (
    session.active &&
    !options.has(
      session.active.organizationId + ":" + (session.active.recintoId ?? ""),
    )
  ) {
    const name =
      session.memberships.find(
        (member) => member.organizationId === session.active?.organizationId,
      )?.organizationName ?? "Organización activa";
    options.set(
      session.active.organizationId + ":" + (session.active.recintoId ?? ""),
      { ...session.active, label: name },
    );
  }
  async function switchTo(key: string) {
    const context = options.get(key);
    if (!context) return;
    setPending(true);
    setError("");
    try {
      const updated = await api("/v1/auth/context", {
        method: "POST",
        schema: meResult,
        body: {
          organizationId: context.organizationId,
          ...(context.recintoId ? { recintoId: context.recintoId } : {}),
        },
      });
      client.clear();
      window.location.assign(
        updated.next === "app"
          ? updated.homePath
          : "/conectarse?continuar=1&volver=" +
              encodeURIComponent(updated.homePath),
      );
    } catch (error) {
      setError(statusText(error));
      setPending(false);
    }
  }
  async function logout() {
    setPending(true);
    setError("");
    try {
      await api("/v1/auth/logout", { method: "POST", schema: z.void() });
      client.clear();
      window.location.replace("/conectarse");
    } catch (error) {
      setError(statusText(error));
      setPending(false);
    }
  }

  const permissions = new Set(session.permissions);
  const agd = session.memberships.some(
    (member) =>
      member.organizationId === session.active?.organizationId &&
      member.kind === "agd",
  );
  const platform = session.memberships.some(
    (member) =>
      member.organizationId === session.active?.organizationId &&
      member.kind === "plataforma",
  );
  const terminal = session.memberships.some(
    (m) =>
      m.organizationId === session.active?.organizationId &&
      m.kind === "terminal",
  );
  const academy = session.memberships.some(
    (m) =>
      m.organizationId === session.active?.organizationId &&
      m.kind === "academia",
  );
  const assigned = [
    ...new Set(
      session.memberships
        .filter(
          (m) =>
            m.organizationId === session.active?.organizationId &&
            (!m.recintoId || m.recintoId === session.active?.recintoId),
        )
        .map((m) => m.roleCode)
        .filter(isRole),
    ),
  ];
  const currentRole = assigned.find(
    (code) => roleHomes[code].path === pathname,
  );
  const links = [
    {
      url: "/app/instructor",
      title: "Instructor",
      show: academy && permissions.has("lms.course.author"),
    },
    {
      url: "/app/academia",
      title: "Academia",
      show: academy && permissions.has("lms.course.publish"),
    },
    {
      url: "/app/aprendizaje",
      title: "Mi aprendizaje",
      show:
        permissions.has("lms.record.read") ||
        permissions.has("market.order.confirm"),
    },
    {
      url: "/app/transferencias",
      title: "Transferencias",
      show:
        (terminal && permissions.has("tos.gate.operate")) ||
        (agd && permissions.has("agd.inbound.create")),
    },
    {
      url: "/app/tos/gate",
      title: "Puerta de terminal",
      show:
        terminal &&
        (permissions.has("tos.gate.book") ||
          permissions.has("tos.gate.operate") ||
          permissions.has("tos.hold.place")),
    },
    {
      url: "/app/transporte",
      title: "Mis viajes",
      show: !terminal && permissions.has("tos.gate.book"),
    },
    {
      url: "/app/tos/patio",
      title: "Estiba y patio",
      show:
        terminal &&
        (permissions.has("tos.call.manage") ||
          permissions.has("tos.yard.operate") ||
          permissions.has("tos.berth.approve")),
    },
    {
      url: "/app/tos/plan",
      title: "Plan de terminal",
      show:
        terminal &&
        (permissions.has("tos.call.manage") ||
          permissions.has("tos.berth.approve")),
    },
    { url: "/app/overview", title: "Inicio", show: true },
    {
      url: "/app/piloto",
      title: "Informe del piloto",
      show:
        agd &&
        (permissions.has("agd.site.manage") ||
          permissions.has("agd.release.waive")),
    },
    {
      url: "/app/conciliaciones",
      title: "Conciliaciones",
      show: permissions.has("ops.reconcile.manage"),
    },
    {
      url: "/app/paneles",
      title: "Paneles",
      show:
        !!session.active &&
        visiblePanels(
          session.permissions,
          session.memberships.find(
            (m) => m.organizationId === session.active?.organizationId,
          )?.kind,
        ).length > 0,
    },
    {
      url: "/app/compras",
      title: "Compras",
      show: permissions.has("market.rfq.create"),
    },
    {
      url: "/app/carrito",
      title: "Carrito",
      show: permissions.has("market.cart.manage"),
    },
    {
      url: "/app/ventas",
      title: "Publicaciones",
      show:
        permissions.has("market.listing.manage") ||
        permissions.has("market.seller.manage"),
    },
    {
      url: "/app/ventas/cotizaciones",
      title: "Cotizaciones recibidas",
      show: permissions.has("market.quotation.issue"),
    },
    {
      url: "/app/ventas/pedidos",
      title: "Pedidos recibidos",
      show:
        permissions.has("market.listing.manage") &&
        permissions.has("market.order.read"),
    },
    {
      url: "/app/moderacion",
      title: "Moderación",
      show: platform && permissions.has("market.listing.moderate"),
    },
    { url: "/app/favoritos", title: "Favoritos", show: true },
    { url: "/app/organizacion", title: "Organización", show: !!session.active },
    {
      url: "/app/documentos",
      title: "Documentos",
      show: permissions.has("docs.document.read"),
    },
    {
      url: "/app/administracion",
      title: "Administración",
      show:
        platform &&
        (permissions.has("identity.org.verify") ||
          permissions.has("identity.authorization.review")),
    },
    {
      url: "/app/revision-documental",
      title: "Revisión documental",
      show: permissions.has("docs.evidence.review"),
    },
    {
      url: "/app/agd/auditoria",
      title: "Bitácora",
      show: permissions.has("ops.audit.read"),
    },
    {
      url: "/app/ti",
      title: "Operación interna",
      show:
        platform &&
        (permissions.has("ops.job.manage") ||
          permissions.has("ops.audit.read")),
    },
    { url: "/app/notificaciones", title: "Avisos", show: true },
    {
      url: "/app/mensajes",
      title: "Mensajes",
      show: permissions.has("ops.message.read"),
    },
    {
      url: agd ? "/app/agd/operaciones" : "/app/depositos",
      title: "Depósito",
      show: permissions.has("agd.contract.read"),
    },
    {
      url: "/app/wms/supervisor",
      title: "Almacenes",
      show: agd && permissions.has("wms.stock.read"),
    },
    {
      url: "/app/agd/recepcion",
      title: "Recepción",
      show: agd && permissions.has("agd.gate.operate"),
    },
    {
      url: "/app/agd/conciliacion",
      title: "Conciliación",
      show: agd && permissions.has("ops.reconcile.manage"),
    },
    {
      url: "/app/agd/despacho",
      title: "Despacho",
      show: agd && permissions.has("agd.release.read"),
    },
    {
      url: "/app/agd/gate",
      title: "Puerta",
      show: agd && permissions.has("agd.gate.operate"),
    },
    {
      url: "/app/aduanas/resguardo",
      title: "Resguardo",
      show:
        agd &&
        permissions.has("agd.exit.read") &&
        !permissions.has("agd.gate.operate"),
    },
    {
      url: "/app/agd/reservas",
      title: "Reservas",
      show: agd && permissions.has("agd.release.authorize"),
    },
    {
      url: "/app/agd/finanzas",
      title: "Cargos",
      show: agd && permissions.has("agd.charge.manage"),
    },
    {
      url: "/app/wms/operacion",
      title: "Operación WMS",
      show:
        agd &&
        (permissions.has("wms.receipt.count") ||
          permissions.has("wms.stock.move") ||
          (permissions.has("wms.stock.read") &&
            (permissions.has("wms.quarantine.open") ||
              permissions.has("wms.quarantine.resolve") ||
              permissions.has("wms.adjustment.request") ||
              permissions.has("wms.adjustment.approve")))),
    },
    {
      url: "/app/agd/titulos",
      title: "Títulos",
      show: permissions.has("agd.title.read") && !session.active?.recintoId,
    },
    {
      url: "/app/erp",
      title: "ERP",
      show: permissions.has("erp.ledger.read") && !session.active?.recintoId,
    },
    {
      url: "/app/erp/abastecimiento",
      title: "Abastecimiento",
      show:
        !session.active?.recintoId &&
        (permissions.has("erp.ledger.read") ||
          permissions.has("erp.purchase.request")),
    },
    {
      url: "/app/erp/contabilidad",
      title: "Fiscal",
      show: permissions.has("fiscal.record.read"),
    },
    {
      url: "/app/manifiestos",
      title: "Manifiestos",
      show: permissions.has("customs.manifest.read"),
    },
    {
      url: "/app/aduanas",
      title: "Aduana",
      show:
        permissions.has("customs.case.read") ||
        permissions.has("customs.mandate.create"),
    },
    {
      url: "/app/aduanas/selectividad",
      title: "Selectividad",
      show: permissions.has("customs.risk.read"),
    },
    {
      url: "/app/aduanas/reconocimientos",
      title: "Reconocimientos",
      show: permissions.has("customs.inspection.perform"),
    },
    {
      url: "/app/aduanas/regimenes",
      title: "Regímenes especiales",
      show: permissions.has("customs.case.read"),
    },
    { url: "/app/soporte", title: "Soporte", show: true },
    {
      url: "/app/soporte/articulos",
      title: "Artículos de ayuda",
      show: platform && permissions.has("ops.help.manage"),
    },
    {
      url: "/app/incidentes",
      title: "Incidentes",
      show: permissions.has("ops.incident.create"),
    },
    { url: "/app/configuracion", title: "Configuración", show: true },
  ].filter((link) => link.show);
  const groups = [
    { title: "General", paths: ["overview", "paneles"] },
    {
      title: "Operación",
      paths: [
        "compras",
        "carrito",
        "favoritos",
        "ventas",
        "ventas/cotizaciones",
        "ventas/pedidos",
        "depositos",
        "transporte",
        "transferencias",
        "manifiestos",
        "mensajes",
        "aduanas",
        "aduanas/selectividad",
        "aduanas/reconocimientos",
        "aduanas/regimenes",
        "documentos",
      ],
    },
    {
      title: "Gestión",
      paths: [
        "organizacion",
        "aprendizaje",
        "notificaciones",
        "soporte",
        "soporte/articulos",
        "configuracion",
      ],
    },
  ];
  const keyOf = (url: string) => url.slice(5);
  const other = links.filter(
    (x) => !groups.some((g) => g.paths.includes(keyOf(x.url))),
  );
  groups.splice(2, 0, {
    title: "Módulos",
    paths: other.map((x) => keyOf(x.url)),
  });
  const iconOf = moduleIcon;
  const hints: Record<string, string> = {
    compras: "Busca ofertas, compara y emite pedidos.",
    carrito: "Revisa y confirma lo que vas a comprar.",
    ventas: "Gestiona cotizaciones y pedidos recibidos.",
    documentos: "Carga y consulta tus soportes.",
    organizacion: "Miembros, roles y datos de la empresa.",
    mensajes: "Avisos entre empresas en EDIFACT y X12.",
    manifiestos: "Carga por llegar, conocimientos y arribos.",
    "aduanas/selectividad":
      "Canales, matriz de riesgo, control posterior y multas.",
    "aduanas/reconocimientos": "DUA retenidas que te asignaron.",
    "aduanas/regimenes": "Tránsito, depósito In Bond, exportación y garantías.",
    "aduanas/resguardo": "Pesaje, escaneo y cotejo de cada salida.",
    aduanas: "Declaraciones, pagos y pases de salida.",
    transporte: "Viajes, citas de puerta y entregas.",
    transferencias: "Movimientos entre recintos.",
    erp: "Facturación, cobros y conciliación.",
    incidentes: "Reporta y sigue incidentes abiertos.",
    administracion: "Usuarios, permisos y auditoría.",
    aprendizaje: "Cursos y certificaciones de tu rol.",
  };
  const shortcuts = links
    .filter(
      (x) =>
        x.show &&
        x.url !== pathname &&
        ![
          "overview",
          "paneles",
          "favoritos",
          "notificaciones",
          "soporte",
          "configuracion",
        ].includes(keyOf(x.url)),
    )
    .slice(0, 4)
    .map((x) => {
      const path = keyOf(x.url);
      const Icon = iconOf(path);
      return {
        url: x.url,
        title: x.title,
        description:
          hints[path] ??
          hints[path.split("/")[0] ?? ""] ??
          "Abre el módulo de " + x.title.toLocaleLowerCase("es") + ".",
        icon: <Icon size={20} stroke={1.7} />,
      };
    });
  const pageTitle =
    links.find((x) => x.url === pathname)?.title ??
    (currentRole ? roleHomes[currentRole].name : "Mi espacio");
  const name = session.user.fullName;
  return (
    <Context.Provider value={session}>
      <div className={"agd-console " + (compact ? "is-compact" : "")}>
        <aside className="agd-rail">
          <div className="agd-brand">
            <Link
              href="/app/overview"
              aria-label="Ecosistema AGD"
              className="flex items-center gap-3"
            >
              <AgdMark size={34} />
              <span className="rail-label text-xl font-semibold tracking-tight">
                AGD{" "}
                <span className="text-sm font-normal text-slate-400">
                  Ecosistema
                </span>
              </span>
            </Link>
            <button
              className="flex items-center gap-2 text-sm lg:hidden"
              aria-expanded={open}
              aria-controls="agd-links"
              onClick={() => setOpen(!open)}
            >
              {open ? <I.IconX /> : <I.IconMenu2 />}Menú de trabajo
            </button>
          </div>
          <nav aria-label="Espacio de trabajo" className="agd-nav min-h-px">
            <div id="agd-links" className={open ? "block" : "hidden lg:block"}>
              {groups.map((group) => {
                const entries = group.paths.flatMap((path) =>
                  links.filter((x) => keyOf(x.url) === path),
                );
                if (!entries.length) return null;
                return (
                  <div key={group.title} className="agd-nav-group">
                    <p className="rail-label">{group.title}</p>
                    {entries.map(({ url, title }) => {
                      const path = keyOf(url);
                      const Icon = iconOf(path);
                      return (
                        <Link
                          key={url}
                          title={title}
                          aria-label={title}
                          aria-current={url === pathname ? "page" : undefined}
                          href={url}
                          onClick={() => setOpen(false)}
                        >
                          <Icon size={19} stroke={1.7} />
                          <span className="rail-label">{title}</span>
                        </Link>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            <span className="sr-only">Navegación de módulos</span>
          </nav>
          <div className="agd-account">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-teal-200 text-sm font-bold text-teal-950">
              {name
                .split(" ")
                .filter((x) => x !== "·")
                .slice(0, 2)
                .map((x) => x[0])
                .join("")}
            </span>
            <span className="rail-label min-w-0">
              <strong
                className="block truncate text-sm font-medium"
                title={name}
              >
                {name}
              </strong>
              <span className="block truncate text-xs text-slate-400">
                {session.user.login}
              </span>
            </span>
          </div>
        </aside>
        <div className="min-w-0">
          <header className="agd-bar">
            <button
              className="hidden rounded-md p-2 hover:bg-slate-100 lg:block"
              aria-label="Contraer navegación"
              aria-pressed={compact}
              onClick={() => setCompact(!compact)}
            >
              <I.IconLayoutSidebar size={20} />
            </button>
            <div className="hidden items-center gap-2 text-sm text-slate-500 xl:flex">
              Mi espacio <I.IconChevronRight size={15} />
              <strong className="font-medium text-slate-900">
                {pageTitle}
              </strong>
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-2 lg:justify-end">
              {!!options.size && (
                <label className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  <I.IconBuilding
                    size={18}
                    className="shrink-0 text-teal-700"
                  />
                  <span className="sr-only">Organización</span>
                  <select
                    aria-label="Organización"
                    className="min-w-0 max-w-56 truncate rounded-lg bg-transparent py-2"
                    disabled={pending}
                    value={
                      session.active
                        ? session.active.organizationId +
                          ":" +
                          (session.active.recintoId ?? "")
                        : ""
                    }
                    onChange={(event) => void switchTo(event.target.value)}
                  >
                    <option value="" disabled>
                      Selecciona una organización
                    </option>
                    {[...options].map(([key, item]) => (
                      <option key={key} value={key}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <Link
              href="/app/notificaciones"
              aria-label="Ver notificaciones"
              className="rounded-lg border p-2 hover:bg-slate-50"
            >
              <I.IconBell size={18} />
            </Link>
            <button
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              onClick={() => void logout()}
              disabled={pending}
              className="flex items-center gap-2 rounded-lg p-2 text-sm text-slate-600 hover:bg-slate-100"
            >
              <I.IconLogout size={18} />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          </header>
          <main className="mx-auto min-w-0 max-w-[1480px] space-y-5 px-4 py-5 sm:px-7 lg:py-7 xl:px-10">
            {assigned.length > 0 && (
              <nav
                aria-label="Paneles por rol"
                data-print-controls
                className="flex flex-wrap items-center gap-2 text-xs"
              >
                <span className="font-medium text-slate-500">Mis roles</span>
                {assigned.map((code) => (
                  <Link
                    key={code}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:border-teal-500 aria-[current=page]:border-teal-300 aria-[current=page]:bg-teal-50"
                    aria-current={currentRole === code ? "page" : undefined}
                    href={roleHomes[code].path}
                  >
                    <I.IconFingerprint
                      size={15}
                      className="shrink-0 text-teal-700"
                    />
                    {roleHomes[code].name}
                    <I.IconArrowUpRight size={13} />
                  </Link>
                ))}
              </nav>
            )}
            <FormError error={error} />
            {currentRole && (
              <RoleBoard
                key={[
                  session.active?.organizationId,
                  session.active?.recintoId,
                  currentRole,
                ].join(":")}
                code={currentRole}
                shortcuts={shortcuts}
              />
            )}
            <div id="operacion" className="min-w-0 scroll-mt-4 space-y-5">
              {children}
            </div>
          </main>
        </div>
      </div>
    </Context.Provider>
  );
}
