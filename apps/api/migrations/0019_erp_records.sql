-- Tipo interno adicional a los 144 documentos de las fuentes.
set local role agd_app;
select set_config('app.mode','platform',true);
insert into docs.document_types(code,engine,name,sensitivity,requires_expiry)
values('AGD-AGD-DOC-JUR-001','AGD','Dictamen jurídico de emisión de certificado','restringido',true);
reset role;
select set_config('app.mode','',true);
create table agd.deposit_certificates (
  id uuid primary key default uuidv7(), folio text not null, custody_id uuid not null references agd.custody_records(id),
  quantity numeric(18,4) not null check (quantity > 0), declared_value numeric(18,2) not null, holder_org_id uuid not null references core.organizations(id),
  status text not null default 'borrador' check (status in ('borrador','en_revision_juridica','emitido','cancelado','anulado')),
  valid_until date, prepared_by uuid not null, approved_by uuid, legal_version_id uuid references docs.document_versions(id),legal_document_id uuid references docs.documents(id), document_id uuid references docs.documents(id),
  check (status <> 'emitido' or (legal_document_id is not null and approved_by is not null)),
  check (approved_by is null or approved_by <> prepared_by));
create table agd.pledges (
  id uuid primary key default uuidv7(), certificate_id uuid not null references agd.deposit_certificates(id),
  creditor_org_id uuid not null references core.organizations(id), secured_amount numeric(18,2) not null check (secured_amount > 0),
  currency text not null references core.currencies(code), quantity numeric(18,4) not null check (quantity > 0), due_on date not null,
  status text not null default 'borrador' check (status in ('borrador','vigente','liberada','ejecucion_solicitada')),
  release_version_id uuid references docs.document_versions(id),release_document_id uuid references docs.documents(id), check (status <> 'liberada' or release_document_id is not null));
create table agd.title_events (
  id uuid primary key default uuidv7(), certificate_id uuid not null references agd.deposit_certificates(id),
  kind text not null check (kind in ('emision','endoso','prenda','liberacion','cancelacion','anulacion')),
  from_org_id uuid, to_org_id uuid, document_id uuid references docs.documents(id), performed_by uuid not null,
  occurred_at timestamptz not null default clock_timestamp());

create table fiscal.withholdings (
  id uuid primary key default uuidv7(), number text not null, concept text not null check (concept in ('iva','islr')),
  direction text not null check (direction in ('emitida','recibida')), invoice_id uuid not null references erp.invoices(id),version_id uuid not null references docs.document_versions(id),
  base_amount numeric(18,2) not null, rate numeric(9,6) not null, amount numeric(18,2) not null, rule_id uuid references fiscal.tax_rule_versions(id),
  document_id uuid references docs.documents(id), withheld_on date not null);
create table fiscal.tax_books (
  id uuid primary key default uuidv7(), kind text not null check (kind in ('compras','ventas')), period daterange not null,
  status text not null default 'abierto' check (status in ('abierto','revisado','cerrado')), difference_reason text,closed_by uuid);
create table fiscal.tax_book_entries (
  id uuid primary key default uuidv7(), book_id uuid not null references fiscal.tax_books(id), line_no int not null,
  source_type text not null, source_id uuid not null, party_name text not null, party_tax_id text, document_number text not null,
  issued_on date not null, taxable numeric(18,2) not null, exempt numeric(18,2) not null default 0, tax numeric(18,2) not null,
  unique (book_id, line_no), unique (book_id, source_type, source_id));
create table fiscal.tax_returns (
  id uuid primary key default uuidv7(), obligation_id uuid not null references fiscal.obligations(id),
  book_id uuid not null references fiscal.tax_books(id),version_id uuid not null references docs.document_versions(id),internal_total numeric(18,2) not null, filed_total numeric(18,2), receipt_document_id uuid references docs.documents(id), filed_on date);
create table market.reviews (
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  author_id uuid not null references core.users(id), rating smallint not null check (rating between 1 and 5), body text,
  status text not null default 'pendiente' check (status in ('pendiente','publicada','rechazada','retirada')),
  moderated_by uuid, unique (author_id, seller_order_id));
create table market.disputes (
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  resolved_by uuid,reason text not null, amount numeric(18,2), status text not null default 'abierta'
    check (status in ('abierta','en_revision','acordada','cerrada')), resolution text);

select core.register_table('agd.deposit_certificates','delegada','certificate','id');
drop policy borrar on agd.deposit_certificates;
select core.register_table('agd.pledges','bilateral');
drop policy borrar on agd.pledges;
select core.register_table('agd.title_events','bilateral');
drop policy borrar on agd.title_events;
select core.register_table('fiscal.withholdings','propia');
drop policy borrar on fiscal.withholdings;
select core.register_table('fiscal.tax_books','propia');
drop policy borrar on fiscal.tax_books;
select core.register_table('fiscal.tax_book_entries','propia');
drop policy borrar on fiscal.tax_book_entries;
select core.register_table('fiscal.tax_returns','propia');
drop policy borrar on fiscal.tax_returns;
select core.register_table('market.reviews','publicable');
drop policy borrar on market.reviews;
select core.register_table('market.disputes','delegada','dispute','id');
drop policy borrar on market.disputes;

alter table agd.deposit_certificates add unique(organization_id,folio),add check(status<>'emitido' or legal_version_id is not null);
alter table fiscal.withholdings add unique(organization_id,number,concept);
alter table fiscal.tax_books add exclude using gist(organization_id with =,kind with =,period with &&);
alter table fiscal.tax_returns add unique(organization_id,obligation_id,book_id);
create policy creditor_view on agd.pledges for select to agd_app using(creditor_org_id=core.current_org());
create policy moderate_disputes on market.disputes for select to agd_app using(core.access_mode()='platform');
select core.make_append_only(t::regclass) from unnest(array['agd.title_events','fiscal.tax_book_entries','fiscal.tax_returns','fiscal.withholdings']) t;
create function agd.require_opinion() returns trigger language plpgsql set search_path='' as $$
begin
 if new.status='emitido' and not exists(select from docs.release_versions v join docs.documents d on d.id=v.document_id
 join docs.document_versions a on a.id=v.id where v.id=new.legal_version_id and d.id=new.legal_document_id
 and d.organization_id=new.organization_id and d.type_code='AGD-AGD-DOC-JUR-001' and a.valid_until is not null) then
 raise exception 'Se requiere un dictamen jurídico vigente' using errcode='23514'; end if;
 return new;
end $$;
create trigger certificate_opinion before insert or update on agd.deposit_certificates for each row execute function agd.require_opinion();
create function fiscal.guard_book() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_table_name='tax_books' then
 if old.status='cerrado' then raise exception 'Libro cerrado' using errcode='23514'; end if;
 else
 perform 1 from fiscal.tax_books where id=new.book_id and status='abierto' and organization_id=new.organization_id for update;
 if not found then raise exception 'Libro cerrado' using errcode='23514'; end if;
 end if;
 return new;
end $$;
create trigger book_guard before update on fiscal.tax_books for each row execute function fiscal.guard_book();
create trigger book_entry_guard before insert on fiscal.tax_book_entries for each row execute function fiscal.guard_book();
