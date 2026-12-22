import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { z } from "zod";
import {
  invitationRecord,
  quotation,
  receivedRfq,
  rfqDetail,
  rfqRecord,
  supplierOption,
  type quotationBody,
  type rfqBody,
  type purchaseList,
} from "@repo/contracts/market/purchasing";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import {
  activeOrganization,
  assertVersion,
  SequenceService,
} from "../../identity/index.js";
import { inCents } from "../domain/amounts.js";
import { asMoney, isoTime, purchasePage } from "./purchase-records.js";

const responseFields = sql`id,code,subject,requirements,${isoTime(sql`respond_by`)} as "respondBy",row_version as "rowVersion"`;
const requestStatus = sql`case when status='abierta' and respond_by<=clock_timestamp() then 'vencida' else status end as status`;
const invitationStatus = sql`case when status='enviada' and respond_by<=clock_timestamp() then 'vencida' else status end as status`;
type RequestLock = { id: string; status: string; open: boolean };

@Injectable()
export class QuotationService {
  constructor(
    private readonly db: Database,
    private readonly sequence: SequenceService,
    private readonly audit: AuditWriter,
    private readonly outbox: Outbox,
  ) {}

  suppliers(ctx: SessionContext) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute(sql`
        select slug,headline,coverage from market.seller_profiles where is_public and organization_id<>${org}
          and core.market_seller_verified(organization_id) order by headline,id limit 200
      `);
      return rows.map((row) => supplierOption.parse(row));
    });
  }

  listBuyer(ctx: SessionContext, query: z.output<typeof purchaseList>) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        select ${responseFields},${requestStatus} from market.rfqs where organization_id=${org}
        and (${query.cursor ?? null}::uuid is null or id<${query.cursor ?? null}::uuid)
        order by id desc limit ${query.limit + 1}
      `);
      return purchasePage(rows, query.limit, (row) => rfqRecord.parse(row));
    });
  }

  listSeller(ctx: SessionContext, query: z.output<typeof purchaseList>) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const { rows } = await this.db.tx().execute<{ id: string }>(sql`
        select ${responseFields},${invitationStatus},'' as supplier from market.rfq_invitations where organization_id=${org}
        and (${query.cursor ?? null}::uuid is null or id<${query.cursor ?? null}::uuid)
        order by id desc limit ${query.limit + 1}
      `);
      return purchasePage(rows, query.limit, (row) =>
        invitationRecord.parse(row),
      );
    });
  }

  buyerDetail(ctx: SessionContext, id: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, () => this.readBuyer(org, id));
  }

  sellerDetail(ctx: SessionContext, id: string) {
    const org = activeOrganization(ctx);
    return this.db.run(ctx, () => this.readSeller(org, id));
  }

  create(ctx: SessionContext, body: z.output<typeof rfqBody>) {
    const buyer = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      if (Date.parse(body.respondBy) <= Date.now())
        throw new AppError(
          422,
          "RULE_VIOLATION",
          "Indica una fecha de respuesta futura.",
        );
      const tx = this.db.tx();
      const sellers = await tx.execute<{ organization_id: string }>(sql`
        select organization_id from market.seller_profiles
        where slug in (${sql.join(
          body.sellers.map((seller) => sql`${seller}`),
          sql`,`,
        )})
          and is_public and organization_id<>${buyer} and core.market_seller_verified(organization_id)
        order by organization_id
      `);
      if (sellers.rows.length !== body.sellers.length)
        throw new AppError(
          422,
          "RULE_VIOLATION",
          "Selecciona prestadores verificados.",
        );
      const code = await this.sequence.nextCode(buyer, "RFQ");
      const {
        rows: [request],
      } = await tx.execute<{ id: string }>(sql`
        insert into market.rfqs(organization_id,code,subject,requirements,respond_by,created_by)
        values(${buyer},${code},${body.subject},${body.requirements},${body.respondBy},${ctx.userId}) returning id
      `);
      for (const seller of sellers.rows) {
        await this.db.withOrganization(
          seller.organization_id,
          "solicitar_cotizacion",
          async () => {
            const {
              rows: [invitation],
            } = await this.db.tx().execute<{ id: string }>(sql`
            insert into market.rfq_invitations(organization_id,counterparty_org_id,rfq_id,code,subject,requirements,respond_by,created_by)
            values(${seller.organization_id},${buyer},${request!.id},${code},${body.subject},${body.requirements},${body.respondBy},${ctx.userId})
            returning id
          `);
            await this.outbox.emit({
              name: "market.rfq.invited",
              version: 1,
              organizationId: seller.organization_id,
              aggregateType: "rfq_invitation",
              aggregateId: invitation!.id,
              payload: { invitationId: invitation!.id },
            });
          },
        );
      }
      await this.audit.record(ctx, {
        action: "market.rfq.create",
        entityType: "rfq",
        entityId: request!.id,
        result: "ok",
      });
      return this.readBuyer(buyer, request!.id);
    });
  }

  issue(
    ctx: SessionContext,
    invitationId: string,
    expected: number,
    body: z.output<typeof quotationBody>,
  ) {
    const seller = activeOrganization(ctx);
    const totals = body.lines.map((line) =>
      inCents(line.chargeBasis, line.quantity, line.days, line.unitPrice),
    );
    const total = asMoney(totals.reduce((sum, line) => sum + line, 0n));
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const invitation = await this.findInvitation(seller, invitationId);
      const buyer = invitation.counterparty_org_id;
      const request = await this.db.withOrganization(
        buyer,
        "responder_cotizacion",
        () => this.lockRequest(buyer, invitation.rfq_id),
      );
      if (!request.open || !["abierta", "respondida"].includes(request.status))
        throw new AppError(
          409,
          "INVALID_STATE",
          "La solicitud ya está cerrada.",
        );
      const current = (
        await tx.execute<{ status: string; rowVersion: number }>(sql`
        select status,row_version as "rowVersion" from market.rfq_invitations where id=${invitationId} for update
      `)
      ).rows[0]!;
      assertVersion(current, expected);
      if (!["enviada", "respondida"].includes(current.status))
        throw new AppError(409, "INVALID_STATE");
      if (Date.parse(body.validUntil) <= Date.now())
        throw new AppError(
          422,
          "RULE_VIOLATION",
          "La vigencia debe ser futura.",
        );
      if (
        !(
          await tx.execute(
            sql`select code from core.currencies where code=${body.currency}`,
          )
        ).rowCount
      )
        throw new AppError(422, "VALIDATION", "La moneda no está disponible.");
      const previous = (
        await tx.execute<{ id: string; code: string; version_no: number }>(sql`
        select id,code,version_no from market.quotations where rfq_invitation_id=${invitationId} order by version_no desc limit 1
      `)
      ).rows[0];
      if (previous)
        await tx.execute(sql`
        update market.quotations set status='reemplazada',row_version=row_version+1,updated_at=clock_timestamp()
        where id=${previous.id} and status='emitida'
      `);
      const code =
        previous?.code ?? (await this.sequence.nextCode(seller, "COT"));
      const saved = (
        await tx.execute<{ id: string }>(sql`
        insert into market.quotations(organization_id,counterparty_org_id,rfq_id,rfq_invitation_id,code,version_no,
          previous_id,currency,total,valid_until,terms,created_by)
        values(${seller},${buyer},${request.id},${invitationId},${code},${(previous?.version_no ?? 0) + 1},
          ${previous?.id ?? null},${body.currency},${total},${body.validUntil},${body.terms},${ctx.userId}) returning id
      `)
      ).rows[0]!;
      for (const [index, line] of body.lines.entries())
        await tx.execute(sql`
        insert into market.quotation_lines(organization_id,counterparty_org_id,quotation_id,line_no,description,charge_basis,quantity,days,unit_price,line_total)
        values(${seller},${buyer},${saved.id},${index + 1},${line.description},${line.chargeBasis},${line.quantity},${line.days},${line.unitPrice},${asMoney(totals[index]!)})
      `);
      await tx.execute(
        sql`update market.rfq_invitations set status='respondida',row_version=row_version+1,updated_at=clock_timestamp() where id=${invitationId}`,
      );
      await this.db.withOrganization(
        buyer,
        "responder_cotizacion",
        async () => {
          await this.db.tx()
            .execute(sql`update market.rfqs set status='respondida',row_version=row_version+1,updated_at=clock_timestamp()
          where id=${request.id} and status='abierta'`);
        },
      );
      await this.audit.record(ctx, {
        action: "market.quotation.issue",
        entityType: "quotation",
        entityId: saved.id,
        result: "ok",
      });
      await this.outbox.emit({
        name: "market.quotation.issued",
        version: 1,
        organizationId: buyer,
        aggregateType: "rfq",
        aggregateId: request.id,
        payload: { quotationId: saved.id, rfqId: request.id },
      });
      return this.readSeller(seller, invitationId);
    });
  }

  accept(ctx: SessionContext, quoteId: string, expected: number) {
    const buyer = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const tx = this.db.tx();
      const quote = (
        await tx.execute<{
          id: string;
          organization_id: string;
          rfq_id: string;
          rfq_invitation_id: string;
        }>(sql`
        select id,organization_id,rfq_id,rfq_invitation_id from market.quotations where id=${quoteId} and counterparty_org_id=${buyer}
      `)
      ).rows[0];
      if (!quote) throw new AppError(404, "NOT_FOUND");
      const request = await this.lockRequest(buyer, quote.rfq_id);
      if (request.status !== "respondida")
        throw new AppError(409, "INVALID_STATE");
      await this.db.withOrganization(
        quote.organization_id,
        "aceptar_cotizacion",
        async () => {
          const active = (
            await this.db.tx().execute<{
              rowVersion: number;
              status: string;
              in_time: boolean;
            }>(sql`
          select row_version as "rowVersion",status,valid_until>clock_timestamp() as in_time
          from market.quotations where id=${quoteId} for update
        `)
          ).rows[0]!;
          assertVersion(active, expected);
          if (active.status !== "emitida" || !active.in_time)
            throw new AppError(
              409,
              "QUOTE_UNAVAILABLE",
              "La cotización venció o fue reemplazada.",
            );
          await this.db.tx()
            .execute(sql`update market.quotations set status='aceptada',accepted_by=${ctx.userId},accepted_at=clock_timestamp(),
          row_version=row_version+1,updated_at=clock_timestamp() where id=${quoteId}`);
        },
      );
      await tx.execute(
        sql`update market.rfqs set status='adjudicada',row_version=row_version+1,updated_at=clock_timestamp() where id=${request.id}`,
      );
      await this.closeInvitations(request.id, buyer, quote.rfq_invitation_id);
      await this.audit.record(ctx, {
        action: "market.quotation.accept",
        entityType: "quotation",
        entityId: quoteId,
        result: "ok",
      });
      await this.outbox.emit({
        name: "market.quotation.accepted",
        version: 1,
        organizationId: quote.organization_id,
        aggregateType: "rfq_invitation",
        aggregateId: quote.rfq_invitation_id,
        payload: {
          quotationId: quoteId,
          invitationId: quote.rfq_invitation_id,
        },
      });
      return this.readBuyer(buyer, request.id);
    });
  }

  cancel(ctx: SessionContext, id: string, expected: number) {
    const buyer = activeOrganization(ctx);
    return this.db.run(ctx, async () => {
      const request = await this.lockRequest(buyer, id);
      const row = (
        await this.db
          .tx()
          .execute<{ rowVersion: number }>(
            sql`select row_version as "rowVersion" from market.rfqs where id=${id}`,
          )
      ).rows[0]!;
      assertVersion(row, expected);
      if (!["abierta", "respondida"].includes(request.status))
        throw new AppError(409, "INVALID_STATE");
      await this.db
        .tx()
        .execute(
          sql`update market.rfqs set status='cancelada',row_version=row_version+1,updated_at=clock_timestamp() where id=${id}`,
        );
      await this.closeInvitations(id, buyer);
      await this.audit.record(ctx, {
        action: "market.rfq.cancel",
        entityType: "rfq",
        entityId: id,
        result: "ok",
      });
      return this.readBuyer(buyer, id);
    });
  }

  private async closeInvitations(id: string, buyer: string, except?: string) {
    const { rows } = await this.db.tx().execute<{
      id: string;
      organization_id: string;
    }>(sql`
      select id,organization_id from market.rfq_invitations where rfq_id=${id} and counterparty_org_id=${buyer}
        and (${except ?? null}::uuid is null or id<>${except ?? null}::uuid) order by organization_id
    `);
    for (const row of rows)
      await this.db.withOrganization(
        row.organization_id,
        "aceptar_cotizacion",
        async () => {
          await this.db
            .tx()
            .execute(
              sql`update market.rfq_invitations set status='cerrada',row_version=row_version+1,updated_at=clock_timestamp() where id=${row.id}`,
            );
        },
      );
  }

  private async findInvitation(seller: string, id: string) {
    const { rows } = await this.db.tx().execute<{
      rfq_id: string;
      counterparty_org_id: string;
    }>(sql`
      select rfq_id,counterparty_org_id from market.rfq_invitations where id=${id} and organization_id=${seller}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }

  private async lockRequest(buyer: string, id: string) {
    const { rows } = await this.db.tx().execute<RequestLock>(sql`
      select id,status,respond_by>clock_timestamp() as open from market.rfqs where id=${id} and organization_id=${buyer} for update
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return rows[0];
  }

  private async readBuyer(buyer: string, id: string) {
    const tx = this.db.tx();
    const picked = await tx.execute(
      sql`select ${responseFields},${requestStatus} from market.rfqs where id=${id} and organization_id=${buyer}`,
    );
    if (!picked.rows[0]) throw new AppError(404, "NOT_FOUND");
    const invitations = await tx.execute(sql`
      select ${responseFields},${invitationStatus},
        coalesce((select sp.headline from market.seller_profiles sp where sp.organization_id=i.organization_id),
          (select trade_name from core.organization_directory where id=i.organization_id)) as supplier
      from market.rfq_invitations i where rfq_id=${id} and counterparty_org_id=${buyer} order by i.id
    `);
    return rfqDetail.parse({
      ...picked.rows[0],
      invitations: invitations.rows,
      quotations: await this.readQuotes(
        sql`q.rfq_id=${id} and q.counterparty_org_id=${buyer}`,
      ),
    });
  }

  private async readSeller(seller: string, id: string) {
    const { rows } = await this.db.tx().execute(sql`
      select ${responseFields},${invitationStatus},'' as supplier from market.rfq_invitations where id=${id} and organization_id=${seller}
    `);
    if (!rows[0]) throw new AppError(404, "NOT_FOUND");
    return receivedRfq.parse({
      ...rows[0],
      quotations: await this.readQuotes(
        sql`q.rfq_invitation_id=${id} and q.organization_id=${seller}`,
      ),
    });
  }

  private async readQuotes(where: ReturnType<typeof sql>) {
    const { rows } = await this.db.tx().execute(sql`
      select q.id,q.rfq_invitation_id as "invitationId",q.code,q.currency,q.total::text,q.terms,
        q.version_no as version,q.row_version as "rowVersion",${isoTime(sql`q.valid_until`)} as "validUntil",
        case when q.status='emitida' and q.valid_until<=clock_timestamp() then 'vencida' else q.status end as status,
        coalesce((select sp.headline from market.seller_profiles sp where sp.organization_id=q.organization_id),
          (select trade_name from core.organization_directory where id=q.organization_id)) as supplier,
        (select jsonb_agg(jsonb_build_object('id',l.id,'description',l.description,'chargeBasis',l.charge_basis,
          'quantity',l.quantity::text,'days',l.days,'unitPrice',l.unit_price::text,'total',l.line_total::text) order by l.line_no)
          from market.quotation_lines l where l.quotation_id=q.id) as lines
      from market.quotations q where ${where} order by q.rfq_invitation_id,q.version_no desc
    `);
    return rows.map((row) => quotation.parse(row));
  }
}
