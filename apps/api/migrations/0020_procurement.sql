create table erp.approval_limits (
  id uuid primary key default uuidv7(), role_id uuid not null references core.roles(id), operation text not null,
  currency text not null references core.currencies(code), max_amount numeric(18,2) not null);
create table erp.purchase_requests (
  id uuid primary key default uuidv7(), code text not null, justification text not null, currency text not null references core.currencies(code), lines jsonb not null, cost_center_id uuid not null references erp.cost_centers(id),
  status text not null default 'borrador' check (status in ('borrador','solicitada','aprobada','rechazada','atendida')), requested_by uuid not null,
  approved_by uuid, rejection_reason text, check (approved_by is null or approved_by <> requested_by));
create table erp.purchase_orders (
  id uuid primary key default uuidv7(), code text not null, request_id uuid not null references erp.purchase_requests(id), supplier_party_id uuid not null references core.parties(id),
  currency text not null references core.currencies(code), total numeric(18,2) not null, status text not null default 'borrador'
    check (status in ('borrador','aprobada','recibida','cerrada','cancelada')), prepared_by uuid not null, approved_by uuid,
  check (approved_by is null or approved_by <> prepared_by));
create table erp.purchase_order_lines (
  id uuid primary key default uuidv7(), purchase_order_id uuid not null references erp.purchase_orders(id), line_no int not null, description text not null,
  quantity numeric(18,4) not null, received_qty numeric(18,4) not null default 0, unit_price numeric(20,6) not null, amount numeric(18,2) not null,
  unique (purchase_order_id, line_no), check (received_qty <= quantity));
create table erp.acceptances (
  id uuid primary key default uuidv7(), purchase_order_line_id uuid not null references erp.purchase_order_lines(id), quantity numeric(18,4) not null,
  accepted_by uuid not null, accepted_on date not null,version_id uuid not null references docs.document_versions(id), document_id uuid references docs.documents(id));
create table erp.vendor_bills (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), supplier_party_id uuid not null references core.parties(id),
  purchase_order_id uuid references erp.purchase_orders(id), settlement_id uuid references market.settlements(id), number text not null,
  currency text not null references core.currencies(code), subtotal numeric(18,2) not null, tax numeric(18,2) not null default 0, due_on date not null,version_id uuid not null references docs.document_versions(id),approved_by uuid,paid numeric(18,2) not null default 0,
  status text not null default 'registrada' check (status in ('registrada','aprobada','pagada','anulada')), document_id uuid not null references docs.documents(id),
  unique (organization_id, supplier_party_id, number));
create table erp.payment_orders (
  id uuid primary key default uuidv7(), code text not null, vendor_bill_id uuid not null references erp.vendor_bills(id), amount numeric(18,2) not null check (amount > 0),
  status text not null default 'preparada' check (status in ('preparada','autorizada','ejecutada','anulada')), prepared_by uuid not null,
  authorized_by uuid, payment_id uuid references erp.payments(id), check (authorized_by is null or authorized_by <> prepared_by),
  check (status <> 'ejecutada' or payment_id is not null));
create table erp.budgets (
  id uuid primary key default uuidv7(), cost_center_id uuid not null references erp.cost_centers(id), account_id uuid not null references erp.accounts(id),
  currency text not null references core.currencies(code),period daterange not null, amount numeric(18,2) not null, approved_by uuid);

select core.register_table('erp.approval_limits','propia');
drop policy borrar on erp.approval_limits;
select core.register_table('erp.purchase_requests','propia');
drop policy borrar on erp.purchase_requests;
select core.register_table('erp.purchase_orders','propia');
drop policy borrar on erp.purchase_orders;
select core.register_table('erp.purchase_order_lines','propia');
drop policy borrar on erp.purchase_order_lines;
select core.register_table('erp.acceptances','propia');
drop policy borrar on erp.acceptances;
select core.register_table('erp.vendor_bills','propia');
drop policy borrar on erp.vendor_bills;
select core.register_table('erp.payment_orders','propia');
drop policy borrar on erp.payment_orders;
select core.register_table('erp.budgets','propia');
drop policy borrar on erp.budgets;

alter table erp.approval_limits add unique(organization_id,role_id,operation,currency),add check(max_amount>0 and operation in ('compra','pago'));
alter table erp.purchase_orders add unique(request_id),add check(total>0);
alter table erp.purchase_order_lines add check(quantity>0 and received_qty>=0 and unit_price>0 and amount=round(quantity*unit_price,2) and amount>0);
alter table erp.acceptances add check(quantity>0);
alter table erp.vendor_bills add unique(purchase_order_id),add unique(organization_id,version_id),add check(subtotal>0 and tax>=0 and paid between 0 and subtotal+tax),add check(approved_by is null or approved_by<>created_by);
alter table erp.payment_orders add unique(payment_id);
alter table erp.budgets add check(amount>0 and not isempty(period)),add exclude using gist(organization_id with =,cost_center_id with =,account_id with =,currency with =,period with &&);
alter table erp.payments alter column invoice_id drop not null,alter column counterparty_org_id drop not null,
 add column vendor_bill_id uuid references erp.vendor_bills(id),
 add check((direction='cobro' and invoice_id is not null and counterparty_org_id is not null and vendor_bill_id is null) or (direction='pago' and vendor_bill_id is not null and invoice_id is null and counterparty_org_id is null));
create unique index acceptance_evidence on erp.acceptances(purchase_order_line_id,version_id);
create unique index purchase_code on erp.purchase_orders(organization_id,code);
create unique index request_code on erp.purchase_requests(organization_id,code);
create unique index disbursement_code on erp.payment_orders(organization_id,code);
select core.make_append_only('erp.acceptances');
create index purchase_order_lines_parent on erp.purchase_order_lines(purchase_order_id);
create index payment_order_bill on erp.payment_orders(vendor_bill_id);
create view erp.budget_execution with(security_invoker=true) as
select b.id,b.cost_center_id,b.account_id,b.currency,b.period,b.amount,b.approved_by,coalesce(sum(l.debit-l.credit),0)::numeric(18,2) actual
from erp.budgets b left join erp.journal_entries e on e.organization_id=b.organization_id and e.entry_date<@b.period and e.functional_currency=b.currency and e.status<>'borrador'
left join erp.journal_lines l on l.entry_id=e.id and l.account_id=b.account_id and l.cost_center_id=b.cost_center_id group by b.id;
grant select on erp.budget_execution to agd_app;
