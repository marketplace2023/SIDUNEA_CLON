create table agd.release_orders (
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  receiver_name text not null, receiver_national_id text not null, receiver_document_id uuid references docs.documents(id),
  carrier_org_id uuid references core.organizations(id), vehicle_plate text, driver_name text, driver_national_id text,
  requested_by uuid not null, requested_at timestamptz not null default now(), scheduled_for timestamptz,
  status text not null default 'solicitada' check (status in
    ('solicitada','pendiente','bloqueada','elegible','autorizada','preparada','entregada','vencida','anulada','revertida')),
  status_reason text, keep_until timestamptz, prepared_at timestamptz, packages int check(packages>0), weight_kg numeric(18,3) check(weight_kg>0),receiver_user_id uuid not null references core.users(id),receiver_version_id uuid not null references docs.document_versions(id));
create table agd.release_lines (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id),
  custody_id uuid not null references agd.custody_records(id), quantity numeric(18,4) not null check (quantity > 0),
  uom_code text not null references core.uom(code), delivered_qty numeric(18,4), unique (release_order_id, custody_id),
  check (delivered_qty is null or delivered_qty = quantity));
create table agd.eligibility_checks (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id), round int not null,
  trigger text not null check (trigger in ('solicitud','manual','evento','autorizacion','entrega')),
  condition char(1) not null check (condition in ('A','P','C','J','F','S','V','R')),
  result text not null check (result in ('cumple','no_cumple','desconocido','no_aplica')),
  code text not null, message text not null, refs jsonb not null default '[]', responsible_role text,
  checked_at timestamptz not null default clock_timestamp(), unique (release_order_id, round, condition),
  check (result <> 'no_aplica' or condition not in ('A','J','S','R')));
create table agd.release_waivers (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id),
  condition char(1) not null check (condition in ('P','F','V')), justification text not null,
  version_id uuid not null references docs.document_versions(id), document_id uuid not null references docs.documents(id), requested_by uuid not null, approved_by uuid,
  check (approved_by is null or approved_by <> requested_by), unique (release_order_id, condition));
create table agd.release_authorizations (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id),
  check_round int not null, authorized_by uuid not null, requested_by uuid not null, valid_until timestamptz not null,
  revoked_at timestamptz, revoked_reason text, check (authorized_by <> requested_by));
create unique index one_live_authorization on agd.release_authorizations (release_order_id) where revoked_at is null;
create table agd.delivery_acts (
  id uuid primary key default uuidv7(), code text not null, release_order_id uuid not null unique references agd.release_orders(id),
  authorization_id uuid not null references agd.release_authorizations(id), final_round int not null,
  delivered_by uuid not null, received_by_name text not null, received_by_national_id text not null,
  seal_number text, delivered_at timestamptz not null);
create table agd.gate_passes (
  id uuid primary key default uuidv7(), code text not null, release_order_id uuid not null unique references agd.release_orders(id),
  vehicle_plate text not null, driver_national_id text not null, packages int not null, issued_at timestamptz not null,
  status text not null default 'emitido' check (status in ('emitido','retenido','salido','anulado')),
  exited_at timestamptz, checked_by uuid, observations text, check ((status = 'salido') = (exited_at is not null)));
create table agd.delivery_reversals (
  id uuid primary key default uuidv7(), delivery_act_id uuid not null unique references agd.delivery_acts(id),
  delivered_by uuid not null, reversed_by uuid not null, reason text not null,
  document_id uuid references docs.documents(id), reversed_at timestamptz not null default clock_timestamp(), check (reversed_by <> delivered_by));


select core.register_table(t::regclass, 'bilateral') from unnest(array['agd.release_orders','agd.release_lines','agd.eligibility_checks',
  'agd.release_waivers','agd.release_authorizations','agd.delivery_acts','agd.gate_passes','agd.delivery_reversals']) t;
do $$
declare t text;
begin
foreach t in array array['agd.release_orders','agd.release_lines','agd.eligibility_checks','agd.release_waivers','agd.release_authorizations','agd.delivery_acts','agd.gate_passes','agd.delivery_reversals'] loop
execute format('alter table %s alter column counterparty_org_id set not null',t);
execute format('drop policy borrar on %s',t);
end loop;
end $$;
select core.make_append_only(t::regclass) from unnest(array['agd.eligibility_checks','agd.delivery_acts','agd.delivery_reversals']) t;

alter table agd.agd_sites add column release_validity_hours integer not null default 24 check(release_validity_hours between 1 and 168);
alter table customs.clearance_usages add foreign key (release_line_id) references agd.release_lines(id);
alter table agd.release_orders add unique(id,requested_by);
alter table agd.release_authorizations add foreign key(release_order_id,requested_by) references agd.release_orders(id,requested_by);
alter table agd.delivery_acts add unique(id,delivered_by);
alter table agd.delivery_reversals add foreign key(delivery_act_id,delivered_by) references agd.delivery_acts(id,delivered_by);
create unique index release_code on agd.release_orders(organization_id,code);
create index release_open on agd.release_orders(organization_id,status,keep_until);
create index release_custody on agd.release_lines(custody_id);
alter table agd.release_orders add column requester_org_id uuid not null references core.organizations(id);
create view docs.release_versions with(security_invoker=true) as
select v.id,v.document_id from docs.document_versions v join docs.documents d on d.id=v.document_id and d.current_version_id=v.id
where v.status='aprobado' and (clock_timestamp() at time zone 'America/Caracas')::date between coalesce(v.valid_from,'-infinity') and coalesce(v.valid_until,'infinity');
grant select on docs.release_versions to agd_app;
create table customs.non_subject_declarations (
 id uuid primary key default uuidv7(),custody_id uuid not null references agd.custody_records(id),
 justification text not null,version_id uuid not null references docs.document_versions(id),
 proposed_by uuid not null references core.users(id), reviewed_by uuid references core.users(id),
 reviewed_at timestamptz,check(reviewed_by<>proposed_by),check((reviewed_by is null)=(reviewed_at is null))
);
select core.register_table('customs.non_subject_declarations','bilateral');
alter table customs.non_subject_declarations alter column counterparty_org_id set not null;
drop policy borrar on customs.non_subject_declarations;
create index non_subject_history on customs.non_subject_declarations(custody_id,id desc);
create view customs.release_conditions with(security_invoker=true) as
select l.custody_id,l.case_id,l.bl_id,c.contract_id,c.status,c.regime_rule_id,
(m.status='vigente' and (clock_timestamp() at time zone 'America/Caracas')::date between m.valid_from and m.valid_until and exists(select from docs.release_versions where id=m.version_id)) mandate_ok,
coalesce(r.status='vigente' and (clock_timestamp() at time zone 'America/Caracas')::date between r.valid_from and coalesce(r.valid_until,'infinity'),false) regime_ok,
req.permits,req.evidence
from customs.custody_dossiers l join customs.customs_cases c on c.id=l.case_id
left join customs.mandates m on m.id=c.mandate_id
left join customs.regime_rule_versions r on r.id=c.regime_rule_id
left join lateral (
select max(severity) filter(where origin='permiso') permits,
max(severity) filter(where is_critical and needed_for='liberacion') evidence
from (select q.*,case when q.status='no_aplica' then 1 when q.status='conforme' and v.id is not null then 0
when q.status in ('pendiente','cargado') then 2 else 3 end severity
from customs.case_requirements q left join docs.release_versions v on v.id=q.version_id where q.case_id=c.id) a
) req on true where l.status='vigente';
grant select on customs.release_conditions to agd_app;
