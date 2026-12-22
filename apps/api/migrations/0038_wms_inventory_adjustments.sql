create table wms.adjustments (
  id uuid primary key default uuidv7(),
  count_line_id uuid not null unique references wms.count_lines(id),
  delta numeric(18,4) not null check (delta<>0),
  cause text not null check (cause in ('merma','dano','caducidad','error_conteo','hallazgo')),
  version_id uuid not null references docs.document_versions(id),
  requested_by uuid not null references core.users(id),
  approved_by uuid references core.users(id),
  approved_at timestamptz,
  check ((approved_by is null)=(approved_at is null)),
  check (approved_by is null or approved_by<>requested_by)
);
select core.register_table('wms.adjustments','propia');
drop policy borrar on wms.adjustments;
create index wms_pending_adjustments on wms.adjustments(organization_id,id) where approved_at is null;
