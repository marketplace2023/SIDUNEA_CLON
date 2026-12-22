import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";

@Injectable()
export class EnrollmentConsumer implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly registry: EventRegistry,
    private readonly audit: AuditWriter,
  ) {}
  onModuleInit() {
    this.registry.add({
      code: "lms.enrollment.request",
      name: "market.order.confirmed",
      version: 1,
      receive: async (event) => {
        const tx = this.db.tx();
        const order = await tx.execute(
          sql`select id from market.seller_orders where id=${event.aggregateId} and organization_id=core.current_org() and status<>'cancelado' and exists(select from market.order_items where seller_order_id=${event.aggregateId} and executor='lms') for update`,
        );
        if (!order.rowCount) return;
        const created = await tx.execute<{
          id: string;
        }>(sql`insert into lms.enrollments(organization_id,counterparty_org_id,created_by,user_id,seller_order_id,agreement,cohort_id,course_version_id,status)
 select s.organization_id,s.counterparty_org_id,p.user_id,p.user_id,s.id,s.code,g.id,g.course_version_id,'solicitada'
 from lms.pending_seats p join lms.cohorts g on g.id=p.cohort_id join market.seller_orders s on s.id=p.seller_order_id
 where s.id=${event.aggregateId} on conflict(seller_order_id,cohort_id) do nothing returning id`);
        for (const item of created.rows)
          await this.audit.record(
            {
              mode: "tenant",
              orgId: event.organizationId,
              traceId: event.eventId,
            },
            {
              action: "lms.enrollment.requested",
              entityType: "enrollment",
              entityId: item.id,
              result: "ok",
            },
          );
      },
    });
  }
}
