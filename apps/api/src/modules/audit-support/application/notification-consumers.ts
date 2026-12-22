import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import type { InternalEvent } from "../../../platform/events/outbox.js";

const notices = {
  "ops.message.received": {
    toPlatform: false,
    permission: "ops.message.read",
    title: "Mensaje electrónico recibido",
    body: "Consúltalo en Mensajes.",
    entityType: "message",
    severity: "info",
  },
  "ops.message.rejected": {
    toPlatform: false,
    permission: "ops.message.read",
    title: "Mensaje electrónico rechazado",
    body: "El receptor indicó el motivo. Corrige los datos y vuelve a enviarlo.",
    entityType: "message",
    severity: "aviso",
  },
  "customs.channel.retained": {
    toPlatform: false,
    permission: "customs.inspection.perform",
    title: "DUA en canal amarillo o rojo",
    body: "Consulta en Reconocimientos si te la asignaron.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.fine.proposed": {
    toPlatform: false,
    permission: "customs.fine.decide",
    title: "Multa aduanera por decidir",
    body: "Emítela o desestímala en Selectividad. El boletín espera esa decisión.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.payment.recorded": {
    toPlatform: false,
    permission: "fiscal.evidence.review",
    title: "Pago de tributos por confirmar",
    body: "Compara el código de seguridad del banco con CODA y confírmalo en Fiscal.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.payment.shared": {
    toPlatform: true,
    permission: "identity.org.verify",
    title: "Código de seguridad bancario repetido",
    body: "El mismo pago figura en dos organizaciones. Revisa el registro de auditoría.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.exit.issued": {
    toPlatform: false,
    permission: "agd.dispatch.execute",
    title: "Pase de salida emitido",
    body: "La aduana liberó la mercancía. Ya se puede tramitar su salida en Despacho.",
    entityType: "customs_case",
    severity: "info",
  },
  "customs.transit.departed": {
    toPlatform: false,
    permission: "customs.transit.validate",
    title: "Tránsito en camino",
    body: "La aduana de partida validó la salida. Valida su llegada en Regímenes especiales.",
    entityType: "customs_case",
    severity: "info",
  },
  "customs.transit.released": {
    toPlatform: false,
    permission: "customs.transit.validate",
    title: "Garantía de tránsito liberada",
    body: "La aduana de destino confirmó la llegada y avisó a la de partida.",
    entityType: "customs_case",
    severity: "info",
  },
  "customs.transit.executed": {
    toPlatform: false,
    permission: "customs.transit.validate",
    title: "Garantía de tránsito ejecutada",
    body: "Las diferencias de la llegada no se aceptaron. Consulta el tránsito en Regímenes especiales.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.transit.differences": {
    toPlatform: false,
    permission: "customs.case.review",
    title: "Tránsito con diferencias",
    body: "La llegada no coincide con la salida. Decide si se libera o se ejecuta la garantía.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.transit.overdue": {
    toPlatform: false,
    permission: "customs.transit.validate",
    title: "Tránsito fuera de plazo",
    body: "Venció el plazo de llegada y la aduana de destino no la ha validado.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.bond.due": {
    toPlatform: false,
    permission: "customs.case.edit",
    title: "Depósito In Bond por vencer",
    body: "Quedan 30 días o menos. Nacionaliza o reexporta el saldo de la cuenta.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.vuce.requested": {
    toPlatform: false,
    permission: "customs.case.review",
    title: "Acto Único solicitado",
    body: "Registra la respuesta de los entes y programa la inspección en Regímenes especiales.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.vuce.scheduled": {
    toPlatform: false,
    permission: "customs.inspection.perform",
    title: "Acto Único programado",
    body: "Ejecútalo dentro de las 24 horas y levanta el Acta de Conformidad con fotos.",
    entityType: "customs_case",
    severity: "aviso",
  },
  "customs.vuce.executed": {
    toPlatform: false,
    permission: "customs.case.edit",
    title: "Acto Único ejecutado",
    body: "Si fue conforme, la DUA de exportación vence en cinco días hábiles.",
    entityType: "customs_case",
    severity: "info",
  },
  "tos.call.rescheduled": {
    toPlatform: false,
    permission: "tos.berth.plan",
    title: "Escala reprogramada",
    body: "Revisa la nueva ventana en Plan de terminal y vuelve a programar los trabajos afectados.",
    entityType: "vessel_call",
    severity: "aviso",
  },
  "agd.release.blocked": {
    toPlatform: false,
    permission: "agd.release.read",
    title: "Salida bloqueada",
    body: "Revisa la última ronda de condiciones en Despacho.",
    entityType: "release_order",
    severity: "aviso",
  },
  "agd.gate.held": {
    toPlatform: false,
    permission: "customs.hold.lift",
    title: "Vehículo retenido por el Resguardo",
    body: "Hay inconsistencias en el control de salida (art. 76). Revísalas en Resguardo y decide.",
    entityType: "release_order",
    severity: "aviso",
  },
  "agd.gate.returned": {
    toPlatform: false,
    permission: "agd.exit.control",
    title: "Vehículo devuelto desde la puerta",
    body: "Repite el control de salida: algo cambió después de tu verificación.",
    entityType: "release_order",
    severity: "aviso",
  },
  "fiscal.reference.shared": {
    toPlatform: true,
    permission: "identity.org.verify",
    title: "Referencia fiscal repetida",
    body: "La misma referencia figura en dos organizaciones. Revisa el registro de auditoría.",
    entityType: "fiscal_evidence",
    severity: "aviso",
  },
  "fiscal.obligation.overdue": {
    toPlatform: false,
    permission: "fiscal.evidence.review",
    title: "Obligación fiscal vencida",
    body: "Revisa la evidencia pendiente en el calendario fiscal.",
    entityType: "fiscal_obligation",
    severity: "aviso",
  },
  "fiscal.obligation.due": {
    toPlatform: false,
    permission: "fiscal.evidence.review",
    title: "Obligación fiscal próxima a vencer",
    body: "Consulta el calendario fiscal y registra el comprobante.",
    entityType: "fiscal_obligation",
    severity: "aviso",
  },
  "identity.organization.submitted": {
    toPlatform: true,
    permission: "identity.org.verify",
    title: "Empresa pendiente de revisión",
    body: "Revisa la evidencia de la empresa.",
    entityType: "organization",
    severity: "aviso",
  },
  "identity.organization.reviewed": {
    toPlatform: false,
    permission: "identity.org.manage",
    title: "Revisión de empresa completada",
    body: "Consulta el estado y la evidencia de tu empresa.",
    entityType: "organization",
    severity: "info",
  },
  "identity.authorization.submitted": {
    toPlatform: true,
    permission: "identity.authorization.review",
    title: "Habilitación pendiente de revisión",
    body: "Revisa la vigencia y el documento de respaldo.",
    entityType: "org_authorization",
    severity: "aviso",
  },
  "identity.authorization.reviewed": {
    toPlatform: false,
    permission: "identity.recinto.manage",
    title: "Revisión de habilitación completada",
    body: "Consulta la decisión en el espacio de tu empresa.",
    entityType: "org_authorization",
    severity: "info",
  },
  "identity.recovery.requested": {
    toPlatform: true,
    permission: "identity.recovery.approve",
    title: "Solicitud de recuperación",
    body: "Hay una solicitud pendiente de decisión.",
    entityType: "recovery_request",
    severity: "aviso",
  },
  "docs.evidence.expired": {
    toPlatform: false,
    permission: "docs.evidence.review",
    title: "Evidencia vencida",
    body: "Consulta el documento y solicita una nueva versión.",
    entityType: "document",
    severity: "aviso",
  },
  "docs.evidence.observed": {
    toPlatform: false,
    permission: "docs.evidence.review",
    title: "Evidencia observada",
    body: "Consulta el motivo de la observación en el documento.",
    entityType: "document",
    severity: "aviso",
  },
  "docs.evidence.expiring": {
    toPlatform: false,
    permission: "docs.evidence.review",
    title: "Evidencia próxima a vencer",
    body: "Consulta la fecha de vencimiento y prepara una nueva versión.",
    entityType: "document",
    severity: "aviso",
  },
  "ops.incident.critical": {
    toPlatform: false,
    permission: "ops.incident.manage",
    title: "Incidente crítico",
    body: "Abre el incidente y revisa las acciones pendientes.",
    entityType: "incident",
    severity: "critico",
  },
  "market.listing.rejected": {
    toPlatform: false,
    permission: "market.listing.manage",
    title: "Publicación observada",
    body: "Consulta el motivo en tus publicaciones.",
    entityType: "listing",
    severity: "aviso",
  },
  "market.listing.published": {
    toPlatform: false,
    permission: "market.listing.manage",
    title: "Publicación visible en el catálogo",
    body: "Tu publicación está disponible al público.",
    entityType: "listing",
    severity: "info",
  },
  "market.rfq.invited": {
    toPlatform: false,
    permission: "market.quotation.issue",
    title: "Nueva solicitud de cotización",
    body: "Consulta los requisitos y la fecha límite en Cotizaciones recibidas.",
    entityType: "rfq_invitation",
    severity: "info",
  },
  "market.quotation.issued": {
    toPlatform: false,
    permission: "market.rfq.create",
    title: "Cotización recibida",
    body: "Consulta la versión y su vigencia en Compras.",
    entityType: "rfq",
    severity: "info",
  },
  "market.quotation.accepted": {
    toPlatform: false,
    permission: "market.quotation.issue",
    title: "Cotización aceptada",
    body: "El cliente aceptó la versión vigente de tu cotización.",
    entityType: "rfq_invitation",
    severity: "info",
  },
  "market.order.confirmed": {
    toPlatform: false,
    permission: "market.order.read",
    title: "Nuevo subpedido confirmado",
    body: "Consulta las líneas y los importes en Pedidos recibidos.",
    entityType: "seller_order",
    severity: "info",
  },
  "ops.support.opened": {
    toPlatform: false,
    permission: "ops.ticket.manage",
    title: "Nuevo ticket de soporte",
    body: "Consulta el ticket y el plazo de primera respuesta en Soporte.",
    entityType: "support_ticket",
    severity: "info",
  },
  "ops.support.requester_replied": {
    toPlatform: false,
    permission: "ops.ticket.manage",
    title: "Mensaje nuevo en soporte",
    body: "El solicitante envió un mensaje sobre su ticket.",
    entityType: "support_ticket",
    severity: "info",
  },
} as const;
type Notice = (typeof notices)[keyof typeof notices];

@Injectable()
export class NotificationConsumers implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly registry: EventRegistry,
  ) {}
  onModuleInit() {
    for (const [name, notice] of Object.entries(notices))
      this.registry.add({
        code: "ops.notifications",
        name,
        version: 1,
        receive: (event) => this.receive(event, notice),
      });
    for (const name of ["ops.support.replied", "ops.support.updated"])
      this.registry.add({
        code: "ops.notifications",
        name,
        version: 1,
        receive: (event) => this.notifySupportRequester(event),
      });
  }

  private async notifySupportRequester(event: InternalEvent) {
    const requester = event.payload.requesterId;
    if (typeof requester !== "string")
      throw new Error("SUPPORT_REQUESTER_MISSING");
    const organization = event.payload.personal ? null : event.organizationId;
    await this.db.withMode("worker", "aviso_interno", async () => {
      await this.db.tx().execute(sql`
        insert into ops.notifications(user_id,organization_id,severity,title,body,entity_type,entity_id,dedupe_key)
        values(${requester},${organization},'info','Actualización de soporte',
          'Consulta los mensajes y el estado de tu ticket en Soporte.','support_ticket',${event.aggregateId},${event.eventId})
        on conflict(user_id,dedupe_key) do nothing
      `);
    });
  }

  private async receive(event: InternalEvent, notice: Notice) {
    const days = event.payload.days;
    const version = event.payload.documentVersionId;
    const expiryWarning =
      event.name === "docs.evidence.expiring" &&
      typeof days === "number" &&
      typeof version === "string";
    const dedupe = expiryWarning ? `vence:${version}:${days}` : event.eventId;
    const body = expiryWarning
      ? `La vigencia termina en ${days} día(s). Prepara una nueva versión.`
      : notice.body;
    let org = event.organizationId;
    if (notice.toPlatform) {
      const platform = await this.db.withMode("worker", "aviso_interno", () =>
        this.db.tx().execute<{ id: string }>(sql`
        select id from core.organizations where kind='plataforma' and tax_id='J-00000000-0'
      `),
      );
      if (!platform.rows[0]) throw new Error("PLATFORM_NOT_SEEDED");
      org = platform.rows[0].id;
    }
    await this.db.withOrganization(org, "aviso_interno", () =>
      this.db.withMode("worker", "aviso_interno", async () => {
        await this.db.tx().execute(sql`
        insert into ops.notifications(user_id,organization_id,severity,title,body,entity_type,entity_id,dedupe_key)
        select distinct m.user_id,${org}::uuid,${notice.severity},${notice.title},${body},${notice.entityType},
          ${event.aggregateId}::uuid,${dedupe} from core.memberships m
          where m.organization_id=${org} and m.status='activa' and (m.valid_until is null or m.valid_until>clock_timestamp())
            and (${event.name !== "tos.call.rescheduled"} or m.recinto_id is null or m.recinto_id=${event.name === "tos.call.rescheduled" ? event.payload.recintoId : null}::uuid)
and ((exists(select 1 from core.role_permissions p where p.role_id=m.role_id and p.permission_code=${notice.permission}))
              or (${notice.entityType === "document"} and m.user_id=${typeof event.payload.uploadedBy === "string" ? event.payload.uploadedBy : null}::uuid))
        on conflict(user_id,dedupe_key) do nothing
      `);
      }),
    );
  }
}
