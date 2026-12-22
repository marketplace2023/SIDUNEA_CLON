import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { CommandQueries } from "../../../platform/db/command-queries.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { Outbox, type InternalEvent } from "../../../platform/events/outbox.js";
import { SequenceService } from "../../identity/index.js";

@Injectable()
export class TransferConsumer extends CommandQueries implements OnModuleInit {
  constructor(
    db: Database,
    private readonly registry: EventRegistry,
    private readonly events: Outbox,
    private readonly sequence: SequenceService,
  ) {
    super(db);
  }
  onModuleInit() {
    this.registry.add({
      code: "tos.transfer.intake",
      name: "tos.transfer.departed",
      version: 1,
      receive: (e) => this.link(e),
    });
    for (const name of ["agd.reception.confirmed", "agd.reception.signed"])
      this.registry.add({
        code: "tos.transfer.reception",
        name,
        version: 1,
        receive: (e) => this.receive(e),
      });
  }
  private async link(event: InternalEvent) {
    const [a] = await this.rows<{
      id: string;
      intake_id: string;
      receiver: string;
      expected_packages: string;
      code: string;
      bl_number: string;
    }>(
      sql`select a.id,a.intake_id,a.counterparty_org_id receiver,a.expected_packages,a.code,v.bl_number from tos.transfer_orders a join tos.container_visits v on v.id=a.visit_id where a.organization_id=core.current_org() and a.id=${event.aggregateId} and a.status='en_transito' and a.inbound_order_id is null for update of a`,
    );
    if (!a) return;
    const order = await this.db.withOrganization(
      a.receiver,
      "consumir_evento",
      async () => {
        const target = await this.one<{
          inbound_order_id: string | null;
          created_by: string;
        }>(
          sql`select inbound_order_id,created_by from agd.transfer_intakes where id=${a.intake_id} and organization_id=core.current_org() and counterparty_org_id=${event.organizationId} for update`,
        );
        let id = target.inbound_order_id;
        if (!id) {
          const code = await this.sequence.nextCode(a.receiver, "ING");
          id = (
            await this
              .one(sql`insert into agd.inbound_orders(organization_id,counterparty_org_id,code,contract_id,expected_at,origin,created_by)
select core.current_org(),c.counterparty_org_id,${code},c.id,i.expected_at,${a.code},i.created_by from agd.transfer_intakes i join agd.deposit_contracts c on c.id=i.contract_id where i.id=${a.intake_id} and c.organization_id=core.current_org() returning id`)
          ).id;
          await this
            .rows(sql`insert into agd.inbound_lines(organization_id,counterparty_org_id,inbound_order_id,line_no,description,expected_qty,uom_code,bl_reference,created_by)
select core.current_org(),o.counterparty_org_id,o.id,1,'Contenedor '||i.container_number,${a.expected_packages},i.uom_code,${a.bl_number},i.created_by from agd.inbound_orders o join agd.transfer_intakes i on i.contract_id=o.contract_id where o.id=${id} and i.id=${a.intake_id}`);
        }
        await this.rows(
          sql`update agd.transfer_intakes set linked_at=clock_timestamp(),inbound_order_id=${id} where id=${a.intake_id}`,
        );
        return id;
      },
    );
    await this.rows(
      sql`update tos.transfer_orders set inbound_order_id=${order} where id=${a.id}`,
    );
  }
  private async receive(event: InternalEvent) {
    const [act] = await this.rows<{
      transfer: string;
      terminal: string;
      seal: string;
      received: string;
      signature: string | null;
    }>(sql`select a.id transfer,a.organization_id terminal,r.snapshot->>'receivedSeal' seal,r.signed_version_id signature,
(select sum((line->>'received')::numeric)::text from jsonb_array_elements(r.snapshot->'lines') line) received
from agd.reception_acts r join tos.transfer_orders a on a.inbound_order_id=r.inbound_order_id and a.counterparty_org_id=r.organization_id
where r.id=${event.aggregateId} and r.organization_id=core.current_org()`);
    if (!act) return;
    if (!act.seal || !act.received) throw new Error("TRANSFER_ACT_INCOMPLETE");
    await this.db.withOrganization(
      act.terminal,
      "consumir_evento",
      async () => {
        const [a] = await this.rows<{
          id: string;
          visit_id: string;
          status: string;
          custody_at: string | null;
        }>(
          sql`select id,visit_id,status,custody_at from tos.transfer_orders where id=${act.transfer} and organization_id=core.current_org() and counterparty_org_id=${event.organizationId} for update`,
        );
        if (!a) return;
        if (a.status === "en_transito") {
          await this.rows(
            sql`update tos.transfer_orders set status='recibida',received_at=${event.occurredAt},received_packages=${act.received},received_seal=${act.seal},act_id=${event.aggregateId} where id=${a.id}`,
          );
          const [difference] = await this
            .rows(sql`insert into tos.transfer_discrepancies(organization_id,counterparty_org_id,transfer_id,difference,seal_mismatch)
select organization_id,counterparty_org_id,id,received_packages-expected_packages,received_seal<>seal_number from tos.transfer_orders where id=${a.id} and (received_packages<>expected_packages or received_seal<>seal_number) returning id`);
          const status = difference ? "con_discrepancia" : "conciliada";
          await this.rows(
            sql`update tos.transfer_orders set status=${status} where id=${a.id}`,
          );
          await this.events.emit({
            organizationId: act.terminal,
            name: "tos.transfer.reconciled",
            version: 1,
            aggregateType: "transfer_order",
            aggregateId: a.id,
            payload: { id: a.id, status },
          });
        }
        if (
          event.name === "agd.reception.signed" &&
          act.signature &&
          !a.custody_at
        ) {
          await this.rows(
            sql`update tos.transfer_orders set signed_version_id=${act.signature},custody_at=${event.occurredAt} where id=${a.id}`,
          );
          await this.one(
            sql`update tos.container_visits set status='entregado' where id=${a.visit_id} and status='en_transferencia' returning id`,
          );
          await this.events.emit({
            organizationId: act.terminal,
            name: "tos.visit.changed",
            version: 1,
            aggregateType: "container_visit",
            aggregateId: a.visit_id,
            payload: { id: a.visit_id, status: "entregado" },
          });
        }
      },
    );
  }
}
