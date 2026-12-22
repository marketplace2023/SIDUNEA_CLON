create table market.rfqs (
  id uuid primary key default uuidv7(), code text not null,
  subject text not null, requirements text not null, respond_by timestamptz not null,
  status text not null default 'abierta' check (status in ('abierta','respondida','adjudicada','vencida','cancelada'))
);
create table market.rfq_invitations (
  id uuid primary key default uuidv7(), rfq_id uuid not null references market.rfqs(id),
  code text not null, subject text not null, requirements text not null, respond_by timestamptz not null,
  status text not null default 'enviada' check (status in ('enviada','respondida','declinada','cerrada'))
);
create table market.quotations (
  id uuid primary key default uuidv7(), rfq_id uuid not null references market.rfqs(id),
  rfq_invitation_id uuid not null references market.rfq_invitations(id),
  code text not null, version_no int not null check (version_no>0), previous_id uuid references market.quotations(id),
  currency text not null references core.currencies(code), total numeric(18,2) not null check (total>=0),
  valid_until timestamptz not null, terms text not null,
  status text not null default 'emitida' check (status in ('emitida','reemplazada','aceptada','rechazada','vencida')),
  accepted_by uuid references core.users(id), accepted_at timestamptz,
  check ((status='aceptada') = (accepted_by is not null and accepted_at is not null)),
  unique (rfq_invitation_id,version_no)
);
create unique index market_one_accepted_quote on market.quotations(rfq_id) where status='aceptada';
create table market.quotation_lines (
  id uuid primary key default uuidv7(), quotation_id uuid not null references market.quotations(id),
  line_no int not null, description text not null,
  charge_basis text not null check (charge_basis in ('unidad','unidad_dia','servicio','peso')),
  quantity numeric(18,4) not null check (quantity>0), days int,
  unit_price numeric(20,6) not null check (unit_price>=0), line_total numeric(18,2) not null check (line_total>=0),
  check ((charge_basis='unidad_dia' and days>0) or (charge_basis<>'unidad_dia' and days is null)),
  unique (quotation_id,line_no)
);
create table market.carts (
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id),
  currency text not null references core.currencies(code), status text not null default 'activo'
    check (status in ('activo','convertido','descartado'))
);
create table market.cart_items (
  id uuid primary key default uuidv7(), cart_id uuid not null references market.carts(id) on delete cascade,
  listing_id uuid references market.listings(id), offer_id uuid references market.offers(id),
  quotation_id uuid references market.quotations(id), slot_id uuid,
  seller_id uuid not null references core.organizations(id), seller_name text not null, description text not null,
  quantity numeric(18,4) not null check (quantity>0), days int, price jsonb,
  check ((listing_id is not null and offer_id is not null and quotation_id is null and price is not null) or
    (listing_id is null and offer_id is null and quotation_id is not null and slot_id is null and price is null))
);

create table market.orders (
  id uuid primary key default uuidv7(), cart_id uuid not null unique references market.carts(id),
  code text not null, currency text not null references core.currencies(code), total numeric(18,2) not null check (total>=0),
  status text not null default 'confirmado' check (status in ('confirmado','en_ejecucion','cumplido','cancelado')),
  confirmed_by uuid not null references core.users(id), confirmed_at timestamptz not null, terms_hash char(64) not null
);
create table market.seller_orders (
  id uuid primary key default uuidv7(), order_id uuid not null references market.orders(id),
  code text not null, seller_name text not null, customer_name text not null,
  currency text not null references core.currencies(code), total numeric(18,2) not null check(total>=0),
  status text not null default 'confirmado' check (status in ('confirmado','en_ejecucion','cumplido','cancelado')),
  cancel_reason text, fulfilled_at timestamptz
);
create table market.order_items (
  id uuid primary key default uuidv7(), seller_order_id uuid not null references market.seller_orders(id),
  listing_id uuid references market.listings(id), quotation_line_id uuid unique references market.quotation_lines(id),
  slot_id uuid,
  executor text not null, description text not null,
  charge_basis text not null check (charge_basis in ('unidad','unidad_dia','servicio','peso')),
  quantity numeric(18,4) not null check(quantity>0), days int,
  uom_code text references core.uom(code), unit_price numeric(20,6) not null, line_total numeric(18,2) not null
);

select core.register_table(t::regclass,'propia') from unnest(array['market.rfqs','market.carts','market.cart_items','market.orders']) t;
select core.register_table(t::regclass,'bilateral') from unnest(array[
  'market.rfq_invitations','market.quotations','market.quotation_lines','market.seller_orders','market.order_items'
]) t;
alter table market.rfq_invitations alter column counterparty_org_id set not null, add unique(rfq_id,organization_id);
alter table market.quotations alter column counterparty_org_id set not null;
alter table market.quotation_lines alter column counterparty_org_id set not null;
alter table market.seller_orders alter column counterparty_org_id set not null, add unique(order_id,organization_id), add unique(organization_id,code);
alter table market.order_items alter column counterparty_org_id set not null;
alter table market.rfqs add unique(organization_id,code);
alter table market.orders add unique(organization_id,code);

create unique index market_active_cart on market.carts(organization_id,user_id,currency) where status='activo';
create unique index market_cart_quote on market.cart_items(cart_id,quotation_id) where quotation_id is not null;
create index market_cart_items_parent on market.cart_items(cart_id,id);
create index market_rfq_participants on market.rfq_invitations(rfq_id,organization_id);
create index market_quote_versions on market.quotations(rfq_id,rfq_invitation_id,version_no desc);
create index market_order_items_parent on market.order_items(seller_order_id,id);

create policy mismo_carrito on market.carts as restrictive to agd_app
  using (user_id=core.current_user_id()) with check (user_id=core.current_user_id());
create policy mismo_carrito on market.cart_items as restrictive to agd_app
  using (exists(select 1 from market.carts c where c.id=cart_id and c.organization_id=cart_items.organization_id))
  with check (exists(select 1 from market.carts c where c.id=cart_id and c.organization_id=cart_items.organization_id));

select core.make_append_only('market.quotation_lines');
select core.make_append_only('market.order_items');
