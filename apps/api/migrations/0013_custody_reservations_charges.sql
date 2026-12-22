create table agd.custody_reservations (
  id uuid primary key default uuidv7(),
  request_id uuid not null,
  custody_id uuid not null references agd.custody_records(id),
  quantity numeric(18,4) not null check (quantity>0),
  reason text not null,
  status text not null default 'activa' check (status in ('activa','liberada','vencida')),
  expires_at timestamptz not null,
  ended_at timestamptz,
  check ((status='activa')=(ended_at is null))
);
create table wms.reservations (
  id uuid primary key default uuidv7(),
  handling_unit_id uuid not null references wms.handling_units(id),
  quantity numeric(18,4) not null check (quantity>0),
  source_type text not null, source_id uuid not null,
  status text not null default 'activa' check (status in ('activa','consumida','liberada')),
  expires_at timestamptz not null,
  unique (source_type,source_id,handling_unit_id)
);
create table agd.custody_charges (
  id uuid primary key default uuidv7(),
  contract_id uuid not null references agd.deposit_contracts(id),
  custody_id uuid not null references agd.custody_records(id),
  rate_id uuid not null references agd.contract_rates(id),
  source_id uuid not null,
  concept text not null, charge_basis text not null check (charge_basis in ('unidad','unidad_dia')),
  period daterange,
  quantity numeric(18,4) not null check (quantity>0),
  days int,
  unit_price numeric(20,6) not null check (unit_price>=0),
  currency text not null references core.currencies(code),
  amount numeric(18,2) not null check (amount>=0),
  calculation jsonb not null check (jsonb_typeof(calculation)='object'),
  status text not null default 'calculado' check (status in ('calculado','aprobado','facturado','anulado')),
  approved_by uuid references core.users(id),
  approved_at timestamptz,
  check ((charge_basis='unidad_dia' and period is not null and days>0) or
    (charge_basis='unidad' and period is null and days is null)),
  exclude using gist (custody_id with =, rate_id with =, period with &&)
    where (status<>'anulado' and period is not null)
);
select core.register_table(t::regclass,'bilateral') from unnest(array[
  'agd.custody_reservations','wms.reservations','agd.custody_charges'
]) t;
alter table agd.custody_reservations alter column counterparty_org_id set not null, add unique(organization_id,request_id);
alter table wms.reservations alter column counterparty_org_id set not null;
alter table agd.custody_charges alter column counterparty_org_id set not null;
drop policy borrar on agd.custody_reservations;
drop policy borrar on wms.reservations;
drop policy borrar on agd.custody_charges;
create index custody_reservations_expiring on agd.custody_reservations(organization_id,expires_at,id) where status='activa';
create index custody_reservations_custody on agd.custody_reservations(custody_id,id desc);
create index wms_active_reservations_unit on wms.reservations(handling_unit_id) where status='activa';
create index custody_charges_contract on agd.custody_charges(contract_id,id desc);
create index wms_stock_moves_billable on wms.stock_moves(lot_id,performed_at)
  where kind in ('salida','devolucion','ajuste');
create unique index custody_charge_fact on agd.custody_charges(contract_id,custody_id,rate_id,source_id,period)
  nulls not distinct where status<>'anulado';

create function wms.check_reservation_balance() returns trigger
language plpgsql security definer set search_path='' as $$
declare unit_id uuid; booked numeric; allocations numeric;
begin
  if tg_table_name='handling_units' then unit_id:=new.id;
  else unit_id:=coalesce(new.handling_unit_id,old.handling_unit_id); end if;
  select reserved into booked from wms.handling_units where id=unit_id;
  select coalesce(sum(quantity),0) into allocations from wms.reservations where handling_unit_id=unit_id and status='activa';
  if booked is distinct from allocations then
    raise exception 'La reserva de la unidad no coincide con sus asignaciones' using errcode='23514';
  end if;
  return null;
end $$;
alter function wms.check_reservation_balance() owner to agd_security;
revoke execute on function wms.check_reservation_balance() from public;
create constraint trigger wms_unit_reservation_balance after insert or update of reserved on wms.handling_units
  deferrable initially deferred for each row execute function wms.check_reservation_balance();
create constraint trigger wms_allocation_balance after insert or update or delete on wms.reservations
  deferrable initially deferred for each row execute function wms.check_reservation_balance();
