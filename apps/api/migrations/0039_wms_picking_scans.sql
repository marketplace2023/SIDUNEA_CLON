alter table wms.reservations
  add column picked_at timestamptz,
  add column picked_by uuid references core.users(id),
  add column picked_label text,
  add check (num_nulls(picked_at,picked_by,picked_label) in (0,3));
