create extension if not exists pg_trgm;

create table market.categories (
  id uuid primary key default uuidv7(), slug text not null unique, name text not null,
  parent_id uuid references market.categories(id), engine text not null, sort int not null default 0
);
create table market.seller_profiles (
  id uuid primary key default uuidv7(), organization_id uuid not null unique references core.organizations(id),
  slug text not null unique, headline text not null, description text not null,
  coverage text[] not null default '{}', rating_avg numeric(3,2), rating_count int not null default 0
);
create table market.catalog_items (
  id uuid primary key default uuidv7(), code text not null, name text not null, description text not null,
  kind text not null check (kind in ('servicio','producto','curso')),
  executor text not null check (executor in ('agd','wms','tos','lms','customs','fiscal','externo')),
  specs jsonb not null default '{}'
);
create table market.catalog_variants (
  id uuid primary key default uuidv7(), catalog_item_id uuid not null references market.catalog_items(id),
  sku text not null, name text not null, uom_code text not null references core.uom(code)
);
create table market.listings (
  id uuid primary key default uuidv7(), catalog_item_id uuid not null references market.catalog_items(id),
  slug text not null unique, title text not null, recinto_id uuid references core.recintos(id),
  mode text not null check (mode in ('tarifa','cotizacion')),
  status text not null default 'borrador' check (status in ('borrador','en_moderacion','publicada','rechazada','suspendida')),
  suspended_by_org uuid references core.organizations(id), moderation_reason text, moderated_by uuid references core.users(id),
  search_text text not null
);
create table market.listing_categories (
  listing_id uuid not null references market.listings(id), category_id uuid not null references market.categories(id),
  primary key (listing_id, category_id)
);
create table market.price_lists (
  id uuid primary key default uuidv7(), listing_id uuid not null references market.listings(id),
  name text not null, currency text not null references core.currencies(code),
  version_no int not null, valid_from date not null, valid_until date,
  status text not null default 'borrador' check (status in ('borrador','vigente','reemplazada')),
  check (valid_until is null or valid_until >= valid_from),
  unique (listing_id, version_no), unique (id, listing_id),
  exclude using gist (listing_id with =, daterange(valid_from,valid_until,'[]') with &&) where (status='vigente')
);
create table market.offers (
  id uuid primary key default uuidv7(), price_list_id uuid not null,
  listing_id uuid not null references market.listings(id), variant_id uuid not null references market.catalog_variants(id),
  charge_basis text not null check (charge_basis in ('unidad','unidad_dia','servicio','peso')),
  unit_price numeric(20,6) not null check (unit_price >= 0),
  min_quantity numeric(18,4) not null default 1 check (min_quantity > 0),
  foreign key (price_list_id,listing_id) references market.price_lists(id,listing_id),
  unique (price_list_id, variant_id, charge_basis)
);
create table market.availability_slots (
  id uuid primary key default uuidv7(), listing_id uuid not null references market.listings(id),
  period tstzrange not null check (not isempty(period) and not lower_inf(period) and not upper_inf(period)),
  capacity numeric(18,4) not null check (capacity >= 0),
  committed numeric(18,4) not null default 0 check (committed between 0 and capacity),
  exclude using gist (listing_id with =, period with &&)
);
create table market.favorites (
  user_id uuid not null references core.users(id), listing_id uuid not null references market.listings(id),
  primary key (user_id, listing_id)
);

select core.register_table('market.categories', 'catalogo');
select core.register_table(t::regclass, 'publicable') from unnest(array[
  'market.seller_profiles','market.catalog_items','market.catalog_variants','market.listings',
  'market.listing_categories','market.price_lists','market.offers','market.availability_slots'
]) t;
select core.register_table('market.favorites', 'usuario');

create function core.market_seller_verified(seller uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from core.organizations where id=seller and status='verificada' and kind<>'plataforma')
$$;
alter function core.market_seller_verified(uuid) owner to agd_security;
revoke execute on function core.market_seller_verified(uuid) from public;
grant execute on function core.market_seller_verified(uuid) to agd_app;

do $$
declare t text;
begin
  foreach t in array array['seller_profiles','catalog_items','catalog_variants','listings','listing_categories',
    'price_lists','offers','availability_slots'] loop
    execute format('create policy empresa_publicable on market.%I as restrictive for select to agd_app using
      (organization_id=core.current_org() or core.access_mode()=''platform'' or core.market_seller_verified(organization_id))', t);
  end loop;
end $$;

alter table market.listings add check (is_public = (status='publicada'));
create index market_listings_public_search on market.listings using gin (search_text public.gin_trgm_ops) where is_public;
create index market_listings_public_id on market.listings (id desc) where is_public;
create index market_listings_moderation on market.listings (id desc) where status='en_moderacion';
create index market_price_lists_listing on market.price_lists (listing_id, valid_from desc);
create index market_offers_listing on market.offers (listing_id);
create index market_listing_categories_category on market.listing_categories (category_id, listing_id);

select set_config('app.mode','platform',true);
insert into market.categories (slug,name,engine,sort) values
  ('almacenaje','Almacenaje y custodia','agd',10),
  ('operaciones-de-almacen','Operaciones de almacén','wms',20),
  ('servicios-de-terminal','Servicios de terminal','tos',30),
  ('transporte','Transporte y distribución','externo',40),
  ('servicios-aduaneros','Servicios aduaneros','customs',50),
  ('cumplimiento-fiscal','Cumplimiento fiscal','fiscal',60),
  ('formacion','Formación','lms',70),
  ('otros-servicios','Otros servicios','externo',80);
