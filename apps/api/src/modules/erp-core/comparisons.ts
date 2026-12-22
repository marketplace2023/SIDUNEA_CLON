import { sql } from "drizzle-orm";
import type { Comparison } from "../../platform/db/comparison.js";
export const financeComparisons: Comparison[] = [
  {
    kind: "agd_erp",
    organization: "agd",
    entity: "custody_charge",
    query: sql`
select a.id entity_id,s.recinto_id,concat(c.code,' · ',a.concept) reference,
concat(a.status,' · ',a.amount,' ',a.currency) expected,case when i.id is null then 'Sin factura emitida' else concat(i.number,' · ',l.amount,' ',i.currency,case when i.seller_order_id<>c.seller_order_id then ' · Subpedido distinto' end) end found
from agd.custody_charges a join agd.deposit_contracts c on c.id=a.contract_id join agd.agd_sites s on s.id=c.site_id
left join erp.invoice_lines l on l.charge_id=a.id and l.voided_at is null
left join erp.invoices i on i.id=l.invoice_id and i.status in ('emitida','parcial','pagada') and i.organization_id=core.current_org()
where a.organization_id=core.current_org() and ((a.status='facturado')<>(i.id is not null) or (i.id is not null and (a.amount<>l.amount or a.currency<>i.currency or c.seller_order_id<>i.seller_order_id)))`,
  },
  {
    kind: "market_erp",
    entity: "execution",
    query: sql`
select e.id entity_id,p.recinto_id,s.code reference,concat(e.status,' · ',e.executed_qty,' unidades · ',e.amount,' ',s.currency) expected,
concat(i.number,' · ',l.quantity,' unidades · ',l.amount,' ',i.currency,case when i.seller_order_id<>s.id then ' · Subpedido distinto' end) found
from market.executions e join market.order_items o on o.id=e.order_item_id join market.seller_orders s on s.id=o.seller_order_id
left join market.listings p on p.id=o.listing_id
join erp.invoice_lines l on l.execution_id=e.id and l.voided_at is null join erp.invoices i on i.id=l.invoice_id
where e.organization_id=core.current_org() and i.organization_id=core.current_org() and i.status in ('emitida','parcial','pagada')
and (e.status<>'aceptada' or e.amount<>l.amount or e.executed_qty<>l.quantity or i.currency<>s.currency or i.seller_order_id<>s.id)`,
  },
  {
    kind: "fiscal_erp",
    entity: "invoice",
    query: sql`
select i.id entity_id,null::uuid recinto_id,concat(b.kind,' · ',i.number) reference,
concat(i.subtotal*k.signum,' + ',i.tax*k.signum,' ',i.currency) expected,
case when l.id is null then 'Ausente del libro' else concat(l.taxable+l.exempt,' + ',l.tax,' ',i.currency) end found
from fiscal.tax_books b join erp.invoices i on i.issued_on<@b.period and (case when b.kind='ventas' then i.organization_id else i.counterparty_org_id end)=b.organization_id
cross join lateral(select case when i.kind='nota_credito' then -1 else 1 end signum) k
left join fiscal.tax_book_entries l on l.book_id=b.id and l.source_id=i.id and l.source_type=i.kind
where b.organization_id=core.current_org() and i.status not in ('borrador','anulada') and (l.id is null or l.taxable+l.exempt<>i.subtotal*k.signum or l.tax<>i.tax*k.signum)`,
  },
];
