import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../../../platform/db/database.js";
import type { SessionContext } from "../../../platform/http/request-context.js";
export async function readFinance(db: Database, ctx: SessionContext) {
  const rows = async (q: SQL, enabled = true) =>
    enabled && !ctx.recintoId ? (await db.tx().execute(q)).rows : [];
  const can = (k: string) => ctx.permissions.has(k);
  const ledger = can("erp.ledger.read"),
    finance = can("erp.invoice.create"),
    seller = can("market.execution.register");
  return {
    lots: await rows(
      sql`select b.id,b.kind,b.seller_order_id parent,s.code||' · '||b.description title,b.amount::text,b.currency from erp.billable b join market.seller_orders s on s.id=b.seller_order_id where b.organization_id=core.current_org() order by s.code,b.id`,
      finance,
    ),
    documents: await rows(
      sql`select v.id,d.title||' · '||d.code title,d.type_code kind from docs.release_versions v join docs.documents d on d.id=v.document_id where d.organization_id=core.current_org() order by d.code`,
      ledger || seller || can("payments.evidence.create"),
    ),
    invoices:
      await rows(sql`select i.id,i.organization_id=core.current_org() mine,i.kind,i.status,i.currency,i.total::text amount,case when i.kind='nota_credito' then '0.00' else (i.total-i.paid-i.credited)::text end balance,coalesce(i.number,'Borrador')||' · '||s.code title,
concat_ws(' · ',case when i.organization_id=core.current_org() then s.customer_name else s.seller_name end,(select string_agg(description||' '||amount,', ' order by line_no) from erp.invoice_lines where invoice_id=i.id),'Abonos '||i.paid,'Créditos '||i.credited,'Vence '||i.due_on,case when i.due_on<(now() at time zone 'America/Caracas')::date and i.total>i.paid+i.credited and i.kind<>'nota_credito' then ((now() at time zone 'America/Caracas')::date-i.due_on)||' días vencida' end) detail,i.fiscal_document_id doc
from erp.invoices i join market.seller_orders s on s.id=i.seller_order_id where (${ledger} and i.organization_id=core.current_org()) or (i.counterparty_org_id=core.current_org() and i.status<>'borrador') order by i.id desc`),
    payments: await rows(
      sql`select p.id,p.organization_id=core.current_org() mine,p.reference||' · '||p.payer_bank title,p.status,p.currency,p.amount::text,p.document_id doc,concat_ws(' · ',i.number,p.paid_on,p.rejection_reason,case when p.bank_account_id is not null then 'Conciliado' end) detail,p.bank_account_id parent from erp.payments p join erp.invoices i on p.invoice_id=i.id where p.counterparty_org_id=core.current_org() or ${ledger} order by p.id desc`,
      ledger || can("payments.evidence.create"),
    ),
    accounts: await rows(
      sql`select id,code||' · '||name title,kind from erp.accounts order by code`,
      ledger,
    ),
    centers: await rows(
      sql`select id,code||' · '||name title from erp.cost_centers`,
      ledger,
    ),
    rules: await rows(
      sql`select r.id,r.event_kind title,d.code||' → '||c.code detail from erp.posting_rules r join erp.accounts d on d.id=r.debit_account_id join erp.accounts c on c.id=r.credit_account_id`,
      ledger,
    ),
    periods: await rows(
      sql`select id,lower(period)||' al '||(upper(period)-1) title,status from erp.accounting_periods order by period desc`,
      ledger,
    ),
    entries: await rows(
      sql`select e.id,e.source_type kind,e.status,e.description||' · '||e.entry_date title,e.amount::text,e.functional_currency currency,concat_ws(' · ',e.code,'Origen '||e.source_id,string_agg(a.code||' Debe '||l.debit||' Haber '||l.credit,', ' order by l.line_no)) detail from erp.journal_entries e left join erp.journal_lines l on e.id=l.entry_id left join erp.accounts a on a.id=l.account_id group by e.id order by e.id desc`,
      ledger,
    ),
    trial: await rows(
      sql`select a.id,a.code||' · '||a.name title,e.functional_currency currency,sum(l.debit-l.credit)::text amount,'Debe '||sum(l.debit)||' · Haber '||sum(l.credit) detail from erp.accounts a join erp.journal_lines l on l.account_id=a.id join erp.journal_entries e on e.id=l.entry_id where e.status<>'borrador' group by a.id,e.functional_currency order by a.code`,
      ledger,
    ),
    banks: await rows(
      sql`select id,name||' '||masked_number title,currency from erp.bank_accounts`,
      ledger,
    ),
    statements: await rows(
      sql`select l.id,l.reference title,a.currency,l.amount::text,concat_ws(' · ',l.booked_on,a.name,l.description,r.difference_reason) detail,case when r.id is not null then 'conciliado' else 'pendiente' end status from erp.bank_statement_lines l join erp.bank_accounts a on a.id=l.bank_account_id left join erp.reconciliation_lines r on l.id=r.statement_line_id order by l.id desc`,
      ledger,
    ),
    commissions: await rows(
      sql`select c.id,i.number title,c.status,c.currency,c.amount::text,'Base '||c.base_amount||' · Neto '||(c.base_amount-c.amount) detail from market.commissions c join erp.invoices i on i.id=c.source_id order by c.id desc`,
      ledger || seller,
    ),
    settlements: await rows(
      sql`select id,code title,status,currency,net::text amount,'Bruto '||gross||' · Comisión '||commission||' · Neto '||net detail from market.settlements order by id desc`,
      ledger || seller,
    ),
    orders: await rows(
      sql`select i.id,s.id parent,s.code||' · '||i.description title,i.quantity::text amount from market.order_items i join market.seller_orders s on s.id=i.seller_order_id where s.organization_id=core.current_org() and s.status in ('confirmado','en_ejecucion') and i.executor in ('externo','tos') and not exists(select from market.executions e where e.order_item_id=i.id and e.status<>'observada')`,
      seller,
    ),
    executions: await rows(
      sql`select e.id,e.organization_id=core.current_org() mine,e.document_id doc,s.code||' · '||i.description title,e.amount::text,s.currency,e.status,e.remarks detail from market.executions e join market.order_items i on i.id=e.order_item_id join market.seller_orders s on s.id=i.seller_order_id order by e.id desc`,
    ),
    rates: await rows(
      sql`select id,(rate*100)||' %' title,valid_from||' al '||valid_until detail from market.commission_rules`,
      ledger,
    ),
  };
}
