create table tos.coarri_evidence (
  id uuid primary key default uuidv7(),
  visit_id uuid not null unique references tos.container_visits(id),
  reference text not null check (length(reference) between 1 and 70),
  voyage text not null check (length(voyage) between 1 and 70),
  seal_number text check (length(seal_number) between 1 and 48),
  original text not null check (length(original) between 1 and 200000)
);
select core.register_table('tos.coarri_evidence','propia');
drop policy borrar on tos.coarri_evidence;
select core.make_append_only('tos.coarri_evidence');

alter table tos.transfer_orders
  add column coarri_evidence_id uuid references tos.coarri_evidence(id),
  add column coarri_reference text,
  add column coarri_voyage text,
  add column coarri_seal text,
  add check (num_nulls(coarri_evidence_id,coarri_reference,coarri_voyage) in (0,3)),
  add check (coarri_seal is null or coarri_evidence_id is not null);
