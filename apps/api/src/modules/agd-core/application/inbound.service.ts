import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  inbound,
  type inboundInput,
  type inboundEdit,
  type setupPageQuery,
} from "@repo/contracts/agd/setup";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { assertVersion, SequenceService } from "../../identity/index.js";
import { contractScope } from "./contracts.service.js";
import { caracasDay, requireAgd, SiteService } from "./site.service.js";

type ContractForInbound = {
  id: string;
  organizationId: string;
  depositorId: string;
  siteId: string | null;
  capacityUom: string | null;
  rowVersion: number;
  status: string;
};
const parent = sql`c.id,c.organization_id as "organizationId",c.counterparty_org_id as "depositorId",
  c.site_id as "siteId",c.capacity_uom as "capacityUom"`;
const timestamp = (expression: ReturnType<typeof sql>) =>
  sql`to_char(${expression} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const projection = (
  ctx: SessionContext,
) => sql`i.id,i.code,i.contract_id as "contractId",c.code as "contractCode",c.site_name as "siteName",
  ${timestamp(sql`i.expected_at`)} as "expectedAt",i.origin,i.status,${timestamp(sql`i.authorized_at`)} as "authorizedAt",
  i.row_version as "rowVersion",
  case when ${ctx.permissions.has("wms.receipt.count")} and i.status in ('autorizada','en_recepcion') then '[]'::jsonb
  else coalesce((select jsonb_agg(jsonb_build_object('description',l.description,'quantity',l.expected_qty::text,
    'uom',l.uom_code,'blReference',l.bl_reference) order by l.line_no)
    from agd.inbound_lines l where l.inbound_order_id=i.id),'[]'::jsonb) end as lines`;

@Injectable()
export class InboundService {
  constructor(
    private readonly db: Database,
    private readonly sequence: SequenceService,
    private readonly sites: SiteService,
    private readonly audit: AuditWriter,
  ) {}

  list(ctx: SessionContext, query: z.output<typeof setupPageQuery>) {
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        select ${projection(ctx)} from agd.inbound_orders i join agd.deposit_contracts c on c.id=i.contract_id
        where ${contractScope(ctx)} and (${query.cursor ?? null}::uuid is null or i.id<${query.cursor ?? null}::uuid)
        order by i.id desc limit ${query.limit + 1}
      `);
      const items = result.rows
        .slice(0, query.limit)
        .map((row) => inbound.parse(row));
      return {
        items,
        nextCursor: result.rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  get(ctx: SessionContext, id: string) {
    return this.db.run(ctx, () => this.read(ctx, id));
  }

  create(ctx: SessionContext, body: z.output<typeof inboundInput>) {
    return this.db.run(ctx, () => this.open(ctx, body));
  }
  /** Crea la orden dentro de la transacción en curso. */
  async open(ctx: SessionContext, body: z.output<typeof inboundInput>) {
    const tx = this.db.tx();
    const result = await tx.execute<ContractForInbound>(sql`
      select ${parent} from agd.deposit_contracts c where c.id=${body.contractId} and ${contractScope(ctx)}
    `);
    const contract = result.rows[0];
    if (!contract) throw new AppError(404, "NOT_FOUND");
    await this.validateSchedule(contract.id, body.expectedAt);
    this.checkUnits(contract, body.lines);
    const code = await this.db.withOrganization(
      contract.organizationId,
      "numerar_ingreso",
      () => this.sequence.nextCode(contract.organizationId, "ING"),
    );
    const created = await tx.execute<{ id: string }>(sql`
      insert into agd.inbound_orders(organization_id,counterparty_org_id,code,contract_id,expected_at,origin,created_by)
      values(${contract.organizationId},${contract.depositorId},${code},${contract.id},${body.expectedAt},${body.origin},${ctx.userId})
      returning id
    `);
    const id = created.rows[0]!.id;
    await this.writeLines(ctx, id, contract, body.lines);
    await this.audit.record(ctx, {
      action: "agd.inbound.created",
      entityType: "inbound_order",
      entityId: id,
      result: "ok",
    });
    return this.read(ctx, id);
  }

  edit(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof inboundEdit>,
  ) {
    return this.db.run(ctx, async () => {
      const contract = await this.lock(ctx, id, expected);
      await this.validateSchedule(contract.id, body.expectedAt);
      this.checkUnits(contract, body.lines);
      await this.db.tx().execute(sql`
        update agd.inbound_orders set expected_at=${body.expectedAt},origin=${body.origin},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.db
        .tx()
        .execute(
          sql`delete from agd.inbound_lines where inbound_order_id=${id}`,
        );
      await this.writeLines(ctx, id, contract, body.lines);
      await this.audit.record(ctx, {
        action: "agd.inbound.updated",
        entityType: "inbound_order",
        entityId: id,
        result: "ok",
      });
      return this.read(ctx, id);
    });
  }

  authorize(ctx: SessionContext, id: string, expected: number) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const contract = await this.lock(ctx, id, expected, org);
      const item = await this.read(ctx, id);
      if (!contract.siteId)
        throw new AppError(
          422,
          "CONTRACT_NOT_ACTIVE",
          "La orden requiere un contrato vigente con recinto.",
        );
      await this.validateSchedule(contract.id, item.expectedAt);
      this.checkUnits(contract, item.lines);
      const signed = await this.db.tx().execute(sql`
        select v.id from agd.deposit_contracts c join docs.document_versions v on v.id=c.signed_document_version_id
        where c.id=${contract.id} and v.organization_id=${org} and v.status='aprobado'
          and (v.valid_from is null or v.valid_from<=${caracasDay})
          and (v.valid_until is null or v.valid_until>=(${item.expectedAt}::timestamptz at time zone 'America/Caracas')::date)
        for share of v
      `);
      if (!signed.rowCount)
        throw new AppError(
          422,
          "CONTRACT_NOT_ACTIVE",
          "El respaldo aprobado del contrato debe seguir vigente.",
        );
      const site = await this.sites.lock(ctx, contract.siteId);
      if (site.capacityUom !== contract.capacityUom)
        throw new AppError(
          422,
          "VALIDATION",
          "Revisa la unidad de capacidad del contrato.",
        );
      const authorizationId = await this.sites.authorize(site.id, id);
      await this.db.tx().execute(sql`
        update agd.inbound_orders set status='autorizada',authorized_by=${ctx.userId},authorized_at=clock_timestamp(),
          authorization_id=${authorizationId},row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.audit.record(ctx, {
        action: "agd.inbound.authorized",
        entityType: "inbound_order",
        entityId: id,
        result: "ok",
      });
      return this.read(ctx, id);
    });
  }

  private async read(ctx: SessionContext, id: string) {
    const result = await this.db.tx().execute(sql`
      select ${projection(ctx)} from agd.inbound_orders i join agd.deposit_contracts c on c.id=i.contract_id
      where i.id=${id} and ${contractScope(ctx)}
    `);
    if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
    return inbound.parse(result.rows[0]);
  }

  private async lock(
    ctx: SessionContext,
    id: string,
    expected: number,
    org?: string,
  ) {
    const result = await this.db.tx().execute<ContractForInbound>(sql`
      select ${parent},i.status,i.row_version as "rowVersion"
      from agd.inbound_orders i join agd.deposit_contracts c on c.id=i.contract_id
      where i.id=${id} and ${contractScope(ctx)} and (${org ?? null}::uuid is null or i.organization_id=${org ?? null})
      for update of i
    `);
    const current = result.rows[0];
    if (!current) throw new AppError(404, "NOT_FOUND");
    assertVersion(current, expected);
    if (current.status !== "borrador")
      throw new AppError(
        409,
        "INVALID_STATE",
        "Solo se puede cambiar o autorizar una orden en borrador.",
      );
    return current;
  }

  private async validateSchedule(id: string, expectedAt: string) {
    const result = await this.db.tx().execute<{
      active: boolean;
      future: boolean;
    }>(sql`
      select (c.status='vigente' and c.starts_on<=${caracasDay} and c.ends_on>=${caracasDay}
        and (${expectedAt}::timestamptz at time zone 'America/Caracas')::date between c.starts_on and c.ends_on) as active,
        (${expectedAt}::timestamptz>clock_timestamp()) as future
      from agd.deposit_contracts c where c.id=${id}
    `);
    if (!result.rows[0]?.active)
      throw new AppError(
        422,
        "CONTRACT_NOT_ACTIVE",
        "El contrato debe estar vigente hoy y en la fecha prevista.",
      );
    if (!result.rows[0].future)
      throw new AppError(
        422,
        "VALIDATION",
        "La fecha prevista debe estar en el futuro.",
      );
  }

  private checkUnits(
    contract: ContractForInbound,
    lines: z.output<typeof inboundEdit>["lines"],
  ) {
    if (lines.some((line) => line.uom !== contract.capacityUom))
      throw new AppError(
        422,
        "VALIDATION",
        "Las líneas deben usar la unidad de capacidad del recinto.",
      );
  }

  private async writeLines(
    ctx: SessionContext,
    id: string,
    contract: ContractForInbound,
    lines: z.output<typeof inboundEdit>["lines"],
  ) {
    await this.db.tx().execute(sql`
      insert into agd.inbound_lines(organization_id,counterparty_org_id,inbound_order_id,line_no,description,expected_qty,uom_code,bl_reference,created_by)
      values ${sql.join(
        lines.map(
          (
            line,
            index,
          ) => sql`(${contract.organizationId},${contract.depositorId},${id},${index + 1},
        ${line.description},${line.quantity},${line.uom},${line.blReference},${ctx.userId})`,
        ),
        sql`,`,
      )}
    `);
  }
}
