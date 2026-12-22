alter table wms.handling_units
  add column sscc text check (sscc is null or sscc ~ '^[0-9]{18}$');

create unique index wms_hu_org_sscc on wms.handling_units(organization_id,sscc)
  where sscc is not null;
create index wms_move_org_time on wms.stock_moves(organization_id,performed_at,id);
create index wms_move_unit_time on wms.stock_moves(handling_unit_id,performed_at,id);
