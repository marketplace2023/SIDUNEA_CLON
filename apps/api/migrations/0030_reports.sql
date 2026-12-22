create table ops.report_runs (
 id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
 requested_by uuid not null references core.users(id), recinto_id uuid references core.recintos(id),
 definition_code text not null, definition_version integer not null, parameters jsonb not null,
 cutoff_at timestamptz not null, status text not null default 'pendiente' check(status in ('pendiente','listo','fallido')),
 row_count integer, data_hash text, error text,
 check(status<>'listo' or (data_hash is not null and row_count is not null)), unique(organization_id,id)
);
create table ops.report_exports (
 id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
 run_id uuid not null, format text not null check(format in ('pdf','csv','xlsx')), content text not null, sha256 text not null,
 expires_at timestamptz not null default now()+interval '30 days', downloads integer not null default 0,
 foreign key(organization_id,run_id) references ops.report_runs(organization_id,id), unique(run_id,format)
);
select core.register_table('ops.report_runs','propia');
select core.register_table('ops.report_exports','propia');
create index report_history on ops.report_runs(organization_id,requested_by,created_at desc);
create index report_expiration on ops.report_exports(expires_at);
create policy expired_reports on ops.report_exports using (core.access_mode()='worker' and expires_at<=now()) with check(false);
