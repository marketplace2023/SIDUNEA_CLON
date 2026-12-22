create table tos.terminals (
  id uuid primary key default uuidv7(), recinto_id uuid not null unique references core.recintos(id), name text not null, teu_capacity int not null);
create table tos.berths (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), code text not null,
  length_m numeric(8,2) not null, draft_m numeric(6,2) not null, active boolean not null default true, unique (terminal_id, code));
create table tos.vessels (
  id uuid primary key default uuidv7(), imo_number char(7) check (imo_number ~ '^[0-9]{7}$'), name text not null, flag char(2) not null,
  length_m numeric(8,2) not null, draft_m numeric(6,2) not null);
create table tos.vessel_calls (
  id uuid primary key default uuidv7(), code text not null, terminal_id uuid not null references tos.terminals(id), vessel_id uuid not null references tos.vessels(id),
  voyage text not null, eta timestamptz not null, etd timestamptz not null, ata timestamptz, atd timestamptz,
  status text not null default 'anunciada' check (status in ('anunciada','planificada','atracada','operando','finalizada','zarpada','cancelada')),
  check (etd > eta));
create table tos.berth_plans (
  id uuid primary key default uuidv7(), vessel_call_id uuid not null references tos.vessel_calls(id), berth_id uuid not null references tos.berths(id),
  version_no int not null, period tstzrange not null, status text not null default 'propuesto' check (status in ('propuesto','aprobado','reemplazado')),
  approved_by uuid, unique (vessel_call_id, version_no),
  exclude using gist (berth_id with =, period with &&) where (status = 'aprobado'));
create table tos.equipment (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), code text not null, kind text not null
    check (kind in ('grua_muelle','grua_patio','reach_stacker','tractor','bascula')), max_load_kg numeric(18,4),
  status text not null default 'operativo' check (status in ('operativo','mantenimiento','fuera_servicio')), unique (terminal_id, code));
create table tos.equipment_inspections (
  id uuid primary key default uuidv7(), equipment_id uuid not null references tos.equipment(id), result text not null check (result in ('apto','no_apto')),
  findings text, inspected_by uuid not null, inspected_at timestamptz not null, valid_until timestamptz not null, document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id));
create table tos.equipment_jobs (
  id uuid primary key default uuidv7(), vessel_call_id uuid references tos.vessel_calls(id), equipment_id uuid not null references tos.equipment(id),
  operator_id uuid not null references core.users(id), period tstzrange not null, credential_id uuid not null references docs.document_versions(id), kind text not null,
  status text not null default 'programado' check (status in ('programado','en_curso','terminado','cancelado')),
  exclude using gist (equipment_id with =, period with &&) where (status <> 'cancelado'),
  exclude using gist (operator_id with =, period with &&) where (status <> 'cancelado'));
select core.register_table('tos.terminals','propia');
drop policy borrar on tos.terminals;
select core.register_table('tos.berths','propia');
drop policy borrar on tos.berths;
select core.register_table('tos.vessels','propia');
drop policy borrar on tos.vessels;
select core.register_table('tos.vessel_calls','propia');
drop policy borrar on tos.vessel_calls;
select core.register_table('tos.berth_plans','propia');
drop policy borrar on tos.berth_plans;
select core.register_table('tos.equipment','propia');
drop policy borrar on tos.equipment;
select core.register_table('tos.equipment_inspections','propia');
drop policy borrar on tos.equipment_inspections;
select core.register_table('tos.equipment_jobs','propia');
drop policy borrar on tos.equipment_jobs;
alter table tos.vessels add unique(organization_id,imo_number), add check(length_m>0 and draft_m>0);
alter table tos.terminals add check(teu_capacity>0);
alter table tos.berths add check(length_m>0 and draft_m>0);
alter table tos.vessel_calls add unique(terminal_id,code),add unique(terminal_id,vessel_id,voyage);
create unique index one_active_plan on tos.berth_plans(vessel_call_id) where status='aprobado';
alter table tos.berth_plans add check(approved_by is null or approved_by<>created_by),add check(not isempty(period));
alter table tos.equipment_jobs add check(not isempty(period));
alter table tos.equipment_inspections add unique(organization_id,version_id),add check(valid_until>inspected_at);
select core.make_append_only('tos.equipment_inspections');
create table tos.qualifications(
id uuid primary key default uuidv7(),operator_id uuid not null references core.users(id),
kind text not null,version_id uuid not null unique references docs.document_versions(id));
select core.register_table('tos.qualifications','propia');
drop policy borrar on tos.qualifications;
select core.make_append_only('tos.qualifications');
