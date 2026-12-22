create table tos.codeco_attempts (
  id uuid primary key default uuidv7(),
  notice_id uuid not null references tos.codeco_notices(id),
  attempt_no integer not null check (attempt_no between 1 and 5),
  started_at timestamptz not null default clock_timestamp(),
  deadline_at timestamptz not null,
  ack_reference text,
  ack_result text check (ack_result in ('aceptado','rechazado','temporal')),
  ack_note text,
  ack_at timestamptz,
  ack_by uuid references core.users(id),
  check (deadline_at>started_at),
  check (num_nulls(ack_reference,ack_result,ack_note,ack_at,ack_by) in (0,5)),
  unique (notice_id,attempt_no)
);
select core.register_table('tos.codeco_attempts','propia');
drop policy borrar on tos.codeco_attempts;
create unique index codeco_ack_per_notice on tos.codeco_attempts(notice_id,ack_reference)
  where ack_reference is not null;
