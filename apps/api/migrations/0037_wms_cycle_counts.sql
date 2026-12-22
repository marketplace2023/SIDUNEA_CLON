create table wms.count_sessions (
  id uuid primary key default uuidv7(),
  warehouse_id uuid not null references wms.warehouses(id),
  zone_id uuid references wms.zones(id),
  location_id uuid references wms.locations(id),
  depositor_id uuid references core.organizations(id),
  status text not null default 'abierta' check (status in ('abierta','en_reconteo','conciliada','cerrada')),
  closed_at timestamptz,
  closed_by uuid references core.users(id),
  check ((closed_at is null)=(closed_by is null)),
  check ((status='cerrada')=(closed_at is not null))
);
create table wms.count_lines (
  id uuid primary key default uuidv7(),
  session_id uuid not null references wms.count_sessions(id),
  location_id uuid not null references wms.locations(id),
  handling_unit_id uuid not null references wms.handling_units(id),
  unit_version int not null check (unit_version>0),
  system_qty numeric(18,4) not null check (system_qty>0),
  first_qty numeric(18,4) check (first_qty>=0),
  first_by uuid references core.users(id),
  first_at timestamptz,
  second_qty numeric(18,4) check (second_qty>=0),
  second_by uuid references core.users(id),
  second_at timestamptz,
  stale_at_close boolean,
  unique(session_id,handling_unit_id),
  check (num_nulls(first_qty,first_by,first_at) in (0,3)),
  check (num_nulls(second_qty,second_by,second_at) in (0,3)),
  check (second_by is null or (first_by is not null and first_by<>second_by and first_qty<>system_qty))
);
select core.register_table('wms.count_sessions','propia');
select core.register_table('wms.count_lines','propia');
drop policy borrar on wms.count_sessions;
drop policy borrar on wms.count_lines;
create index wms_count_session_listing on wms.count_sessions(organization_id,warehouse_id,id);
