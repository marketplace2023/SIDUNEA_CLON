alter table agd.discrepancies
  add column evidence_version_id uuid references docs.document_versions(id);
alter table agd.inbound_orders
  add column closed_by uuid references core.users(id),
  add column closed_at timestamptz;

create table agd.custody_reconciliations (
  id uuid primary key default uuidv7(),
  site_id uuid not null references agd.agd_sites(id),
  local_day date not null,
  checked_lots int not null check (checked_lots>=0),
  differences jsonb not null check (jsonb_typeof(differences)='array'),
  incident_id uuid references ops.incident_reports(id),
  unique (site_id,local_day)
);
select core.register_table('agd.custody_reconciliations','propia');
drop policy borrar on agd.custody_reconciliations;
