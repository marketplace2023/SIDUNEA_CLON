alter table core.org_authorizations
  add column document_version_id uuid references docs.document_versions(id),
  add column replaces_id uuid references core.org_authorizations(id);

create unique index org_authorizations_evidence_once
  on core.org_authorizations (document_version_id) where document_version_id is not null;
create unique index org_authorizations_active_replacement
  on core.org_authorizations (replaces_id) where replaces_id is not null and status <> 'revocada';
