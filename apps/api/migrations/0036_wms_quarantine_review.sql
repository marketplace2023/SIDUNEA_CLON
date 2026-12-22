alter table wms.quarantine_cases
  add column resolution text,
  add column resolution_version_id uuid references docs.document_versions(id),
  add check (
    (resolved_at is null and resolved_by is null and resolution is null and resolution_version_id is null)
    or (resolved_at is not null and resolved_by is not null and resolution_version_id is not null
      and resolution is not null and length(trim(resolution)) between 5 and 1000)
  ) not valid;

alter table wms.reservations
  add column quarantine_case_id uuid references wms.quarantine_cases(id),
  add check (quarantine_case_id is null or status='liberada');
create index wms_reservation_quarantine_source on wms.reservations(source_id)
  where quarantine_case_id is not null;
