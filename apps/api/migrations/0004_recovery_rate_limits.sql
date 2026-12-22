create table core.recovery_attempts (
  id uuid primary key default uuidv7(),
  ip inet not null,
  attempted_at timestamptz not null default clock_timestamp()
);
select core.register_table('core.recovery_attempts', 'interna');
create policy leer_auth on core.recovery_attempts for select to agd_app
  using (core.access_mode() = 'auth');
create index on core.recovery_attempts (ip, attempted_at);
alter table core.recovery_requests add column review_reason text;
