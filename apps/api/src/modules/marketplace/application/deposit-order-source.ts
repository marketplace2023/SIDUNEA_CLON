import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Database } from "../../../platform/db/database.js";
import { AppError } from "../../../platform/http/app-error.js";

type Source = {
  id: string;
  code: string;
  customer: string;
  organizationId: string;
  depositorId: string;
  orderId: string;
  currency: string;
  status: string;
};
const sourceFields = sql`s.id,s.code,s.customer_name as customer,s.currency,s.status,
  s.organization_id as "organizationId",s.counterparty_org_id as "depositorId",s.order_id as "orderId"`;

@Injectable()
export class DepositOrderSource {
  constructor(private readonly db: Database) {}

  async list(
    organizationId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    const result = await this.db.tx().execute<Source>(sql`
      select ${sourceFields} from market.seller_orders s
      where s.organization_id=${organizationId} and s.status='confirmado'
        and (${cursor ?? null}::uuid is null or s.id<${cursor ?? null}::uuid)
        and exists(select 1 from market.order_items i where i.seller_order_id=s.id and i.executor in ('agd','wms'))
      order by s.id desc limit ${limit}
    `);
    return result.rows;
  }

  async read(organizationId: string, id: string) {
    const result = await this.db.tx().execute<Source>(sql`
      select ${sourceFields} from market.seller_orders s
      where s.organization_id=${organizationId} and s.id=${id}
    `);
    return result.rows[0];
  }

  async lines(id: string) {
    const result = await this.db.tx().execute<{
      id: string;
      description: string;
      charge_basis: string;
      unit_price: string;
      uom_code: string | null;
      terms: string | null;
    }>(sql`
      select i.id,i.description,i.charge_basis,i.unit_price::text,i.uom_code,q.terms
      from market.order_items i
      left join market.quotation_lines l on l.id=i.quotation_line_id
      left join market.quotations q on q.id=l.quotation_id
      where i.seller_order_id=${id} and i.executor in ('agd','wms') order by i.id
    `);
    return result.rows;
  }

  async beginExecution(source: Source) {
    await this.db.withOrganization(
      source.depositorId,
      "activar_subpedido_deposito",
      async () => {
        await this.db.tx().execute(sql`
        select id from market.orders where id=${source.orderId} and organization_id=${source.depositorId} for update
      `);
      },
    );
    const changed = await this.db.tx().execute(sql`
      update market.seller_orders set status='en_ejecucion',row_version=row_version+1,updated_at=clock_timestamp()
      where id=${source.id} and organization_id=${source.organizationId} and status='confirmado'
      returning id
    `);
    if (!changed.rowCount)
      throw new AppError(
        409,
        "INVALID_STATE",
        "El subpedido debe seguir confirmado para activar el contrato.",
      );
    await this.db.withOrganization(
      source.depositorId,
      "activar_subpedido_deposito",
      async () => {
        await this.db.tx().execute(sql`
        update market.orders set status='en_ejecucion',row_version=row_version+1,updated_at=clock_timestamp()
        where id=${source.orderId} and organization_id=${source.depositorId} and status='confirmado'
      `);
      },
    );
  }
}
