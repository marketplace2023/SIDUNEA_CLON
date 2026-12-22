import { z } from "zod";
import { pageOf } from "@repo/contracts/common/page";
import { order } from "@repo/contracts/market/purchasing";
import { listing } from "@repo/contracts/market/catalog";
import { contract, inbound, siteSetup } from "@repo/contracts/agd/setup";
import { custodyStock } from "@repo/contracts/agd/operations";
import { arrivalOrder, handlingUnit } from "@repo/contracts/agd/reception";
import {
  exitControls,
  workspace as release,
} from "@repo/contracts/agd/release";
import { workspace as customs } from "@repo/contracts/customs/cases";
import { manifestWorkspace } from "@repo/contracts/customs/manifests";
import { selectivityWorkspace } from "@repo/contracts/customs/selectivity";
import { workspace as erp, extras } from "@repo/contracts/erp/records";
import { learning, studio } from "@repo/contracts/lms/courses";
import { gate } from "@repo/contracts/tos/gate";
import { agenda } from "@repo/contracts/tos/plan";
import { yard } from "@repo/contracts/tos/yard";
import {
  auditEvent,
  incidentRecord,
  queueEntry,
} from "@repo/contracts/ops/operations";
import { ticket } from "@repo/contracts/ops/support";
import { memberResult } from "@repo/contracts/identity/members";
import { pendingAccount } from "@repo/contracts/identity/organization-routes";
import { documentRecord } from "@repo/contracts/documents/documents";
import type { RoleCode } from "@repo/contracts/identity/role-homes";
import { api } from "@/lib/api/client";

type Item = {
  id: string;
  title: string;
  status?: string | null;
  detail?: string | null;
  href?: string;
};
function source<T extends z.ZodType>(
  name: string,
  permission: string,
  path: `/v1/${string}`,
  schema: T,
  select: (data: z.output<T>) => Item[],
) {
  return {
    name,
    permission,
    async read(signal: AbortSignal) {
      const data = await api(path, { schema, signal });
      return {
        items: select(data),
        partial: !!(
          data &&
          typeof data === "object" &&
          "nextCursor" in data &&
          data.nextCursor
        ),
      };
    },
  };
}
const orders = source(
  "Pedidos",
  "market.order.read",
  "/v1/market/orders?limit=50",
  pageOf(order),
  (d) =>
    d.items.map((x) => ({
      id: x.id,
      title: x.code,
      status: x.status,
      detail: x.total + " " + x.currency,
      href: "/app/compras?pedido=" + x.id,
    })),
);
const contracts = source(
  "Contratos",
  "agd.contract.read",
  "/v1/agd/contracts?limit=50",
  pageOf(contract),
  (d) =>
    d.items.map((x) => ({
      id: x.id,
      title: x.code,
      status: x.status,
      detail: x.customer + " · " + x.goodsDescription,
    })),
);
const cases = source(
  "Expedientes",
  "customs.case.read",
  "/v1/customs/cases",
  customs,
  (d) =>
    d.cases.map((x) => ({
      ...x,
      title: x.code,
      detail: d.mandates.find((m) => m.id === x.mandateId)?.agent,
    })),
);
const manifests = source(
  "Manifiestos",
  "customs.manifest.read",
  "/v1/customs/manifests",
  manifestWorkspace,
  (d) =>
    d.manifests.map((x) => ({
      id: x.id,
      title: x.reference,
      status: x.status,
      detail: [
        x.vehicle,
        x.registry,
        "Llegada " + new Date(x.arrivedAt ?? x.eta).toLocaleString("es-VE"),
      ]
        .filter(Boolean)
        .join(" · "),
    })),
);
const channels = source(
  "Canales asignados",
  "customs.risk.read",
  "/v1/customs/selectivity",
  selectivityWorkspace,
  (d) =>
    d.assignments.map((x) => ({
      id: x.id,
      title: x.declaration,
      status: !x.releasedAt
        ? "retenida"
        : x.channel === "azul" && !x.audit
          ? "control posterior"
          : "resuelta",
      detail: "Canal " + x.channel + " · " + x.case + " · B/L " + x.bill,
    })),
);
const inspections = source(
  "Reconocimientos asignados",
  "customs.inspection.perform",
  "/v1/customs/selectivity",
  selectivityWorkspace,
  (d) =>
    d.assignments
      .filter((x) => x.mine)
      .map((x) => ({
        id: x.id,
        title: x.declaration,
        status: x.releasedAt ? "conforme" : "por reconocer",
        detail: "Canal " + x.channel + " · " + x.case + " · B/L " + x.bill,
      })),
);
const units = source(
  "Unidades de manejo",
  "wms.stock.read",
  "/v1/wms/handling-units?limit=50",
  pageOf(handlingUnit),
  (d) =>
    d.items.map((x) => ({
      id: x.id,
      title: x.lpn,
      status: x.stockStatus,
      detail: [x.lot, x.location, x.quantity + " " + x.uom]
        .filter(Boolean)
        .join(" · "),
    })),
);
const titlePath = "/v1/agd/title-workspace";
const sources = {
  orders,
  contracts,
  cases,
  manifests,
  channels,
  inspections,
  units,
  listings: source(
    "Publicaciones",
    "market.listing.manage",
    "/v1/market/listings",
    pageOf(listing),
    (d) => d.items.map((x) => ({ ...x, detail: x.kind })),
  ),
  trips: source(
    "Citas de transporte",
    "tos.gate.book",
    "/v1/tos/gate/agenda",
    gate,
    (d) => d.bookings,
  ),
  pledges: source("Prendas", "agd.title.read", titlePath, extras, (d) =>
    d.pledges.map((x) => ({
      ...x,
      detail: [x.amount, x.currency, x.detail].filter(Boolean).join(" "),
    })),
  ),
  courses: source(
    "Cursos inscritos",
    "lms.record.read",
    "/v1/lms/learning",
    learning,
    (d) =>
      d.map((x) => ({
        ...x,
        id: x.enrollmentId,
        detail:
          x.lessons.filter((l) => l.completed).length +
          " de " +
          x.lessons.length +
          " lecciones",
      })),
  ),
  drafts: source(
    "Versiones de cursos",
    "lms.course.author",
    "/v1/lms/studio",
    studio,
    (d) =>
      d.versions
        .filter((x) => x.mine)
        .map((x) => ({ ...x, detail: "Versión " + x.version })),
  ),
  academy: source(
    "Matrículas",
    "lms.course.publish",
    "/v1/lms/academy",
    studio,
    (d) =>
      d.tracking.map((x) => ({
        ...x,
        title: x.course,
        detail: x.student + " · " + x.cohort,
      })),
  ),
  sites: source(
    "Recintos",
    "agd.site.manage",
    "/v1/agd/sites",
    siteSetup,
    (d) =>
      d.sites.map((x) => ({
        id: x.id,
        title: x.recintoName,
        status: x.authorized ? "habilitado" : "sin habilitación",
        detail:
          x.occupiedUnits + " de " + x.capacityUnits + " " + x.capacityUom,
      })),
  ),
  inbound: source(
    "Ingresos",
    "agd.contract.read",
    "/v1/agd/inbound-orders?limit=50",
    pageOf(inbound),
    (d) =>
      d.items.map((x) => ({
        ...x,
        title: x.code,
        detail: x.contractCode + " · " + x.origin,
      })),
  ),
  reception: source(
    "Llegadas",
    "agd.gate.operate",
    "/v1/agd/reception-queue?limit=50",
    pageOf(arrivalOrder),
    (d) =>
      d.items.map((x) => ({
        ...x,
        title: x.code,
        detail:
          x.siteName + " · " + new Date(x.expectedAt).toLocaleString("es-VE"),
      })),
  ),
  custody: source(
    "Lotes en custodia",
    "agd.custody.read",
    "/v1/agd/custody-stock?limit=50",
    pageOf(custodyStock),
    (d) =>
      d.items.map((x) => ({
        id: x.id,
        title: x.lot + " · " + x.goods,
        status:
          Number(x.balance) === 0
            ? "sin saldo"
            : Number(x.reserved) > 0
              ? "con reserva"
              : Number(x.available) > 0
                ? "disponible"
                : "sin disponibilidad",
        detail: x.available + " de " + x.balance + " " + x.uom + " disponibles",
      })),
  ),
  certificates: source(
    "Certificados",
    "agd.title.read",
    titlePath,
    extras,
    (d) => d.certificates,
  ),
  invoices: source(
    "Facturas",
    "erp.ledger.read",
    "/v1/erp/workspace",
    erp,
    (d) =>
      d.invoices.map((x) => ({
        ...x,
        detail: [x.amount, x.currency, x.detail].filter(Boolean).join(" "),
      })),
  ),
  releases: source(
    "Órdenes de salida",
    "agd.release.read",
    "/v1/agd/release-orders",
    release,
    (d) => d.orders.map((x) => ({ ...x, title: x.code, detail: x.receiver })),
  ),
  passes: source(
    "Pases de puerta",
    "agd.exit.read",
    "/v1/agd/exit-controls",
    exitControls,
    (d) =>
      d.passes.map((x) => ({
        id: x.id,
        status: x.status,
        title: x.code,
        detail: [x.plate, x.driver].filter(Boolean).join(" · "),
      })),
  ),
  audit: source(
    "Eventos de auditoría",
    "ops.audit.read",
    "/v1/audit-events",
    pageOf(auditEvent),
    (d) =>
      d.items.map((x) => ({
        id: x.id,
        title: x.action,
        status: x.result,
        detail:
          x.entityType + " · " + new Date(x.occurredAt).toLocaleString("es-VE"),
      })),
  ),
  incidents: source(
    "Incidentes HSE",
    "ops.incident.create",
    "/v1/incidents",
    pageOf(incidentRecord),
    (d) =>
      d.items
        .filter((x) => x.kind === "hse")
        .map((x) => ({ ...x, title: x.summary, detail: x.severity })),
  ),
  calls: source(
    "Escalas",
    "tos.call.manage",
    "/v1/tos/plan",
    agenda,
    (d) => d.calls,
  ),
  jobs: source(
    "Tareas del patio",
    "tos.yard.operate",
    "/v1/tos/yard",
    yard,
    (d) => d.jobs,
  ),
  gate: source(
    "Citas de puerta",
    "tos.gate.operate",
    "/v1/tos/gate",
    gate,
    (d) => d.bookings,
  ),
  entries: source(
    "Asientos",
    "erp.ledger.read",
    "/v1/erp/workspace",
    erp,
    (d) => d.entries,
  ),
  members: source(
    "Membresías",
    "identity.member.read",
    "/v1/organizations/current/members",
    z.array(memberResult),
    (d) => d.map((x) => ({ ...x, title: x.name, detail: x.roleCode })),
  ),
  moderation: source(
    "Publicaciones por revisar",
    "market.listing.moderate",
    "/v1/market/moderation?status=en_moderacion",
    pageOf(listing),
    (d) => d.items.map((x) => ({ ...x, detail: x.kind })),
  ),
  tickets: source(
    "Solicitudes de soporte",
    "ops.ticket.manage",
    "/v1/platform/support/tickets",
    pageOf(ticket),
    (d) =>
      d.items.map((x) => ({
        ...x,
        title: x.code + " · " + x.subject,
        detail: x.priority,
        href: "/app/soporte?ticket=" + x.id,
      })),
  ),
  failures: source(
    "Trabajos fallidos",
    "ops.job.manage",
    "/v1/platform/jobs?status=fallido",
    pageOf(queueEntry),
    (d) =>
      d.items.map((x) => ({
        ...x,
        title: x.name,
        detail: x.attempts + " intentos",
      })),
  ),
  accounts: source(
    "Cuentas pendientes",
    "identity.org.verify",
    "/v1/platform/users?status=pendiente",
    z.array(pendingAccount),
    (d) => d.map((x) => ({ ...x, title: x.fullName, detail: x.login })),
  ),
  reviews: source(
    "Documentos por revisar",
    "docs.evidence.review",
    "/v1/documents?status=en_revision",
    pageOf(documentRecord),
    (d) =>
      d.items.map((x) => ({
        ...x,
        status: "en revisión",
        detail: x.typeCode,
        href: "/app/documentos/" + x.id,
      })),
  ),
};

export const desks = {
  comprador: {
    source: sources.orders,
    description:
      "Cotiza servicios, confirma pedidos y revisa la ejecución de cada prestador.",
    action: "Gestionar compras",
  },
  depositante: {
    source: sources.contracts,
    description:
      "Consulta tus contratos, registra ingresos y solicita la salida de mercancía.",
    action: "Abrir mis depósitos",
  },
  vendedor: {
    source: sources.listings,
    description:
      "Publica servicios, define tarifas y responde solicitudes de cotización.",
    action: "Gestionar catálogo",
  },
  transportista: {
    source: sources.trips,
    description:
      "Reserva ventanas de atención y revisa los viajes asignados a tu empresa.",
    action: "Coordinar viajes",
  },
  agente_aduanal: {
    source: sources.cases,
    description:
      "Trabaja con mandatos vigentes, presenta la DAI y la DUA y registra el pago de cada boletín.",
    action: "Abrir expedientes",
  },
  riesgo_aduanero: {
    source: sources.channels,
    description:
      "Define los criterios de riesgo, reparte los reconocimientos y revisa las salidas en canal azul.",
    action: "Gestionar canales",
  },
  reconocedor: {
    source: sources.inspections,
    description:
      "Revisa las DUA retenidas que te asignaron, levanta el acta y corrige las que no estén conformes.",
    action: "Ver reconocimientos",
  },
  resguardo: {
    source: sources.passes,
    description:
      "Pesa y escanea cada vehículo, coteja placa, conductor, bultos y precintos, y retiene lo que no coincide.",
    action: "Controlar salidas",
  },
  naviera: {
    source: sources.manifests,
    description:
      "Declara la carga de cada viaje, transmite el manifiesto antes de la llegada y confirma el arribo.",
    action: "Gestionar manifiestos",
  },
  operador_logistico: {
    source: sources.orders,
    description:
      "Compara propuestas y coordina los pedidos de tu organización con cada prestador.",
    action: "Solicitar cotización",
  },
  acreedor: {
    source: sources.pledges,
    description:
      "Consulta los importes, vencimientos y estados de las prendas de tu entidad. La liberación corresponde al AGD.",
    action: "Consultar garantías",
  },
  alumno: {
    source: sources.courses,
    description:
      "Retoma tus lecciones, presenta evaluaciones y consulta tus constancias.",
    action: "Continuar aprendizaje",
  },
  instructor: {
    source: sources.drafts,
    description:
      "Diseña contenidos y evaluaciones, envía versiones a revisión y califica intentos.",
    action: "Editar cursos",
  },
  academia: {
    source: sources.academy,
    description:
      "Revisa versiones de cursos, gestiona cohortes y controla el avance de los alumnos.",
    action: "Administrar academia",
  },
  agd_gerente: {
    source: sources.sites,
    description:
      "Contrasta ocupación y capacidad antes de aprobar contratos o autorizar salidas.",
    action: "Gestionar recintos",
  },
  agd_operaciones: {
    source: sources.inbound,
    description:
      "Organiza los ingresos del recinto y resuelve discrepancias antes del cierre.",
    action: "Revisar ingresos",
  },
  agd_recepcion: {
    source: sources.reception,
    description:
      "Verifica las llegadas autorizadas, registra daños y confirma la recepción física.",
    action: "Registrar llegada",
  },
  agd_custodio: {
    source: sources.custody,
    description:
      "Contrasta lotes y saldos disponibles. Documenta diferencias para su revisión por operaciones.",
    action: "Inspeccionar lote",
  },
  agd_certificados: {
    source: sources.certificates,
    description:
      "Prepara certificados y prendas contra saldos en custodia. Jurídico valida la emisión.",
    action: "Preparar título",
  },
  agd_juridico: {
    source: sources.contracts,
    description:
      "Revisa contratos y evidencias, dictamina sobre títulos, decide multas aduaneras y evalúa excepciones de salida.",
    action: "Revisar contratos",
  },
  agd_comercial: {
    source: sources.contracts,
    description:
      "Convierte pedidos en contratos, completa condiciones y envíalos a aprobación.",
    action: "Preparar contrato",
  },
  finanzas: {
    source: sources.invoices,
    description:
      "Revisa facturación, cobros y comprobantes por moneda antes de registrar un pago.",
    action: "Gestionar facturación",
  },
  agd_despacho: {
    source: sources.releases,
    description:
      "Comprueba bloqueos, prepara la entrega y ejecuta únicamente salidas autorizadas.",
    action: "Atender despachos",
  },
  agd_puerta: {
    source: sources.passes,
    description:
      "Confirma la placa de los vehículos que el Resguardo ya verificó y registra su salida.",
    action: "Validar pase",
  },
  agd_auditor: {
    source: sources.audit,
    description:
      "Filtra los eventos por entidad, usuario o acción para reconstruir una operación.",
    action: "Investigar eventos",
  },
  agd_hse: {
    source: sources.incidents,
    description:
      "Registra riesgos de salud, seguridad y ambiente y consulta las medidas correctivas.",
    action: "Inspeccionar y reportar",
  },
  tos_planificador: {
    source: sources.calls,
    description:
      "Acepta los avisos de las navieras, asigna recursos y prepara el plan de atraque del recinto.",
    action: "Planificar escala",
  },
  tos_patio: {
    source: sources.jobs,
    description:
      "Ejecuta movimientos y confirma las tareas de equipo y ubicación del contenedor.",
    action: "Operar patio",
  },
  tos_puerta: {
    source: sources.gate,
    description:
      "Verifica citas, registra pesajes y documenta entradas y salidas de terminal.",
    action: "Operar puerta",
  },
  wms_supervisor: {
    source: sources.units,
    description:
      "Controla la distribución del almacén y revisa unidades por estado de inventario.",
    action: "Configurar almacén",
  },
  wms_operario: {
    source: sources.units,
    description:
      "Realiza conteos ciegos y ubica unidades de manejo por su etiqueta LPN.",
    action: "Contar y ubicar",
  },
  aduana_coordinador: {
    source: sources.cases,
    description:
      "Revisa expedientes y documentos, gestiona retenciones y valida evidencias fiscales.",
    action: "Coordinar revisión",
  },
  erp_contador: {
    source: sources.entries,
    description:
      "Revisa cuentas y asientos, concilia movimientos bancarios y prepara el cierre fiscal.",
    action: "Abrir contabilidad",
  },
  org_admin: {
    source: sources.members,
    description:
      "Invita personas, asigna roles y recintos y revisa las autorizaciones de la empresa.",
    action: "Gestionar equipo",
  },
  moderador: {
    source: sources.moderation,
    description:
      "Evalúa publicaciones y resuelve disputas con el historial de la operación.",
    action: "Moderar catálogo",
  },
  soporte: {
    source: sources.tickets,
    description:
      "Prioriza solicitudes por urgencia, asigna responsables y responde a los usuarios.",
    action: "Atender solicitudes",
  },
  ti: {
    source: sources.failures,
    description:
      "Examina errores de procesamiento y controla los reintentos de trabajos y eventos.",
    action: "Inspeccionar colas",
  },
  superadmin: {
    source: sources.accounts,
    description:
      "Verifica organizaciones, activa cuentas y revisa solicitudes de recuperación.",
    action: "Revisar solicitudes",
  },
  revisor_documental: {
    source: sources.reviews,
    description:
      "Contrasta tipos y versiones documentales antes de aprobar u observar la evidencia.",
    action: "Revisar documentos",
  },
} satisfies Record<
  RoleCode,
  {
    source: (typeof sources)[keyof typeof sources];
    description: string;
    action: string;
  }
>;
