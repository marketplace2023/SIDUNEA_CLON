create table market.executions (
  id uuid primary key default uuidv7(), order_item_id uuid not null references market.order_items(id),
  version_id uuid not null references docs.document_versions(id), executed_qty numeric(18,4) not null check (executed_qty > 0), executed_on date not null, amount numeric(18,2) not null check (amount >= 0),
  document_id uuid not null references docs.documents(id), registered_by uuid not null, accepted_by uuid, accepted_at timestamptz,
  status text not null default 'registrada' check (status in ('registrada','aceptada','observada')), remarks text,
  check (status <> 'aceptada' or accepted_by is not null), check (accepted_by is null or accepted_by <> registered_by),
  check (status <> 'observada' or remarks is not null));

create table market.commission_rules (
  id uuid primary key default uuidv7(), name text not null, rate numeric(7,6) not null check (rate between 0 and 1),
  version_no int not null, valid_from date not null, valid_until date, approved_by uuid);
create table market.settlements (
  id uuid primary key default uuidv7(), code text not null, period daterange not null,
  currency text not null references core.currencies(code), gross numeric(18,2) not null, commission numeric(18,2) not null,
  net numeric(18,2) not null check (net = gross - commission), status text not null default 'borrador'
    check (status in ('borrador','revisada','documentada')), prepared_by uuid not null, reviewed_by uuid,
  document_id uuid references docs.documents(id), check (reviewed_by is distinct from prepared_by));
create table market.commissions (
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  rule_id uuid not null references market.commission_rules(id), source_kind text not null check (source_kind in ('factura','nota_credito','nota_debito')),
  source_id uuid not null, settlement_id uuid references market.settlements(id), currency text not null references core.currencies(code),
  base_amount numeric(18,2) not null, rate numeric(7,6) not null, amount numeric(18,2) not null,
  status text not null default 'calculada' check (status in ('calculada','liquidada')), unique (source_id),
  check ((source_kind = 'nota_credito') = (base_amount < 0)), check ((status = 'liquidada') = (settlement_id is not null)));
create table erp.accounting_periods (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), period daterange not null,
  status text not null default 'abierto' check (status in ('abierto','en_cierre','cerrado')), closed_by uuid, closed_at timestamptz,
  exclude using gist (organization_id with =, period with &&));
create table erp.accounts (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, name text not null,
  kind text not null check (kind in ('activo','pasivo','patrimonio','ingreso','gasto','orden')), parent_id uuid references erp.accounts(id),
  accepts_entries boolean not null default true, active boolean not null default true, unique (organization_id, code));
create table erp.cost_centers (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, name text not null,
  recinto_id uuid references core.recintos(id), unique (organization_id, code));
create table erp.posting_rules (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), event_kind text not null, cost_center_id uuid references erp.cost_centers(id),
  debit_account_id uuid not null references erp.accounts(id), credit_account_id uuid not null references erp.accounts(id),
  unique (organization_id, event_kind));
create table erp.journal_entries (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, entry_date date not null,
  period_id uuid not null references erp.accounting_periods(id), description text not null, functional_currency text not null references core.currencies(code),
  amount numeric(18,2) not null check(amount>0),source_type text not null, source_id uuid not null, status text not null default 'borrador' check (status in ('borrador','contabilizado','revertido')),
  reverses_id uuid unique references erp.journal_entries(id), posted_by uuid, posted_at timestamptz, unique (organization_id, code));
create unique index one_entry_per_source on erp.journal_entries (organization_id, source_type, source_id) where reverses_id is null;
create table erp.journal_lines (
  id uuid primary key default uuidv7(), entry_id uuid not null references erp.journal_entries(id), line_no int not null,
  account_id uuid not null references erp.accounts(id), cost_center_id uuid references erp.cost_centers(id), party_org_id uuid references core.organizations(id),
  debit numeric(18,2) not null default 0 check (debit >= 0), credit numeric(18,2) not null default 0 check (credit >= 0),
  original_currency text references core.currencies(code), original_amount numeric(18,2), exchange_rate_id uuid references core.exchange_rates(id),
  unique (entry_id, line_no), check ((debit = 0) <> (credit = 0)));

create table erp.invoices (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), number text,
  kind text not null default 'factura' check (kind in ('factura','nota_credito','nota_debito')), related_invoice_id uuid references erp.invoices(id),
  seller_order_id uuid references market.seller_orders(id), currency text not null references core.currencies(code), issued_on date, due_on date,
  subtotal numeric(18,2) not null default 0, tax numeric(18,2) not null default 0, total numeric(18,2) generated always as (subtotal + tax) stored,
  paid numeric(18,2) not null default 0, credited numeric(18,2) not null default 0, status text not null default 'borrador'
    check (status in ('borrador','emitida','parcial','pagada','anulada')),
  reason text,fiscal_document_id uuid references docs.documents(id), unique (organization_id, kind, number),
  check (paid >= 0 and credited >= 0 and paid + credited <= subtotal + tax), check (kind = 'factura' or related_invoice_id is not null),
  check (status = 'borrador' or (number is not null and issued_on is not null)));
create table erp.invoice_lines (
  id uuid primary key default uuidv7(), invoice_id uuid not null references erp.invoices(id), line_no int not null, description text not null,
  execution_id uuid references market.executions(id), check(num_nonnulls(charge_id,execution_id)<=1), charge_id uuid references agd.custody_charges(id), order_item_id uuid references market.order_items(id),
  quantity numeric(18,4) not null, days int, unit_price numeric(20,6) not null, amount numeric(18,2) not null, voided_at timestamptz, unique (invoice_id, line_no));
create unique index one_invoice_per_charge on erp.invoice_lines (charge_id) where charge_id is not null and voided_at is null;
create unique index one_invoice_per_execution on erp.invoice_lines (execution_id) where execution_id is not null and voided_at is null;

create table erp.bank_accounts (
  id uuid primary key default uuidv7(), name text not null, bank_name text not null, masked_number text not null,
  currency text not null references core.currencies(code), account_id uuid references erp.accounts(id), active boolean not null default true);
create table erp.payment_intents (
  id uuid primary key default uuidv7(), invoice_id uuid not null references erp.invoices(id), amount numeric(18,2) not null check (amount > 0),
  expected_on date not null, status text not null default 'abierta' check (status in ('abierta','cumplida','vencida','cancelada')));
create table erp.payments (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null,
  direction text not null default 'cobro' check (direction in ('cobro','pago')), bank_account_id uuid references erp.bank_accounts(id),
  version_id uuid not null references docs.document_versions(id),invoice_id uuid not null references erp.invoices(id),request_id uuid not null,payer_bank text not null, reference text not null, currency text not null references core.currencies(code), amount numeric(18,2) not null check (amount > 0),
  allocated numeric(18,2) not null default 0, paid_on date not null, document_id uuid not null references docs.documents(id),
  status text not null default 'en_verificacion' check (status in ('pendiente','en_verificacion','aprobado','rechazado')),
  registered_by uuid not null, reviewed_by uuid, rejection_reason text,
  check (allocated between 0 and amount), check (reviewed_by is null or reviewed_by <> registered_by),
  check (status <> 'rechazado' or rejection_reason is not null));
create unique index payment_reference_uq on erp.payments (organization_id, direction, lower(payer_bank), lower(reference)) where status <> 'rechazado';
create table erp.payment_allocations (
  id uuid primary key default uuidv7(), payment_id uuid not null references erp.payments(id), invoice_id uuid not null references erp.invoices(id),
  amount numeric(18,2) not null check (amount > 0), allocated_by uuid not null, unique (payment_id, invoice_id));
create table erp.bank_statement_lines (
  id uuid primary key default uuidv7(), bank_account_id uuid not null references erp.bank_accounts(id), document_id uuid not null references docs.documents(id),
  line_no int not null, booked_on date not null, reference text not null, description text, amount numeric(18,2) not null, unique (document_id, line_no));
create table erp.reconciliation_lines (
  id uuid primary key default uuidv7(), statement_line_id uuid not null references erp.bank_statement_lines(id), payment_id uuid references erp.payments(id),
  amount numeric(18,2) not null, difference numeric(18,2) not null default 0, difference_reason text, reconciled_by uuid not null,
  check (difference = 0 or difference_reason is not null));

select core.register_table('market.executions','bilateral');
drop policy borrar on market.executions;
alter table market.executions alter column counterparty_org_id set not null;
select core.register_table('market.commission_rules','propia');
drop policy borrar on market.commission_rules;
select core.register_table('market.settlements','propia');
drop policy borrar on market.settlements;
select core.register_table('market.commissions','propia');
drop policy borrar on market.commissions;
select core.register_table('erp.accounting_periods','propia');
drop policy borrar on erp.accounting_periods;
select core.register_table('erp.accounts','propia');
drop policy borrar on erp.accounts;
select core.register_table('erp.cost_centers','propia');
drop policy borrar on erp.cost_centers;
select core.register_table('erp.posting_rules','propia');
drop policy borrar on erp.posting_rules;
select core.register_table('erp.journal_entries','propia');
drop policy borrar on erp.journal_entries;
select core.register_table('erp.journal_lines','propia');
drop policy borrar on erp.journal_lines;
select core.register_table('erp.invoices','bilateral');
drop policy borrar on erp.invoices;
alter table erp.invoices alter column counterparty_org_id set not null;
select core.register_table('erp.invoice_lines','bilateral');
drop policy borrar on erp.invoice_lines;
alter table erp.invoice_lines alter column counterparty_org_id set not null;
select core.register_table('erp.bank_accounts','propia');
drop policy borrar on erp.bank_accounts;
select core.register_table('erp.payment_intents','bilateral');
drop policy borrar on erp.payment_intents;
alter table erp.payment_intents alter column counterparty_org_id set not null;
select core.register_table('erp.payments','bilateral');
drop policy borrar on erp.payments;
alter table erp.payments alter column counterparty_org_id set not null;
select core.register_table('erp.payment_allocations','bilateral');
drop policy borrar on erp.payment_allocations;
alter table erp.payment_allocations alter column counterparty_org_id set not null;
select core.register_table('erp.bank_statement_lines','propia');
drop policy borrar on erp.bank_statement_lines;
select core.register_table('erp.reconciliation_lines','propia');
drop policy borrar on erp.reconciliation_lines;

alter table erp.posting_rules add check(debit_account_id<>credit_account_id);
create unique index payment_once on erp.payments(organization_id,request_id);
create unique index receipt_once on erp.payments(organization_id,version_id) where status<>'rechazado';
create unique index one_execution on market.executions(order_item_id) where status<>'observada';
create unique index statement_once on erp.bank_statement_lines(bank_account_id,booked_on,lower(reference),amount);
alter table erp.reconciliation_lines add unique(statement_line_id), add unique(payment_id);
alter table market.commission_rules add exclude using gist(organization_id with =,daterange(valid_from,valid_until,'[]') with &&);
select core.make_append_only(t::regclass) from unnest(array['erp.journal_lines','erp.payment_allocations','erp.reconciliation_lines','erp.bank_statement_lines']) t;
create function erp.check_entry_balance() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_entry uuid; v_status text; v_period text; v_debit numeric; v_credit numeric;
begin
  v_entry := case when tg_table_name = 'journal_entries' then new.id else (to_jsonb(new) ->> 'entry_id')::uuid end;
  select e.status, p.status into v_status, v_period from erp.journal_entries e
    join erp.accounting_periods p on p.id = e.period_id where e.id = v_entry;
  if v_status = 'borrador' then return null; end if;
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_debit, v_credit from erp.journal_lines where entry_id = v_entry;
  if v_debit <> v_credit or v_debit = 0 then
    raise exception 'asiento % descuadrado: % / %', v_entry, v_debit, v_credit using errcode = '23514'; end if;
  if v_period = 'cerrado' then raise exception 'período cerrado' using errcode = '23514'; end if;
  return null;
end $$;
alter function erp.check_entry_balance() owner to agd_security;
create constraint trigger entry_balance after insert or update on erp.journal_entries
  deferrable initially deferred for each row execute function erp.check_entry_balance();
create constraint trigger line_balance after insert or update on erp.journal_lines
  deferrable initially deferred for each row execute function erp.check_entry_balance();


create function erp.keep_closed_period() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='cerrado' or old.period<>new.period or old.organization_id<>new.organization_id then
 raise exception 'El período no es editable' using errcode='23514'; end if;
 return new;
end $$;
create trigger keep_closed_period before update on erp.accounting_periods for each row execute function erp.keep_closed_period();
create function erp.guard_period() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and (old.period_id<>new.period_id or old.organization_id<>new.organization_id or old.status='revertido' or (old.status='contabilizado' and new.status<>'revertido')) then
 raise exception 'Asiento inmutable' using errcode='23514'; end if;
 perform 1 from erp.accounting_periods where id=new.period_id and organization_id=new.organization_id and period @> new.entry_date and status='abierto' for share;
 if not found then raise exception 'Período no disponible' using errcode='23514'; end if;
 return new;
end $$;
create trigger guard_period before insert or update on erp.journal_entries for each row execute function erp.guard_period();
create function erp.guard_line() returns trigger language plpgsql set search_path='' as $$
begin
 perform 1 from erp.journal_entries where id=new.entry_id and organization_id=new.organization_id and status='borrador' for update;
 if not found then raise exception 'Asiento no editable' using errcode='23514'; end if;
 return new;
end $$;
create trigger guard_line before insert on erp.journal_lines for each row execute function erp.guard_line();
create view erp.billable with(security_invoker=true) as
select a.id,'charge' as kind,c.seller_order_id,a.organization_id,a.counterparty_org_id,a.concept as description,a.currency,a.quantity,a.days,a.unit_price,a.amount
from agd.custody_charges a join agd.deposit_contracts c on c.id=a.contract_id where a.status='aprobado'
and not exists(select from erp.invoice_lines l where l.charge_id=a.id and l.voided_at is null)
union all
select e.id,'execution',i.seller_order_id,e.organization_id,e.counterparty_org_id,i.description,s.currency,e.executed_qty,i.days,i.unit_price,e.amount
from market.executions e join market.order_items i on i.id=e.order_item_id join market.seller_orders s on s.id=i.seller_order_id
join docs.release_versions v on v.id=e.version_id where e.status='aceptada' and s.status<>'cancelado' and not exists(select from erp.invoice_lines l where l.execution_id=e.id and l.voided_at is null);
grant select on erp.billable to agd_app;
