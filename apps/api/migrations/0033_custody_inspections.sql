create table agd.custody_inspections (
 id uuid primary key default uuidv7(),
 organization_id uuid not null references core.organizations(id),
 custody_id uuid not null references agd.custody_records(id),
 result text not null check (result in ('conforme','hallazgo')),
 notes text not null check (length(trim(notes)) between 5 and 1000),
 created_by uuid not null references core.users(id)
);
select core.register_table('agd.custody_inspections','propia');
drop policy cambiar on agd.custody_inspections;
drop policy borrar on agd.custody_inspections;
create index custody_inspections_history on agd.custody_inspections(custody_id,id desc);
