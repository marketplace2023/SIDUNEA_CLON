import { Injectable, type OnModuleInit } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import {
  AuditWriter,
  type CommandContext,
} from "../../../platform/audit/audit-writer.js";
import { EventRegistry } from "../../../platform/events/registry.js";
import { DepositOrderSource } from "../../marketplace/index.js";
import { SequenceService } from "../../identity/index.js";

@Injectable()
export class ContractDrafts {
  constructor(
    private readonly db: Database,
    private readonly orders: DepositOrderSource,
    private readonly sequence: SequenceService,
    private readonly audit: AuditWriter,
  ) {}

  async fromOrder(
    ctx: CommandContext,
    organizationId: string,
    sellerOrderId: string,
  ) {
    const tx = this.db.tx();
    const source = await this.orders.read(organizationId, sellerOrderId);
    if (!source) return;
    const existing = () =>
      tx.execute<{ id: string }>(sql`
      select id from agd.deposit_contracts where organization_id=${organizationId} and seller_order_id=${sellerOrderId}
      order by version_no desc limit 1
    `);
    const found = (await existing()).rows[0];
    if (found || source.status !== "confirmado") return found?.id;
    const lines = await this.orders.lines(source.id);
    if (!lines.length) return;
    const terms = [
      ...new Set(lines.flatMap((line) => (line.terms ? [line.terms] : []))),
    ];
    const code = await this.sequence.nextCode(organizationId, "DEP");
    const inserted = await tx.execute<{ id: string }>(sql`
      insert into agd.deposit_contracts(organization_id,counterparty_org_id,code,seller_order_id,currency,source_terms,drafted_by,created_by)
      values(${organizationId},${source.depositorId},${code},${sellerOrderId},${source.currency},${JSON.stringify(terms)}::jsonb,
        ${ctx.userId ?? null},${ctx.userId ?? null})
      on conflict(seller_order_id,version_no) do nothing returning id
    `);
    const id = inserted.rows[0]?.id;
    if (!id) return (await existing()).rows[0]?.id;
    await tx.execute(sql`
      insert into agd.contract_rates(organization_id,counterparty_org_id,contract_id,source_item_id,concept,charge_basis,unit_price,uom_code)
      values ${sql.join(
        lines.map(
          (
            line,
          ) => sql`(${organizationId},${source.depositorId},${id},${line.id},
        ${line.description},${line.charge_basis},${line.unit_price},${line.uom_code})`,
        ),
        sql`,`,
      )}
    `);
    await this.audit.record(ctx, {
      action: "agd.contract.drafted",
      entityType: "deposit_contract",
      entityId: id,
      result: "ok",
    });
    return id;
  }
}

@Injectable()
export class DepositContractConsumer implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly drafts: ContractDrafts,
    private readonly registry: EventRegistry,
  ) {}

  onModuleInit() {
    this.registry.add({
      code: "agd.contract.draft",
      name: "market.order.confirmed",
      version: 1,
      receive: async (event) => {
        const organization = await this.db.tx().execute(sql`
          select 1 from core.organizations where id=${event.organizationId} and kind='agd'
        `);
        if (organization.rowCount)
          await this.drafts.fromOrder(
            {
              mode: "tenant",
              orgId: event.organizationId,
              traceId: event.eventId,
            },
            event.organizationId,
            event.aggregateId,
          );
      },
    });
  }
}
