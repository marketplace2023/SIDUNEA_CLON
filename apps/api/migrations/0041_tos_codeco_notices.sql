create table tos.codeco_notices (
  id uuid primary key default uuidv7(),
  gate_event_id uuid not null unique references tos.gate_events(id),
  reference text not null unique,
  direction text not null check (direction in ('entrada','salida')),
  message text not null check (length(message) between 1 and 4096)
);
select core.register_table('tos.codeco_notices','propia');
drop policy borrar on tos.codeco_notices;
select core.make_append_only('tos.codeco_notices');
alter table tos.transfer_orders add column codeco_reference text;
