import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  contract,
  contractEvidence,
  sourceOrder,
  type contractEdit,
  type setupPageQuery,
} from "@repo/contracts/agd/setup";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { activeOrganization, assertVersion } from "../../identity/index.js";
import { DepositOrderSource } from "../../marketplace/index.js";
import { ContractDrafts } from "./contract-drafts.js";
import { caracasDay, requireAgd, SiteService } from "./site.service.js";

const contractDocumentType = "AGD-AGD-DOC-INF-004";
const projection = sql`c.id,c.code,c.seller_order_id as "sellerOrderId",s.code as "sellerOrderCode",s.customer_name as customer,
  c.site_id as "siteId",c.site_name as "siteName",c.capacity_uom as "capacityUom",c.goods_description as "goodsDescription",
  c.declared_value::text as "declaredValue",c.currency,c.starts_on::text as "startsOn",c.ends_on::text as "endsOn",
  c.day_count_rule as "dayCountRule",c.signed_document_version_id as "signedDocumentVersionId",c.signed_document_id as "signedDocumentId",
  case when c.status='vigente' and c.ends_on<${caracasDay} then 'vencido' else c.status end as status,
  c.drafted_by as "draftedBy",c.row_version as "rowVersion",c.source_terms as "sourceTerms",
  coalesce((select jsonb_agg(jsonb_build_object('concept',r.concept,'chargeBasis',r.charge_basis,
    'unitPrice',r.unit_price::text,'uomCode',r.uom_code) order by r.source_item_id)
    from agd.contract_rates r where r.contract_id=c.id),'[]'::jsonb) as rates`;
type CurrentContract = {
  id: string;
  sellerOrderId: string;
  siteId: string | null;
  status: string;
  organizationId: string;
  depositorId: string;
  draftedBy: string | null;
  rowVersion: number;
  startsOn: string | null;
  endsOn: string | null;
  goodsDescription: string;
  declaredValue: string | null;
  capacityUom: string | null;
  signedDocumentVersionId: string | null;
  signedDocumentId: string | null;
};

function scope(ctx: SessionContext) {
  const org = activeOrganization(ctx);
  return sql`${org} in (c.organization_id,c.counterparty_org_id)
    and (${ctx.recintoId ?? null}::uuid is null or c.site_id in
      (select id from agd.agd_sites where recinto_id=${ctx.recintoId ?? null}::uuid))`;
}
export { scope as contractScope };

@Injectable()
export class ContractsService {
  constructor(
    private readonly db: Database,
    private readonly sites: SiteService,
    private readonly drafts: ContractDrafts,
    private readonly orderSource: DepositOrderSource,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  list(ctx: SessionContext, query: z.output<typeof setupPageQuery>) {
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select ${projection} from agd.deposit_contracts c join market.seller_orders s on s.id=c.seller_order_id
        where ${scope(ctx)} and (${query.cursor ?? null}::uuid is null or c.id<${query.cursor ?? null}::uuid)
        order by c.id desc limit ${query.limit + 1}
      `);
      const items = rows
        .slice(0, query.limit)
        .map((row) => contract.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  get(ctx: SessionContext, id: string) {
    return this.db.run(ctx, () => this.read(ctx, id));
  }

  sources(ctx: SessionContext, query: z.output<typeof setupPageQuery>) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const rows = await this.orderSource.list(
        org,
        query.cursor,
        query.limit + 1,
      );
      const items = rows
        .slice(0, query.limit)
        .map((row) => sourceOrder.parse(row));
      return {
        items,
        nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
      };
    });
  }

  evidence(ctx: SessionContext) {
    const org = requireAgd(ctx);
    return this.db.run(ctx, async () => {
      const result = await this.db.tx().execute(sql`
        select v.id,d.id as "documentId",d.title,v.version_no as version
        from docs.documents d join docs.document_versions v on v.id=d.current_version_id and v.document_id=d.id
        where d.organization_id=${org} and v.organization_id=${org} and d.type_code=${contractDocumentType}
          and v.status='aprobado' and (v.valid_from is null or v.valid_from<=${caracasDay})
          and (v.valid_until is null or v.valid_until>=${caracasDay})
        order by d.updated_at desc,d.id limit 200
      `);
      return result.rows.map((row) => contractEvidence.parse(row));
    });
  }

  create(ctx: SessionContext, sellerOrderId: string) {
    const org = requireAgd(ctx);
    if (ctx.recintoId)
      throw new AppError(
        403,
        "FORBIDDEN",
        "Selecciona el contexto de empresa para preparar el contrato.",
      );
    return this.db.run(ctx, async () => {
      const id = await this.drafts.fromOrder(ctx, org, sellerOrderId);
      if (!id)
        throw new AppError(
          404,
          "NOT_FOUND",
          "Selecciona un subpedido confirmado de depósito.",
        );
      return this.read(ctx, id);
    });
  }

  edit(
    ctx: SessionContext,
    id: string,
    expected: number,
    body: z.output<typeof contractEdit>,
  ) {
    return this.db.run(ctx, async () => {
      const current = await this.ownLock(ctx, id, expected);
      if (current.status !== "borrador" && current.status !== "en_revision")
        throw new AppError(
          409,
          "INVALID_STATE",
          "El estado del contrato no permite editarlo.",
        );
      const site = await this.sites.lock(ctx, body.siteId);
      if (!site.active)
        throw new AppError(
          422,
          "SITE_NOT_AUTHORIZED",
          "Selecciona un recinto activo.",
        );
      const document = body.signedDocumentVersionId
        ? await this.signature(
            current.organizationId,
            body.signedDocumentVersionId,
            body.endsOn,
          )
        : null;
      await this.db.tx().execute(sql`
        update agd.deposit_contracts set site_id=${site.id},site_name=${site.recintoName},capacity_uom=${site.capacityUom},
          goods_description=${body.goodsDescription},declared_value=${body.declaredValue},starts_on=${body.startsOn},ends_on=${body.endsOn},
          day_count_rule=${body.dayCountRule},signed_document_id=${document},signed_document_version_id=${body.signedDocumentVersionId},
          status='borrador',drafted_by=${ctx.userId},row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.record(ctx, id, "agd.contract.updated");
      return this.read(ctx, id);
    });
  }

  submit(ctx: SessionContext, id: string, expected: number) {
    return this.db.run(ctx, async () => {
      const item = await this.ownLock(ctx, id, expected);
      this.requireStatus(item, "borrador");
      await this.complete(ctx, item);
      await this.db.tx().execute(sql`
        update agd.deposit_contracts set status='en_revision',drafted_by=${ctx.userId},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.record(ctx, id, "agd.contract.submitted");
      return this.read(ctx, id);
    });
  }

  approve(ctx: SessionContext, id: string, expected: number) {
    return this.db.run(ctx, async () => {
      const item = await this.ownLock(ctx, id, expected);
      this.requireStatus(item, "en_revision");
      const prepared = await this.db.tx().execute(sql`
        select 1 from ops.audit_events where organization_id=${item.organizationId} and entity_type='deposit_contract'
          and entity_id=${id} and user_id=${ctx.userId}
          and action in ('agd.contract.drafted','agd.contract.updated','agd.contract.submitted') limit 1
      `);
      if (item.draftedBy === ctx.userId || prepared.rowCount)
        throw new AppError(
          422,
          "SAME_PERSON",
          "La aprobación requiere a una persona distinta de quien preparó el contrato.",
        );
      await this.complete(ctx, item);
      const source = await this.orderSource.read(
        item.organizationId,
        item.sellerOrderId,
      );
      if (!source)
        throw new AppError(
          409,
          "INVALID_STATE",
          "El subpedido vinculado ya no está disponible.",
        );
      await this.orderSource.beginExecution(source);
      await this.db.tx().execute(sql`
        update agd.deposit_contracts set status='vigente',approved_by=${ctx.userId},
          row_version=row_version+1,updated_at=clock_timestamp() where id=${id}
      `);
      await this.record(ctx, id, "agd.contract.activated");
      await this.outbox.emit({
        name: "agd.contract.activated",
        version: 1,
        organizationId: item.organizationId,
        aggregateType: "deposit_contract",
        aggregateId: id,
        payload: { sellerOrderId: item.sellerOrderId },
      });
      return this.read(ctx, id);
    });
  }

  private async read(ctx: SessionContext, id: string) {
    const result = await this.db.tx().execute(sql`
      select ${projection} from agd.deposit_contracts c join market.seller_orders s on s.id=c.seller_order_id
      where c.id=${id} and ${scope(ctx)}
    `);
    if (!result.rows[0]) throw new AppError(404, "NOT_FOUND");
    return contract.parse(result.rows[0]);
  }

  private async ownLock(ctx: SessionContext, id: string, expected: number) {
    const org = requireAgd(ctx);
    const result = await this.db.tx().execute<CurrentContract>(sql`
      select c.id,c.organization_id as "organizationId",c.counterparty_org_id as "depositorId",c.seller_order_id as "sellerOrderId",
        c.status,c.site_id as "siteId",c.capacity_uom as "capacityUom",c.starts_on::text as "startsOn",c.ends_on::text as "endsOn",
        c.goods_description as "goodsDescription",c.declared_value::text as "declaredValue",c.drafted_by as "draftedBy",
        c.signed_document_version_id as "signedDocumentVersionId",c.signed_document_id as "signedDocumentId",c.row_version as "rowVersion"
      from agd.deposit_contracts c where c.id=${id} and c.organization_id=${org} and ${scope(ctx)} for update
    `);
    const current = result.rows[0];
    if (!current) throw new AppError(404, "NOT_FOUND");
    assertVersion(current, expected);
    return current;
  }

  private requireStatus(item: CurrentContract, status: string) {
    if (item.status !== status)
      throw new AppError(
        409,
        "INVALID_STATE",
        "El estado del contrato no permite esta operación.",
      );
  }

  private async complete(ctx: SessionContext, item: CurrentContract) {
    if (
      !item.siteId ||
      !item.goodsDescription ||
      item.declaredValue === null ||
      !item.startsOn ||
      !item.endsOn ||
      !item.signedDocumentVersionId
    )
      throw new AppError(
        422,
        "VALIDATION",
        "Completa el recinto, la mercancía, el valor, la vigencia y el documento firmado aprobado.",
      );
    const site = await this.sites.lock(ctx, item.siteId);
    if (!site.active || site.capacityUom !== item.capacityUom)
      throw new AppError(
        422,
        "SITE_NOT_AUTHORIZED",
        "Revisa el recinto y su unidad de capacidad.",
      );
    await this.signature(
      item.organizationId,
      item.signedDocumentVersionId,
      item.endsOn,
    );
  }

  private async signature(org: string, version: string, endsOn: string) {
    const result = await this.db.tx().execute<{ id: string }>(sql`
      select d.id from docs.documents d join docs.document_versions v on v.id=d.current_version_id and v.document_id=d.id
      where v.id=${version} and d.organization_id=${org} and v.organization_id=${org} and d.type_code=${contractDocumentType}
        and v.status='aprobado' and (v.valid_from is null or v.valid_from<=${caracasDay})
        and (v.valid_until is null or v.valid_until>=greatest(${caracasDay},${endsOn}::date))
        and ${endsOn}::date>=${caracasDay} for share of d,v
    `);
    if (!result.rows[0])
      throw new AppError(
        422,
        "SIGNED_DOCUMENT_REQUIRED",
        "Selecciona una versión aprobada del contrato firmado que cubra la vigencia indicada.",
      );
    return result.rows[0].id;
  }

  private record(ctx: SessionContext, id: string, action: string) {
    return this.audit.record(ctx, {
      action,
      entityType: "deposit_contract",
      entityId: id,
      result: "ok",
    });
  }
}
