import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { Outbox, type InternalEvent } from "../../../platform/events/outbox.js";

@Injectable()
export class CustomsConsumer implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly registry: EventRegistry,
    private readonly outbox: Outbox,
  ) {}
  onModuleInit() {
    this.registry.add({
      code: "customs.reception",
      name: "agd.reception.confirmed",
      version: 1,
      receive: (event) => this.propose(event),
    });
    for (const name of ["docs.evidence.expired", "docs.evidence.revoked"]) {
      this.registry.add({
        code: "customs.evidence",
        name,
        version: 1,
        receive: (event) => this.invalidate(event),
      });
    }
  }
  private async propose(event: InternalEvent) {
    const tx = this.db.tx();
    // Solo una coincidencia inequívoca admite una propuesta automática.
    await tx.execute(sql`with candidates as (
select k.id,k.code,k.organization_id,k.counterparty_org_id,c.id as case_id,h.id as bl_id,k.custodian_id,count(*) over(partition by k.id) as matches
from agd.reception_acts a join agd.inbound_lines l on l.inbound_order_id=a.inbound_order_id
join agd.custody_records k on k.inbound_line_id=l.id
join customs.customs_cases c on c.contract_id=k.contract_id and c.organization_id=k.organization_id and c.counterparty_org_id=k.counterparty_org_id
join customs.bills_of_lading h on h.case_id=c.id and h.number=upper(trim(l.bl_reference)) and h.uom_code=k.uom_code
where a.id=${event.aggregateId} and a.organization_id=core.current_org() and c.status<>'cerrado'
)
insert into customs.custody_dossiers(organization_id,counterparty_org_id,case_id,bl_id,custody_id,custody_code,version_no,proposed_by)
select organization_id,counterparty_org_id,case_id,bl_id,id,code,1,custodian_id from candidates k
where matches=1 and not exists(select 1 from customs.custody_dossiers d where d.custody_id=k.id)
on conflict do nothing`);
  }
  private async invalidate(event: InternalEvent) {
    const version = event.payload.documentVersionId;
    if (typeof version !== "string") return;
    const tx = this.db.tx();
    const affected = await tx.execute<{
      id: string;
    }>(sql`select distinct c.id from customs.customs_cases c
where c.organization_id=core.current_org() and c.status<>'cerrado' and
(exists(select 1 from customs.case_requirements r where r.case_id=c.id and r.version_id=${version})
or exists(select 1 from customs.official_status_events e where e.case_id=c.id and e.version_id=${version})
or exists(select 1 from customs.duty_payments p where p.case_id=c.id and p.version_id=${version} and p.status<>'rechazado')) order by c.id`);
    for (const { id } of affected.rows) {
      await tx.execute(
        sql`update customs.customs_cases set status='observado',row_version=row_version+1,updated_at=now() where id=${id} and status<>'cerrado'`,
      );
      await this.outbox.emit({
        organizationId: event.organizationId,
        name: "customs.case.observed",
        version: 1,
        aggregateType: "customs_case",
        aggregateId: id,
        payload: { caseId: id, documentVersionId: version },
      });
    }
  }
}
