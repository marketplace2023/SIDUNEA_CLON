create table tos.stowage_plans (
  id uuid primary key default uuidv7(), vessel_call_id uuid not null references tos.vessel_calls(id), version_no int not null, positions jsonb not null,
  document_id uuid references docs.documents(id), approved_by uuid, approved_at timestamptz, unique (vessel_call_id, version_no));

create table tos.containers (
  id uuid primary key default uuidv7(), number text not null check (number ~ '^[A-Z]{3}[UJZ][0-9]{7}$'), iso_type char(4) not null,
  teu numeric(4,2) not null, tare_kg numeric(18,4), max_gross_kg numeric(18,4), shipping_line text);
create table tos.container_visits (                  -- un paso del contenedor por la terminal
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), container_id uuid not null references tos.containers(id),
  inbound_call_id uuid references tos.vessel_calls(id), outbound_call_id uuid references tos.vessel_calls(id), cargo_class text not null, seal_number text, gross_weight_kg numeric(18,4), bl_number text,
  status text not null default 'anunciado' check (status in ('anunciado','a_bordo','en_patio','en_transferencia','entregado')),
  condition text not null default 'bueno' check (condition in ('bueno','danado')), entered_at timestamptz, left_at timestamptz);
create unique index one_open_visit on tos.container_visits (container_id) where left_at is null;
create table tos.cargo_operations (                  -- carga y descarga
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), job_id uuid references tos.equipment_jobs(id),
  kind text not null check (kind in ('descarga','carga','remocion')), performed_by uuid not null, performed_at timestamptz not null, remarks text);
create unique index one_discharge on tos.cargo_operations (visit_id, kind) where kind in ('descarga','carga');
create table tos.yard_blocks (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), code text not null,
  allowed_cargo_classes text[] not null default '{general}', unique (terminal_id, code));
create table tos.yard_slots (
  id uuid primary key default uuidv7(), block_id uuid not null references tos.yard_blocks(id), bay int not null, row_no int not null, tier int not null,
  max_teu numeric(4,2) not null, blocked_reason text, unique (block_id, bay, row_no, tier));
create table tos.yard_placements (
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), slot_id uuid not null references tos.yard_slots(id),
  period tstzrange not null, kind text not null check (kind in ('reserva','ocupacion')), placed_by uuid not null,
  exclude using gist (slot_id with =, period with &&), exclude using gist (visit_id with =, period with &&) where (kind = 'ocupacion'));

select core.register_table('tos.stowage_plans','propia');
drop policy borrar on tos.stowage_plans;
select core.register_table('tos.containers','propia');
drop policy borrar on tos.containers;
select core.register_table('tos.container_visits','bilateral');
drop policy borrar on tos.container_visits;
select core.register_table('tos.cargo_operations','bilateral');
drop policy borrar on tos.cargo_operations;
select core.register_table('tos.yard_blocks','propia');
drop policy borrar on tos.yard_blocks;
select core.register_table('tos.yard_slots','propia');
drop policy borrar on tos.yard_slots;
select core.register_table('tos.yard_placements','propia');
drop policy borrar on tos.yard_placements;
alter table tos.containers add unique(organization_id,number),add check(teu>0);
alter table tos.yard_slots add check(bay>0 and row_no>0 and tier>0 and max_teu>0);
alter table tos.yard_placements add check(not isempty(period));
alter table tos.stowage_plans add check(approved_by<>created_by), add check((approved_by is null)=(approved_at is null));
create function tos.lock_stowage() returns trigger language plpgsql as $$
begin
 if old.approved_by is not null or new.positions<>old.positions or new.vessel_call_id<>old.vessel_call_id or new.version_no<>old.version_no or new.created_by is distinct from old.created_by then
 raise exception 'La versión de estiba es inmutable' using errcode='23514';
 end if;
 return new;
end $$;
create trigger immutable_stowage before update on tos.stowage_plans for each row execute function tos.lock_stowage();
select core.make_append_only('tos.cargo_operations');
create index visits_by_terminal on tos.container_visits(terminal_id,status);
create index cargo_by_visit on tos.cargo_operations(visit_id,performed_at);
create index yard_current on tos.yard_placements(slot_id) where upper_inf(period);
