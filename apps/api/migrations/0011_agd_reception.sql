alter table agd.inbound_orders
  add column arrived_at timestamptz,
  add column arrived_by uuid references core.users(id),
  add column vehicle_plate text,
  add column driver_name text,
  add column driver_national_id text,
  add column transport_document text;

create table wms.receipts (
  id uuid primary key default uuidv7(), code text not null, warehouse_id uuid not null references wms.warehouses(id),
  source_id uuid not null unique references agd.inbound_orders(id),
  status text not null default 'abierta' check (status in ('abierta','contada','confirmada','anulada')),
  started_at timestamptz not null default clock_timestamp(), confirmed_at timestamptz, confirmed_by uuid references core.users(id),
  check ((status='confirmada')=(confirmed_at is not null and confirmed_by is not null))
);
create table wms.items (
  id uuid primary key default uuidv7(), sku text not null, name text not null,
  uom_code text not null references core.uom(code), cargo_class text not null default 'general'
);
create table wms.receipt_lines (
  id uuid primary key default uuidv7(), receipt_id uuid not null references wms.receipts(id),
  source_line_id uuid not null unique references agd.inbound_lines(id), line_no int not null check (line_no>0),
  item_id uuid not null references wms.items(id),
  expected_qty numeric(18,4) not null check (expected_qty>0), unique (receipt_id,line_no)
);
create table wms.receipt_counts (
  id uuid primary key default uuidv7(), receipt_line_id uuid not null references wms.receipt_lines(id),
  attempt smallint not null check (attempt in (1,2)),
  quantity numeric(18,4) not null check (quantity>=0),
  damaged numeric(18,4) not null check (damaged between 0 and quantity),
  counted_by uuid not null references core.users(id),
  counted_at timestamptz not null default clock_timestamp(),
  photo_version_ids uuid[] not null default '{}',
  unique (receipt_line_id,attempt)
);
create table wms.lots (
  id uuid primary key default uuidv7(), item_id uuid not null references wms.items(id),
  code text not null, receipt_line_id uuid not null unique references wms.receipt_lines(id),
  external_ref text, received_at timestamptz not null default clock_timestamp()
);
create table wms.handling_units (
  id uuid primary key default uuidv7(), lpn text not null,
  lot_id uuid not null references wms.lots(id), quantity numeric(18,4) not null check (quantity>=0),
  reserved numeric(18,4) not null default 0 check (reserved between 0 and quantity),
  gross_weight_kg numeric(18,4) check (gross_weight_kg>0),
  stock_status text not null check (stock_status in ('recepcion','disponible','cuarentena','preparado','despachado','baja')),
  location_id uuid references wms.locations(id),
  check (reserved=0 or stock_status in ('disponible','preparado')),
  check (stock_status not in ('despachado','baja') or (quantity=0 and location_id is null)),
  check (stock_status<>'disponible' or location_id is not null)
);
create table wms.stock_moves (
  id uuid primary key default uuidv7(), handling_unit_id uuid not null references wms.handling_units(id),
  lot_id uuid not null references wms.lots(id),
  kind text not null check (kind in ('entrada','ubicacion','cambio_estado','preparacion','salida','devolucion','ajuste','division','union')),
  delta numeric(18,4) not null, from_location_id uuid references wms.locations(id), to_location_id uuid references wms.locations(id),
  from_status text, to_status text, source_type text not null, source_id uuid not null, reason text,
  performed_by uuid not null references core.users(id), performed_at timestamptz not null default clock_timestamp(),
  check ((kind in ('entrada','devolucion') and delta>0) or (kind='salida' and delta<0)
      or (kind in ('ubicacion','cambio_estado','preparacion') and delta=0) or kind in ('ajuste','division','union'))
);
create table wms.quarantine_cases (
  id uuid primary key default uuidv7(), handling_unit_id uuid not null references wms.handling_units(id),
  reason text not null, opened_by uuid not null references core.users(id),
  resolved_by uuid references core.users(id), resolved_at timestamptz,
  check (resolved_by is null or resolved_by<>opened_by)
);
create table agd.custody_records (
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  inbound_line_id uuid not null unique references agd.inbound_lines(id), lot_id uuid not null unique references wms.lots(id),
  received_qty numeric(18,4) not null check (received_qty>0),
  released_qty numeric(18,4) not null default 0 check (released_qty>=0), adjusted_qty numeric(18,4) not null default 0,
  uom_code text not null references core.uom(code),
  status text not null default 'en_custodia' check (status in ('sin_ingreso','en_custodia','en_proceso','disponible','liberado')),
  custodian_id uuid not null references core.users(id),
  started_at timestamptz not null default clock_timestamp(), ended_at timestamptz,
  check (received_qty+adjusted_qty-released_qty>=0)
);
create table agd.discrepancies (
  id uuid primary key default uuidv7(), code text not null, inbound_line_id uuid not null references agd.inbound_lines(id),
  custody_id uuid references agd.custody_records(id),
  kind text not null check (kind in ('faltante','sobrante','dano','identidad','peso')),
  expected_qty numeric(18,4) not null, found_qty numeric(18,4) not null, quantity numeric(18,4) not null check (quantity>0),
  description text not null, responsible text not null default 'por_determinar'
    check (responsible in ('transportista','terminal','depositante','agd','por_determinar')),
  status text not null default 'abierta' check (status in ('abierta','en_analisis','resuelta')),
  resolution text, resolved_by uuid references core.users(id), check (status<>'resuelta' or resolution is not null),
  unique (inbound_line_id,kind)
);
create table agd.reception_acts (
  id uuid primary key default uuidv7(), code text not null,
  inbound_order_id uuid not null unique references agd.inbound_orders(id),
  receipt_id uuid not null unique references wms.receipts(id),
  received_by uuid not null references core.users(id), carrier_representative text not null, remarks text,
  confirmed_at timestamptz not null default clock_timestamp(),
  snapshot jsonb not null, pdf_version_id uuid unique references docs.document_versions(id),
  pdf_ref text, pdf_sha256 char(64),
  signed_version_id uuid unique references docs.document_versions(id),
  check (num_nulls(pdf_version_id,pdf_ref,pdf_sha256) in (0,3))
);
select core.register_table(t::regclass,'bilateral') from unnest(array[
  'wms.receipts','wms.items','wms.receipt_lines','wms.receipt_counts','wms.lots','wms.handling_units',
  'wms.stock_moves','wms.quarantine_cases','agd.custody_records','agd.discrepancies','agd.reception_acts'
]) t;
do $$
declare t text;
begin
  foreach t in array array['wms.receipts','wms.items','wms.receipt_lines','wms.receipt_counts','wms.lots','wms.handling_units',
    'wms.stock_moves','wms.quarantine_cases','agd.custody_records','agd.discrepancies','agd.reception_acts']
  loop
    execute format('alter table %s alter column counterparty_org_id set not null',t);
    execute format('drop policy borrar on %s',t);
  end loop;
end $$;

alter table wms.receipts add unique (organization_id,code);
alter table wms.items add unique (organization_id,sku);
alter table wms.lots add unique (organization_id,code);
alter table wms.handling_units add unique (organization_id,lpn);
alter table agd.reception_acts add unique (organization_id,code);
alter table agd.custody_records add unique (organization_id,code);
alter table agd.discrepancies add unique (organization_id,code);
create index wms_receipt_warehouse on wms.receipts(warehouse_id,status,id);
create index wms_hu_lot on wms.handling_units(lot_id,stock_status);
create index wms_hu_location on wms.handling_units(location_id) where location_id is not null;
create index wms_move_hu on wms.stock_moves(handling_unit_id,id);
create unique index wms_quarantine_open on wms.quarantine_cases(handling_unit_id) where resolved_at is null;
create index agd_custody_contract on agd.custody_records(contract_id);
select core.make_append_only(t::regclass) from unnest(array['wms.receipt_lines','wms.receipt_counts','wms.stock_moves']) t;

create function wms.require_distinct_recount() returns trigger language plpgsql set search_path='' as $$
begin
  if new.attempt=2 and not exists (
    select 1 from wms.receipt_counts c where c.receipt_line_id=new.receipt_line_id
      and c.attempt=1 and c.counted_by<>new.counted_by
  ) then
    raise exception 'El reconteo requiere otro operario' using errcode='23514';
  end if;
  return new;
end $$;
create trigger wms_distinct_recount before insert on wms.receipt_counts
  for each row execute function wms.require_distinct_recount();

create function wms.check_hu_balance() returns trigger language plpgsql security definer set search_path='' as $$
declare unit_id uuid; unit_qty numeric; ledger_qty numeric;
begin
  if tg_table_name='handling_units' then unit_id:=new.id;
  else unit_id:=new.handling_unit_id; end if;
  select quantity into unit_qty from wms.handling_units where id=unit_id;
  select coalesce(sum(delta),0) into ledger_qty from wms.stock_moves where handling_unit_id=unit_id;
  if unit_qty is distinct from ledger_qty then
    raise exception 'La cantidad de la HU no coincide con su kardex' using errcode='23514';
  end if;
  return null;
end $$;
alter function wms.check_hu_balance() owner to agd_security;
revoke execute on function wms.check_hu_balance() from public;
create constraint trigger wms_hu_balance after insert or update of quantity on wms.handling_units
  deferrable initially deferred for each row execute function wms.check_hu_balance();
create constraint trigger wms_move_balance after insert on wms.stock_moves
  deferrable initially deferred for each row execute function wms.check_hu_balance();
