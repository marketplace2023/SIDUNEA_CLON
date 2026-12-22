create table tos.gate_windows (
  id uuid primary key default uuidv7(), terminal_name text not null, terminal_id uuid not null references tos.terminals(id), period tstzrange not null,
  capacity int not null check (capacity >= 0), booked int not null default 0, check (booked between 0 and capacity),
  exclude using gist (terminal_id with =, period with &&));
create table tos.gate_appointments (                 -- contraparte = transportista
  id uuid primary key default uuidv7(), code text not null, window_id uuid not null references tos.gate_windows(id), visit_id uuid references tos.container_visits(id),
  purpose text not null check (purpose in ('retiro','entrega')), vehicle_plate text not null, driver_name text not null, driver_national_id text not null,
  status text not null default 'solicitada' check (status in ('solicitada','confirmada','atendida','vencida','cancelada')));
create table tos.gate_events (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), appointment_id uuid references tos.gate_appointments(id),
  visit_id uuid references tos.container_visits(id), kind text not null check (kind in ('gate_in','gate_out','rechazo')), vehicle_plate text not null,
  driver_national_id text not null, seal_number text, reason text, recorded_by uuid not null, occurred_at timestamptz not null,
  check (kind <> 'rechazo' or reason is not null));
create table tos.weighings (
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), appointment_id uuid not null references tos.gate_appointments(id), gross_kg numeric(18,4) not null, tare_kg numeric(18,4) not null,
  equipment_id uuid references tos.equipment(id), weighed_by uuid not null, weighed_at timestamptz not null, check (gross_kg >= tare_kg));
create table tos.eir_records (                       -- acta de intercambio del equipo
  id uuid primary key default uuidv7(), code text not null, visit_id uuid not null references tos.container_visits(id), gate_event_id uuid references tos.gate_events(id),
  appointment_id uuid not null unique references tos.gate_appointments(id), direction text not null check (direction in ('entrada','salida')), condition text not null check (condition in ('bueno','danado')), damages jsonb not null default '[]',
  seal_number text, inspected_by uuid not null, carrier_representative text not null, document_id uuid references docs.documents(id));
create table tos.container_holds (
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), origin text not null
    check (origin in ('aduana','seguridad','hse','comercial')), reason text not null, document_id uuid references docs.documents(id), placed_by uuid not null,
  lift_reason text, lifted_by uuid, lifted_at timestamptz, check (lifted_by is null or lifted_by <> placed_by));
create table tos.gate_assignments (
id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), visit_id uuid not null references tos.container_visits(id), number text not null, purpose text not null check(purpose in ('retiro','entrega')), completed_at timestamptz);
select core.register_table('tos.gate_windows','publicable');
drop policy borrar on tos.gate_windows;
select core.register_table('tos.gate_appointments','bilateral');
drop policy borrar on tos.gate_appointments;
select core.register_table('tos.gate_events','bilateral');
drop policy borrar on tos.gate_events;
select core.register_table('tos.weighings','bilateral');
drop policy borrar on tos.weighings;
select core.register_table('tos.eir_records','bilateral');
drop policy borrar on tos.eir_records;
select core.register_table('tos.container_holds','bilateral');
drop policy borrar on tos.container_holds;
select core.register_table('tos.gate_assignments','bilateral');
drop policy borrar on tos.gate_assignments;
alter table tos.gate_assignments alter column counterparty_org_id set not null;
create unique index one_gate_assignment on tos.gate_assignments(visit_id) where completed_at is null;
alter table tos.gate_appointments alter column counterparty_org_id set not null,alter column visit_id set not null,add unique(organization_id,code);
create unique index one_gate_booking on tos.gate_appointments(visit_id) where status in ('solicitada','confirmada');
create unique index gate_crossing on tos.gate_events(appointment_id,kind) where kind<>'rechazo';
alter table tos.gate_windows add check(not isempty(period));
alter table tos.weighings alter column equipment_id set not null,add check(tare_kg>0);
create index gate_history on tos.gate_events(terminal_id,occurred_at);
create index gate_weights on tos.weighings(appointment_id);
create index active_holds on tos.container_holds(visit_id) where lifted_at is null;
select core.make_append_only('tos.gate_events');
select core.make_append_only('tos.weighings');
