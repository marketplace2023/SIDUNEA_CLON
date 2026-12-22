create table agd.agd_sites (
  id uuid primary key default uuidv7(), recinto_id uuid not null unique references core.recintos(id),
  capacity_units numeric(18,4) not null check (capacity_units > 0),
  capacity_uom text not null references core.uom(code),
  allowed_cargo_classes text[] not null default '{general}'
);

create table wms.warehouses (
  id uuid primary key default uuidv7(), recinto_id uuid not null references core.recintos(id),
  code text not null, name text not null, unique (recinto_id,code)
);
create table wms.zones (
  id uuid primary key default uuidv7(), warehouse_id uuid not null references wms.warehouses(id),
  code text not null, kind text not null check (kind in ('recepcion','almacenaje','cuarentena','preparacion','despacho')),
  allowed_cargo_classes text[] not null default '{general}', unique (warehouse_id,code)
);
create table wms.locations (
  id uuid primary key default uuidv7(), zone_id uuid not null references wms.zones(id),
  code text not null, max_handling_units int not null check (max_handling_units>0),
  max_weight_kg numeric(18,4) check (max_weight_kg>0), blocked_reason text, unique (zone_id,code)
);
select core.register_table(t::regclass,'propia')
  from unnest(array['agd.agd_sites','wms.warehouses','wms.zones','wms.locations']) t;

create table agd.deposit_contracts (
  id uuid primary key default uuidv7(), code text not null, site_id uuid references agd.agd_sites(id),
  site_name text, capacity_uom text references core.uom(code),
  seller_order_id uuid not null references market.seller_orders(id), version_no int not null default 1,
  previous_id uuid references agd.deposit_contracts(id),
  goods_description text not null default '', cargo_class text not null default 'general',
  declared_value numeric(18,2) check (declared_value>=0),
  currency text not null references core.currencies(code), starts_on date, ends_on date,
  day_count_rule text not null default 'calendario_entrada_incluida'
    check (day_count_rule in ('calendario_entrada_incluida','periodos_24h')),
  source_terms jsonb not null default '[]',
  signed_document_id uuid references docs.documents(id),
  signed_document_version_id uuid unique references docs.document_versions(id),
  status text not null default 'borrador'
    check (status in ('borrador','en_revision','vigente','reemplazado','vencido','terminado','anulado')),
  drafted_by uuid references core.users(id), approved_by uuid references core.users(id),
  check (ends_on>starts_on), check (approved_by is null or approved_by<>drafted_by),
  check (status in ('borrador','anulado') or num_nulls(site_id,declared_value,starts_on,ends_on,drafted_by,
    signed_document_id,signed_document_version_id)=0),
  unique (seller_order_id,version_no)
);
create unique index agd_one_live_contract on agd.deposit_contracts(seller_order_id) where status='vigente';
create table agd.contract_rates (
  id uuid primary key default uuidv7(), contract_id uuid not null references agd.deposit_contracts(id),
  source_item_id uuid not null references market.order_items(id),
  concept text not null, charge_basis text not null check (charge_basis in ('unidad','unidad_dia','servicio','peso')),
  unit_price numeric(20,6) not null check (unit_price>=0), uom_code text references core.uom(code),
  unique (contract_id,source_item_id)
);
create table agd.inbound_orders (
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  expected_at timestamptz not null, origin text not null,
  status text not null default 'borrador'
    check (status in ('borrador','autorizada','en_recepcion','recibida','cerrada','cancelada')),
  authorized_by uuid references core.users(id), authorized_at timestamptz,
  authorization_id uuid references core.org_authorizations(id),
  check (status not in ('autorizada','en_recepcion','recibida','cerrada')
    or num_nulls(authorized_by,authorized_at,authorization_id)=0)
);
create table agd.inbound_lines (
  id uuid primary key default uuidv7(), inbound_order_id uuid not null references agd.inbound_orders(id),
  line_no int not null check (line_no>0), bl_reference text, description text not null,
  uom_code text not null references core.uom(code), expected_qty numeric(18,4) not null check(expected_qty>0),
  cargo_class text not null default 'general', unique (inbound_order_id,line_no)
);
select core.register_table(t::regclass,'bilateral')
  from unnest(array['agd.deposit_contracts','agd.contract_rates','agd.inbound_orders','agd.inbound_lines']) t;
alter table agd.deposit_contracts alter column counterparty_org_id set not null, add unique (organization_id,code);
alter table agd.contract_rates alter column counterparty_org_id set not null;
alter table agd.inbound_orders alter column counterparty_org_id set not null, add unique (organization_id,code);
alter table agd.inbound_lines alter column counterparty_org_id set not null;

alter policy crear on agd.inbound_orders with check (
  status='borrador' and core.current_org() in (organization_id,counterparty_org_id)
  and exists(select 1 from agd.deposit_contracts c where c.id=contract_id
    and c.organization_id=inbound_orders.organization_id and c.counterparty_org_id=inbound_orders.counterparty_org_id)
);
alter policy cambiar on agd.inbound_orders using (
  organization_id=core.current_org() or (counterparty_org_id=core.current_org() and status='borrador')
) with check (
  organization_id=core.current_org() or (counterparty_org_id=core.current_org() and status='borrador')
);
alter policy crear on agd.inbound_lines with check (
  core.current_org() in (organization_id,counterparty_org_id)
  and exists(select 1 from agd.inbound_orders i where i.id=inbound_order_id and i.status='borrador'
    and i.organization_id=inbound_lines.organization_id and i.counterparty_org_id=inbound_lines.counterparty_org_id)
);
alter policy borrar on agd.inbound_lines using (
  core.current_org() in (organization_id,counterparty_org_id)
  and exists(select 1 from agd.inbound_orders i where i.id=inbound_order_id and i.status='borrador')
);
drop policy borrar on agd.inbound_orders;
drop policy cambiar on agd.inbound_lines;
drop policy borrar on agd.deposit_contracts;
select core.make_append_only('agd.contract_rates');

create index agd_contracts_site on agd.deposit_contracts(site_id,id);
create index agd_inbounds_contract on agd.inbound_orders(contract_id,status,id);
create index agd_contracts_depositor on agd.deposit_contracts(counterparty_org_id,id);
create index agd_inbounds_depositor on agd.inbound_orders(counterparty_org_id,id);
