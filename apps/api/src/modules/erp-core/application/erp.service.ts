import { CommandQueries } from "../../../platform/db/command-queries.js";
import { PAYMENT_COMMAND, type PaymentCommand } from "./payment-port.js";
import { Inject, Injectable } from "@nestjs/common";
import { sql, type SQL } from "drizzle-orm";
import { extras, workspace, type Command } from "@repo/contracts/erp/records";
import { Database } from "../../../platform/db/database.js";
import { AuditWriter } from "../../../platform/audit/audit-writer.js";
import { Outbox } from "../../../platform/events/outbox.js";
import { AppError } from "../../../platform/http/app-error.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
import { readFinance } from "./workspace.js";
const today = sql`(clock_timestamp() at time zone 'America/Caracas')::date`;
type Saved = { id: string; status: string };
type WithMoney = Saved & { currency: string; amount: string };
function fail(detail: string, code = "INVALID_STATE"): never {
  throw new AppError(422, code, detail);
}
@Injectable()
export class ErpService extends CommandQueries {
  constructor(
    db: Database,
    @Inject(PAYMENT_COMMAND) private readonly payment: PaymentCommand,
    private readonly audit: AuditWriter,
    private readonly events: Outbox,
  ) {
    super(db);
  }
  private emit(org: string, name: string, id: string) {
    return this.events.emit({
      organizationId: org,
      name,
      aggregateType: name.split(".")[1]!,
      aggregateId: id,
      version: 1,
      payload: { id },
    });
  }
  workspace(ctx: SessionContext) {
    return this.db.run(ctx, async () =>
      workspace.parse({
        ...(await readFinance(this.db, ctx)),
        extra: await this.more(ctx, "erp"),
      }),
    );
  }

  extra(ctx: SessionContext, mode: "titles" | "moderation") {
    return this.db.run(ctx, () => this.more(ctx, mode));
  }
  private async more(
    ctx: SessionContext,
    mode: "titles" | "moderation" | "erp",
  ) {
    const titles = mode === "titles" && !ctx.recintoId,
      moderate = mode === "moderation",
      erp = mode === "erp" && !ctx.recintoId;
    const accounting = erp && ctx.permissions.has("fiscal.book.close"),
      agd = titles && ctx.orgKind === "agd";
    const list = (enabled: boolean, q: SQL) => (enabled ? this.rows(q) : []);
    return extras.parse({
      documents: await list(
        agd,
        sql`select v.id,d.title title,d.type_code kind from docs.release_versions v join docs.documents d on d.id=v.document_id where d.organization_id=core.current_org()`,
      ),
      custodys: await list(
        agd,
        sql`select id,code||' · '||(received_qty+adjusted_qty-released_qty)||' '||uom_code title from agd.custody_records where organization_id=core.current_org() and received_qty+adjusted_qty>released_qty`,
      ),
      creditors: await list(
        agd,
        sql`select id,trade_name title from core.organization_directory where id<>core.current_org() and kind<>'plataforma'`,
      ),
      certificates: await list(
        titles,
        sql`select id,folio title,quantity::text amount,status,valid_until::text detail,legal_document_id doc from agd.deposit_certificates order by id desc`,
      ),
      pledges: await list(
        titles,
        sql`select p.id,c.folio||' · '||p.quantity||' unidades' title,p.currency,p.secured_amount::text amount,p.status,p.due_on::text detail,p.release_document_id doc
          from agd.pledges p join agd.deposit_certificates c on c.id=p.certificate_id
          where ${ctx.orgKind !== "financiera"} or (p.creditor_org_id=core.current_org() and p.status<>'borrador') order by p.id desc`,
      ),
      sellers: await list(
        erp,
        sql`select id,code title,status,currency,total::text amount,organization_id=core.current_org() mine from market.seller_orders where status<>'cancelado' order by id desc`,
      ),
      reviews: await list(
        erp || moderate,
        sql`select r.id,r.rating||' / 5' title,r.body detail,r.status,r.seller_order_id parent from market.reviews r where ${moderate} or r.organization_id=core.current_org() or exists(select from market.seller_orders s where s.id=r.seller_order_id and s.organization_id=core.current_org()) order by r.id desc`,
      ),
      disputes: await list(
        erp || moderate,
        sql`select id,reason title,amount::text,status,seller_order_id parent,resolution detail from market.disputes order by id desc`,
      ),
      books: await list(
        accounting,
        sql`select id,kind||' · '||lower(period)||' al '||(upper(period)-1) title,status,difference_reason detail from fiscal.tax_books order by id desc`,
      ),
      entriesFiscal: await list(
        accounting,
        sql`select l.id,l.book_id parent,l.document_number||' · '||l.party_name title,l.issued_on::text detail,i.currency,(l.taxable+l.tax)::text amount from fiscal.tax_book_entries l join erp.invoices i on i.id=l.source_id order by l.line_no`,
      ),
      withholdings: await list(
        accounting,
        sql`select w.id,upper(w.concept)||' · '||w.number title,w.amount::text,i.currency,w.direction status,i.number detail,w.document_id doc from fiscal.withholdings w join erp.invoices i on i.id=w.invoice_id`,
      ),
      obligations: await list(
        accounting,
        sql`select id,code||' · '||concept title from fiscal.obligations`,
      ),
      returns: await list(
        accounting,
        sql`select r.id,o.code title,r.filed_total::text amount,'Interno '||r.internal_total||' · Diferencia '||(r.filed_total-r.internal_total) detail,r.receipt_document_id doc from fiscal.tax_returns r join fiscal.obligations o on o.id=r.obligation_id`,
      ),
    });
  }
  async run(ctx: SessionContext, cmd: Command) {
    const org = ctx.orgId;
    if (!org || ctx.recintoId)
      throw new AppError(
        403,
        "FORBIDDEN",
        "Selecciona el perfil de organización para operar en el ERP.",
      );
    try {
      return await this.db.run(ctx, async () => {
        const result = await this.command(org, ctx.userId, cmd);
        await this.audit.record(ctx, {
          action: "erp." + cmd.kind,
          entityType: "erp_operation",
          entityId: result.id,
          result: "ok",
        });
        return { id: result.id, status: result.status };
      });
    } catch (error) {
      const cause = (
        error as { cause?: { code?: string; constraint?: string } }
      )?.cause;
      if (cause?.code === "23505" || cause?.code === "23P01")
        throw new AppError(
          409,
          cause.constraint === "payment_reference_uq"
            ? "DUPLICATE_REFERENCE"
            : "DUPLICATE_RECORD",
          "Ya existe un registro para esa referencia, origen o período.",
        );
      throw error;
    }
  }
  async document(version: string, types?: string[]) {
    const doc = await this.one<{ id: string; kind: string }>(
      sql`select d.id,d.type_code kind from docs.documents d join docs.release_versions v on v.document_id=d.id where d.organization_id=core.current_org() and v.id=${version} for share of d`,
      "El documento debe estar aprobado, vigente y pertenecer a la organización.",
    );
    if (types && !types.includes(doc.kind)) fail("Tipo documental incorrecto.");
    return doc.id;
  }
  private async share(doc: string, grantee: string, source: string) {
    await this
      .rows(sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until)
values(core.current_org(),${grantee},'document',${doc},'read','Evidencia comercial','orden',${source},now()+interval '1 year')`);
  }
  private async period() {
    return (
      await this.one(
        sql`select id from erp.accounting_periods where period @> ${today} and status='abierto' for share`,
        "Abre un período contable que incluya la fecha actual.",
      )
    ).id;
  }
  async entry(
    user: string,
    event: string,
    source: WithMoney,
    reverse?: string,
    reason?: string,
  ) {
    const period = await this.period();
    const e = await this
      .one(sql`insert into erp.journal_entries(organization_id,code,entry_date,period_id,description,functional_currency,amount,source_type,source_id,reverses_id,created_by)
values(core.current_org(),'ASI-'||uuidv7(),${today},${period},${reason ?? event},${source.currency},${source.amount},${event},${source.id},${reverse ?? null},${user}) returning id,status`);
    return this.post(user, e.id, false);
  }
  private async post(user: string, id: string, manual: boolean) {
    const e = await this.one<
      WithMoney & { source_type: string; reverses_id: string | null }
    >(
      sql`select e.id,e.status,e.amount,e.functional_currency currency,e.source_type,e.reverses_id from erp.journal_entries e join erp.accounting_periods p on p.id=e.period_id where e.id=${id} and e.status='borrador' and p.status='abierto' for update of e for share of p`,
      "El asiento debe estar en borrador y el período abierto.",
    );
    const lines = await this.rows(
      e.reverses_id
        ? sql`insert into erp.journal_lines(organization_id,entry_id,line_no,account_id,cost_center_id,debit,credit)
select core.current_org(),${id},line_no,account_id,cost_center_id,credit,debit from erp.journal_lines where entry_id=${e.reverses_id} returning id`
        : sql`insert into erp.journal_lines(organization_id,entry_id,line_no,account_id,cost_center_id,debit,credit)
select core.current_org(),${id},n,case when (n=1)<>(${e.source_type}='ajuste_comision') then debit_account_id else credit_account_id end,coalesce((select r.cost_center_id from erp.journal_entries j join erp.vendor_bills b on j.source_id=b.id join erp.purchase_orders o on o.id=b.purchase_order_id join erp.purchase_requests r on r.id=o.request_id where j.id=${id} and j.source_type='factura_proveedor'),cost_center_id),
case n when 1 then ${e.amount}::numeric else 0 end,case n when 2 then ${e.amount}::numeric else 0 end
from erp.posting_rules cross join generate_series(1,2) n where event_kind=${e.source_type === "ajuste_comision" ? "comision" : e.source_type} returning id`,
    );
    if (!lines.length && !manual) return { id, status: "borrador" };
    if (lines.length !== 2)
      fail("Configura la regla contable antes de contabilizar.");
    await this.rows(
      sql`update erp.journal_entries set posted_at=clock_timestamp(),posted_by=${user},status='contabilizado' where id=${id}`,
    );
    await this.emit(
      (await this.one(sql`select core.current_org() id`)).id,
      "erp.entry.posted",
      id,
    );
    return { id, status: "contabilizado" };
  }
  private async issue(
    org: string,
    user: string,
    id: string,
    due?: string,
    version?: string,
  ) {
    const doc = version
      ? await this.document(version, [
          "AGD-SEN-DOC-INF-006",
          "AGD-ERP-DOC-INF-006",
        ])
      : null;
    await this.rows(
      sql`select pg_advisory_xact_lock(hashtextextended(${org},501))`,
    );
    const item = await this.one<
      WithMoney & {
        kind: string;
        buyer: string;
        seller_order_id: string | null;
      }
    >(
      sql`update erp.invoices i set status='emitida',issued_on=${today},due_on=coalesce(${due ?? null}::date,${today}),fiscal_document_id=${doc},
number=upper(i.kind)||'-'||(select count(*)+1 from erp.invoices where organization_id=core.current_org() and kind=i.kind and number is not null)
where i.id=${id} and i.organization_id=core.current_org() and i.status='borrador' and i.total>0 and coalesce(${due ?? null}::date,${today})>=${today}
and not exists(select from erp.invoice_lines l left join agd.custody_charges ch on ch.id=l.charge_id left join market.executions x on x.id=l.execution_id where l.invoice_id=i.id and ((l.charge_id is not null and ch.status is distinct from 'aprobado') or (l.execution_id is not null and (x.status is distinct from 'aceptada' or not exists(select from docs.release_versions v where v.id=x.version_id)))))
returning id,status,kind,currency,total amount,counterparty_org_id buyer,seller_order_id`,
      "Verifica el borrador, la evidencia y la fecha de vencimiento.",
    );
    if (doc) await this.share(doc, item.buyer, id);
    await this.rows(
      sql`update agd.custody_charges set status='facturado',row_version=row_version+1 where id in(select charge_id from erp.invoice_lines where invoice_id=${id})`,
    );
    await this.entry(user, item.kind, item);
    if (item.seller_order_id) {
      await this.one(
        sql`insert into market.commissions(organization_id,seller_order_id,rule_id,source_kind,source_id,currency,base_amount,rate,amount)
select core.current_org(),i.seller_order_id,r.id,i.kind,i.id,i.currency,i.total*signum,r.rate,round(i.total*r.rate,2)*signum
from erp.invoices i join market.commission_rules r on r.organization_id=i.organization_id and i.issued_on between r.valid_from and r.valid_until and r.approved_by is not null
cross join lateral(select case when i.kind='nota_credito' then -1 else 1 end signum) q where i.id=${id} returning id`,
        "Configura la comisión vigente del prestador antes de emitir.",
      );
    }
    await this.emit(org, "erp.invoice.issued", id);
    return item;
  }
  private async command(
    org: string,
    user: string,
    cmd: Command,
  ): Promise<Saved> {
    const { id } = cmd;
    const { kind, body: b } = cmd;
    switch (kind) {
      case "withhold": {
        const doc = await this.document(b.versionId, [
          "AGD-SEN-DOC-INF-009",
          "AGD-SEN-DOC-INF-010",
          "AGD-ERP-DOC-INF-008",
        ]);
        return this.one(
          sql`insert into fiscal.withholdings(organization_id,number,concept,direction,invoice_id,version_id,base_amount,rate,amount,document_id,withheld_on,created_by)
select ${org},${b.number},${b.concept},case when organization_id=${org} then 'recibida' else 'emitida' end,id,${b.versionId},${b.base},${b.rate},round(${b.base}::numeric*${b.rate}::numeric,2),${doc},${b.date},${user} from erp.invoices where id=${b.invoiceId} and status in ('emitida','pagada','parcial') and kind<>'nota_credito' and ${b.base}::numeric<=total and ${b.date}::date between issued_on and ${today} returning id,'registrada' status`,
          "Verifica la base y la fecha de la factura.",
        );
      }
      case "book": {
        const book = await this.one(
          sql`insert into fiscal.tax_books(organization_id,kind,period,created_by) values(${org},${b.kind},daterange(${b.from},${b.until},'[]'),${user}) returning id,status`,
        );
        await this
          .rows(sql`insert into fiscal.tax_book_entries(organization_id,book_id,line_no,source_type,source_id,party_name,document_number,issued_on,taxable,tax)
select ${org},${book.id},row_number() over(order by i.issued_on,i.id),i.kind,i.id,case when i.organization_id=${org} then s.customer_name else s.seller_name end,i.number,i.issued_on,i.subtotal*signum,i.tax*signum from erp.invoices i join market.seller_orders s on s.id=i.seller_order_id cross join lateral(select case when i.kind='nota_credito' then -1 else 1 end signum) q
where (case when ${b.kind}='ventas' then i.organization_id else i.counterparty_org_id end)=${org} and i.issued_on between ${b.from} and ${b.until}`);
        return book;
      }
      case "seal":
        return this.one(
          sql`update fiscal.tax_books t set status='cerrado',closed_by=${user},difference_reason=${b.reason ?? null} where id=${id} and status='abierto' and (${b.reason ?? null}::text is not null or not exists(select from erp.invoices i where i.issued_on<@t.period and (case when t.kind='ventas' then i.organization_id else i.counterparty_org_id end)=${org} and not exists(select from fiscal.tax_book_entries l where l.source_id=i.id and l.book_id=t.id))) returning id,status`,
          "Existen diferencias con el ERP. Indica el motivo o revisa el libro.",
        );
      case "file": {
        const doc = await this.document(b.versionId, [
          "AGD-SEN-DOC-INF-013",
          "AGD-SEN-DOC-INF-014",
          "AGD-SID-DOC-INF-012",
        ]);
        return this
          .one(sql`insert into fiscal.tax_returns(organization_id,book_id,obligation_id,version_id,internal_total,filed_total,receipt_document_id,filed_on,created_by)
select ${org},t.id,o.id,${b.versionId},coalesce((select sum(tax) from fiscal.tax_book_entries where book_id=t.id),0),${b.total},${doc},${b.date},${user} from fiscal.tax_books t cross join fiscal.obligations o where t.id=${b.bookId} and t.status='cerrado' and o.id=${b.obligationId} and ${b.date}::date<=${today} returning id,'registrada' status`);
      }
      case "certificate": {
        await this.one(
          sql`select id from agd.custody_records where id=${b.custodyId} and organization_id=${org} for update`,
        );
        return this.one(
          sql`insert into agd.deposit_certificates(organization_id,counterparty_org_id,folio,custody_id,quantity,declared_value,holder_org_id,valid_until,prepared_by)
select ${org},k.counterparty_org_id,'CD-'||uuidv7(),k.id,${b.quantity},c.declared_value,k.counterparty_org_id,${b.until},${user} from agd.custody_records k join agd.deposit_contracts c on c.id=k.contract_id where k.id=${b.custodyId} and ${b.until}::date>=${today} and k.received_qty+k.adjusted_qty-k.released_qty>=${b.quantity}::numeric+coalesce((select sum(quantity) from agd.deposit_certificates where custody_id=k.id and status not in ('cancelado','anulado')),0) returning id,status`,
          "El saldo disponible para certificar es insuficiente.",
        );
      }
      case "issueCertificate":
      case "pledge":
      case "activate":
      case "release": {
        const certId =
          kind === "pledge"
            ? b.certificateId
            : kind === "issueCertificate"
              ? id
              : (
                  await this.one(
                    sql`select certificate_id id from agd.pledges where id=${id} and organization_id=${org}`,
                  )
                ).id;
        const k = await this.one<{ id: string; buyer: string }>(
          sql`select k.id,k.counterparty_org_id buyer from agd.custody_records k join agd.deposit_certificates c on c.custody_id=k.id where c.id=${certId} and c.organization_id=${org} for update of k,c`,
        );
        if (kind === "pledge") {
          const p = await this.one(
            sql`insert into agd.pledges(organization_id,counterparty_org_id,certificate_id,creditor_org_id,secured_amount,currency,quantity,due_on,created_by)
select ${org},${k.buyer},id,${b.creditorId},${b.amount},${b.currency},${b.quantity},${b.due},${user} from agd.deposit_certificates c where id=${certId} and status='emitido' and ${b.due}::date between ${today} and valid_until and ${b.creditorId}::uuid not in(organization_id,counterparty_org_id) and exists(select from core.organization_directory where id=${b.creditorId} and kind<>'plataforma') and exists(select from core.currencies where code=${b.currency}) and quantity>=${b.quantity}::numeric+coalesce((select sum(quantity) from agd.pledges where certificate_id=c.id and status<>'liberada'),0) returning id,status`,
            "Verifica certificado, vencimiento y cantidad libre.",
          );
          await this.rows(
            sql`insert into core.access_grants(organization_id,grantee_org_id,resource_type,resource_id,scope,reason,source_type,source_id,valid_until) values(${org},${b.creditorId},'certificate',${certId},'read','Garantía del acreedor','garantia',${p.id},timestamptz '9999-12-31')`,
          );
          return p;
        }
        const doc = await this.document(
          b.versionId,
          kind === "issueCertificate"
            ? ["AGD-AGD-DOC-JUR-001"]
            : ["AGD-AGD-DOC-INF-011"],
        );
        const result =
          kind === "issueCertificate"
            ? await this.one(
                sql`update agd.deposit_certificates c set status='emitido',approved_by=${user},legal_document_id=${doc},legal_version_id=${b.versionId} from agd.custody_records k where c.id=${id} and c.status='borrador' and c.prepared_by<>${user} and c.valid_until>=${today} and k.id=c.custody_id and k.received_qty+k.adjusted_qty-k.released_qty>=c.quantity and not exists(select from customs.customs_holds where custody_id=k.id and lifted_at is null) returning c.id,c.status`,
                "Comprueba el dictamen, el saldo y la separación de funciones.",
              )
            : kind === "activate"
              ? await this.one(
                  sql`update agd.pledges p set status='vigente' from agd.deposit_certificates c join agd.custody_records k on k.id=c.custody_id where p.id=${id} and p.created_by<>${user} and p.status='borrador' and c.id=p.certificate_id and c.status='emitido' and c.valid_until>=${today} and c.legal_version_id in(select id from docs.release_versions) and k.received_qty+k.adjusted_qty-k.released_qty>=p.quantity returning p.id,p.status`,
                )
              : await this.one(
                  sql`update agd.pledges set status='liberada',release_document_id=${doc},release_version_id=${b.versionId} where id=${id} and status='vigente' and not exists(select from agd.title_events where certificate_id=${certId} and document_id=${doc}) returning id,status`,
                );
        await this.rows(
          sql`insert into agd.title_events(organization_id,counterparty_org_id,certificate_id,kind,document_id,performed_by)values(${org},${k.buyer},${certId},${kind === "issueCertificate" ? "emision" : kind === "activate" ? "prenda" : "liberacion"},${doc},${user})`,
        );
        if (kind === "release") await this.emit(org, "agd.pledge.released", id);
        return result;
      }
      case "rating":
        return this.one(
          sql`insert into market.reviews(organization_id,seller_order_id,author_id,rating,body)
select ${org},id,${user},${b.rating},${b.comment} from market.seller_orders where id=${id} and counterparty_org_id=${org} and status='cumplido' returning id,status`,
          "Solo se reseñan subpedidos cumplidos.",
        );
      case "dispute": {
        const s = await this.one<{ owner: string; buyer: string }>(
          sql`select organization_id as owner,counterparty_org_id buyer from market.seller_orders where id=${id} and status<>'cancelado' and ${org} in(organization_id,counterparty_org_id)`,
        );
        return this.db.withOrganization(s.owner, "facturacion", async () => {
          await this.one(
            sql`select id from market.seller_orders where id=${id} for update`,
          );
          return this.one(
            sql`insert into market.disputes(organization_id,counterparty_org_id,seller_order_id,reason,amount,created_by) values(${s.owner},${s.buyer},${id},${b.reason},${b.amount},${user}) returning id,status`,
          );
        });
      }
      case "resolve":
      case "moderate": {
        const table =
          kind === "resolve" ? sql`market.disputes` : sql`market.reviews`;
        const record = await this.one<{ owner: string; parent: string }>(
          sql`select organization_id as owner,seller_order_id parent from ${table} where id=${id}`,
        );
        const result = await this.db.withOrganization(
          record.owner,
          "facturacion",
          () =>
            kind === "resolve"
              ? this.one(
                  sql`update market.disputes set resolved_by=${user},resolution=${b.reason},status='cerrada' where id=${id} and status='abierta' returning id,status`,
                )
              : this.one(
                  sql`update market.reviews set moderated_by=${user},is_public=${b.approve},status=${b.approve ? "publicada" : "rechazada"} where id=${id} and status='pendiente' and author_id<>${user} returning id,status`,
                ),
        );
        if (kind === "moderate" && b.approve) {
          const s = await this.db.withOrganization(
            record.owner,
            "facturacion",
            () =>
              this.one(
                sql`select organization_id id from market.seller_orders where id=${record.parent}`,
              ),
          );
          await this.db.withOrganization(s.id, "facturacion", async () => {
            await this.rows(
              sql`update market.seller_profiles set (rating_avg,rating_count)=(select round(avg(r.rating),2),count(*) from market.reviews r join market.seller_orders x on x.id=r.seller_order_id where x.organization_id=core.current_org() and r.is_public) where organization_id=core.current_org()`,
            );
          });
        }
        return result;
      }

      case "period":
        return this.one(
          sql`insert into erp.accounting_periods(organization_id,period,created_by) values(${org},daterange(${b.from},${b.until},'[]'),${user}) returning id,status`,
        );
      case "account":
        return this.one(
          sql`insert into erp.accounts(organization_id,code,name,kind,created_by) values(${org},${b.code},${b.name},${b.kind},${user}) returning id,'activa' status`,
        );
      case "center":
        return this.one(
          sql`insert into erp.cost_centers(organization_id,code,name,created_by) values(${org},${b.code},${b.name},${user}) returning id,'activo' status`,
        );
      case "rule":
        return this
          .one(sql`insert into erp.posting_rules(organization_id,event_kind,debit_account_id,credit_account_id,cost_center_id,created_by)
select ${org},${b.event},d.id,c.id,${b.center ?? null},${user} from erp.accounts d,erp.accounts c where d.id=${b.debit} and c.id=${b.credit} and d.active and c.active and d.accepts_entries and c.accepts_entries and (${b.center ?? null}::uuid is null or exists(select from erp.cost_centers where id=${b.center ?? null}))
on conflict(organization_id,event_kind) do update set debit_account_id=excluded.debit_account_id,credit_account_id=excluded.credit_account_id,cost_center_id=excluded.cost_center_id returning id,'configurada' status`);
      case "bank":
        return this.one(
          sql`insert into erp.bank_accounts(organization_id,name,bank_name,masked_number,currency,account_id) select ${org},${b.name},${b.name},${"••••" + b.ending},${b.currency},id from erp.accounts where id=${b.account} and kind='activo' and exists(select from core.currencies where code=${b.currency}) returning id,'activa' status`,
        );
      case "rate":
        return this.one(
          sql`insert into market.commission_rules(organization_id,name,rate,version_no,valid_from,valid_until,approved_by) select ${org},'Comisión comercial',${b.rate},count(*)+1,${b.from},${b.until},${user} from market.commission_rules returning id,'aprobada' status`,
        );
      case "execute": {
        const doc = await this.document(b.versionId, [
          "AGD-LEV-MKT-010",
          "AGD-ERP-DOC-INF-005",
        ]);
        const seller = await this.one<{ buyer: string }>(
          sql`update market.seller_orders set status='en_ejecucion',row_version=row_version+1 where organization_id=${org} and id=${id} and status in ('confirmado','en_ejecucion') returning counterparty_org_id buyer`,
        );
        const x = await this.one(
          sql`insert into market.executions(organization_id,counterparty_org_id,order_item_id,executed_qty,executed_on,amount,document_id,version_id,registered_by)
select ${org},${seller.buyer},id,${b.quantity},${b.date},round(unit_price*${b.quantity}::numeric*case when charge_basis='unidad_dia' then days else 1 end,2),${doc},${b.versionId},${user} from market.order_items where seller_order_id=${id} and id=${b.itemId} and executor in ('externo','tos') and quantity>=${b.quantity}::numeric and ${b.date}::date<=${today} returning id,status`,
          "Comprueba la línea contratada, cantidad y fecha.",
        );
        await this.share(doc, seller.buyer, x.id);
        return x;
      }
      case "accept": {
        const x = await this.one<{ owner: string; parent: string }>(
          sql`select e.organization_id as owner,i.seller_order_id parent from market.executions e join market.order_items i on e.order_item_id=i.id where e.id=${id} and e.counterparty_org_id=${org}`,
        );
        return this.db.withOrganization(x.owner, "facturacion", async () => {
          await this.one(
            sql`select id from market.seller_orders where id=${x.parent} for update`,
          );
          const r = await this.one(
            sql`update market.executions set status=${b.approve ? "aceptada" : "observada"},remarks=${b.reason ?? null},accepted_by=${user},accepted_at=now() where id=${id} and status='registrada' and registered_by<>${user} and (not ${b.approve} or version_id in(select id from docs.release_versions)) returning id,status`,
            "Se requiere otra persona y evidencia vigente.",
          );
          const done = await this.rows(
            sql`update market.seller_orders set status='cumplido',fulfilled_at=now(),row_version=row_version+1 where id=${x.parent} and not exists(select from market.order_items i where i.seller_order_id=${x.parent} and not exists(select from market.executions e where e.order_item_id=i.id and e.status='aceptada')) returning id`,
          );
          if (done.length)
            await this.emit(x.owner, "market.seller_order.fulfilled", x.parent);
          return r;
        });
      }
      case "charges":
      case "executions": {
        const ids = sql`array[${sql.join(
          b.ids.map((k) => sql`${k}::uuid`),
          sql`,`,
        )}]`;
        const source = sql`select * from erp.billable where id=any(${ids}) and organization_id=${org} and kind=${kind === "charges" ? "charge" : "execution"}`;
        const invoice = await this.one(
          sql`insert into erp.invoices(organization_id,counterparty_org_id,currency,seller_order_id,subtotal,created_by)
select ${org},counterparty_org_id,currency,seller_order_id,sum(amount),${user} from (${source}) x group by counterparty_org_id,currency,seller_order_id having count(*)=${b.ids.length} and sum(amount)>0 returning id,status`,
          "Selecciona orígenes disponibles del mismo subpedido y moneda.",
        );
        const items = await this
          .rows(sql`insert into erp.invoice_lines(organization_id,counterparty_org_id,invoice_id,line_no,description,quantity,days,unit_price,amount,charge_id,execution_id)
select ${org},counterparty_org_id,${invoice.id},row_number() over(order by id),description,quantity,days,unit_price,amount,case when kind='charge' then id end,case when kind='execution' then id end from (${source}) x returning id`);
        if (items.length !== b.ids.length)
          fail("Los cargos cambiaron durante la operación.");
        return invoice;
      }
      case "issue":
        return this.issue(org, user, id, b.due, b.versionId);
      case "credit":
      case "debit": {
        const original = await this.one<{
          buyer: string;
          currency: string;
          seller_order_id: string;
        }>(
          sql`select counterparty_org_id buyer,currency,seller_order_id from erp.invoices where id=${id} and organization_id=${org} and kind='factura' and status in ('emitida','parcial','pagada') for update`,
        );
        if (kind === "credit") {
          const updated = await this.one(
            sql`update erp.invoices set credited=credited+${b.amount}::numeric,status=case when credited+${b.amount}::numeric=total then 'anulada' when paid+credited+${b.amount}::numeric=total then 'pagada' else 'parcial' end where id=${id} and total-paid-credited>=${b.amount}::numeric returning id,status`,
            "La nota supera el saldo disponible.",
          );
          if (updated.status === "anulada")
            await this.rows(
              sql`with voided as(update erp.invoice_lines set voided_at=now() where invoice_id=${id} returning charge_id) update agd.custody_charges set status='aprobado',row_version=row_version+1 where id in(select charge_id from voided)`,
            );
        }
        const note = await this
          .one(sql`insert into erp.invoices(organization_id,counterparty_org_id,seller_order_id,currency,kind,subtotal,reason,related_invoice_id,created_by)
values(${org},${original.buyer},${original.seller_order_id},${original.currency},${kind === "credit" ? "nota_credito" : "nota_debito"},${b.amount},${b.reason},${id},${user}) returning id`);
        await this.rows(
          sql`insert into erp.invoice_lines(organization_id,counterparty_org_id,invoice_id,line_no,description,quantity,unit_price,amount) values(${org},${original.buyer},${note.id},1,${b.reason},1,${b.amount},${b.amount})`,
        );
        return this.issue(org, user, note.id);
      }

      case "payment":
      case "review":
      case "statement":
      case "reconcile":
        return this.payment(
          {
            db: this.db,
            queries: this,
            share: this.share.bind(this),
            document: this.document.bind(this),
            entry: this.entry.bind(this),
            emit: this.emit.bind(this),
          },
          org,
          user,
          cmd,
        );
      case "post":
        return this.post(user, id, true);
      case "reverse": {
        const old = await this.one<WithMoney>(
          sql`update erp.journal_entries e set status='revertido' from erp.accounting_periods p where e.period_id=p.id and e.id=${id} and e.status='contabilizado' and p.status='abierto' and e.reverses_id is null returning e.id,e.functional_currency currency,e.amount`,
          "Solo puedes revertir un asiento vigente en un período abierto.",
        );
        return this.entry(user, "reversion", old, id, b.reason);
      }
      case "close": {
        await this.one(
          sql`select id from erp.accounting_periods where id=${id} and status='abierto' for update`,
        );
        const pending = await this.one<{
          drafts: number;
          payments: number;
          bank: number;
        }>(sql`select (select count(*)::int from erp.journal_entries where period_id=p.id and status='borrador') drafts,
(select count(*)::int from erp.payments x where x.organization_id=${org} and x.paid_on < upper(p.period) and (x.status='en_verificacion' or (x.status='aprobado' and x.bank_account_id is null))) payments,
(select count(*)::int from erp.bank_statement_lines l where l.booked_on<@p.period and not exists(select from erp.reconciliation_lines r where r.statement_line_id=l.id)) bank from erp.accounting_periods p where p.id=${id}`);
        if (pending.drafts || pending.payments || pending.bank)
          fail(
            "Pendientes de cierre · Asientos " +
              pending.drafts +
              " · Pagos " +
              pending.payments +
              " · Extracto " +
              pending.bank,
            "PERIOD_PENDING",
          );
        await this.emit(org, "erp.period.closed", id);
        return this.one(
          sql`update erp.accounting_periods set status='cerrado',closed_by=${user},closed_at=now() where id=${id} returning id,status`,
        );
      }
      case "settle": {
        await this.rows(
          sql`select id from market.seller_orders where organization_id=${org} and id in(select seller_order_id from market.commissions where status='calculada') order by id for update`,
        );
        const list = await this.rows(
          sql`select c.id from market.commissions c join erp.invoices i on i.id=c.source_id where c.status='calculada' and not exists(select from market.disputes d where d.seller_order_id=c.seller_order_id and d.status in ('abierta','en_revision')) and c.currency=${b.currency} and i.issued_on between ${b.from} and ${b.until} order by c.id for update of c`,
        );
        if (!list.length) fail("No hay comisiones disponibles.");
        const ids = sql`array[${sql.join(
          list.map((x) => sql`${x.id}::uuid`),
          sql`,`,
        )}]`;
        const batch = await this
          .one(sql`insert into market.settlements(organization_id,code,period,currency,gross,commission,net,prepared_by)
select ${org},'LIQ-'||uuidv7(),daterange(${b.from},${b.until},'[]'),${b.currency},sum(base_amount),sum(amount),sum(base_amount-amount),${user} from market.commissions where id=any(${ids}) returning id,status`);
        await this.rows(
          sql`update market.commissions set status='liquidada',settlement_id=${batch.id} where id=any(${ids})`,
        );
        return batch;
      }
      case "confirm": {
        await this.rows(
          sql`select id from market.seller_orders where organization_id=${org} and id in(select seller_order_id from market.commissions where settlement_id=${id}) order by id for update`,
        );
        if (
          (
            await this.rows(
              sql`select d.id from market.disputes d join market.commissions c on d.seller_order_id=c.seller_order_id where c.settlement_id=${id} and d.status in ('abierta','en_revision')`,
            )
          ).length
        )
          fail("Hay una disputa abierta.");
        const x = await this.one<WithMoney>(
          sql`update market.settlements set reviewed_by=${user},status='revisada' where id=${id} and status='borrador' and prepared_by<>${user} returning id,status,currency,commission amount`,
          "La revisión corresponde a otra persona.",
        );
        if (x.amount.startsWith("-"))
          await this.entry(user, "ajuste_comision", {
            ...x,
            amount: x.amount.slice(1),
          });
        else if (Number(x.amount) > 0) await this.entry(user, "comision", x);
        await this.emit(org, "market.settlement.reviewed", id);
        return x;
      }
    }
  }
}
