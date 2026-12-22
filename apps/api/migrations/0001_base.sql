create extension if not exists btree_gist;
create schema core;   create schema market; create schema agd;  create schema tos;
create schema wms;    create schema customs; create schema fiscal; create schema lms;
create schema erp;    create schema docs;   create schema ops;

grant usage on schema core, market, agd, tos, wms, customs, fiscal, lms, erp, docs, ops to agd_app, agd_security;
grant create on schema core, ops, wms, erp, lms to agd_security;   -- exigido para ser dueño de sus funciones

create function core.current_org() returns uuid language sql stable
  as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;
create function core.current_user_id() returns uuid language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
-- public | auth | tenant | platform | worker
create function core.access_mode() returns text language sql stable
  as $$ select coalesce(nullif(current_setting('app.mode', true), ''), 'public') $$;

-- Solo vale la concesión que otorgó la dueña del registro (p_owner)
create function core.has_grant(p_type text, p_id uuid, p_scope text, p_owner uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from core.access_grants g
    where g.grantee_org_id = core.current_org() and g.organization_id = p_owner
      and g.resource_type = p_type and g.resource_id = p_id
      and g.revoked_at is null and now() >= g.valid_from and now() < g.valid_until
      and (p_scope = 'read' or g.scope = 'write'));
end $$;

create function core.register_table(
  p_table regclass, p_class text, p_root_type text default null, p_root_col text default 'id')
returns void language plpgsql as $$
declare
  t text := p_table::text;
  own constant text := 'organization_id = core.current_org()';
  shared constant text := '(organization_id = core.current_org() or counterparty_org_id = core.current_org())';
  r text; i text; w text;
begin
  execute format('alter table %s
    add column if not exists created_at timestamptz not null default now(),
    add column if not exists created_by uuid,
    add column if not exists updated_at timestamptz not null default now(),
    add column if not exists row_version integer not null default 1', t);
  if p_class in ('propia','bilateral','compartida','delegada','publicable') then
    execute format('alter table %s add column if not exists organization_id uuid not null references core.organizations(id)', t);
    execute format('create index on %s (organization_id)', t);
  end if;
  if p_class in ('bilateral','compartida','delegada') then
    execute format('alter table %s add column if not exists counterparty_org_id uuid references core.organizations(id)', t);
    execute format('create index on %s (counterparty_org_id)', t);
  end if;
  if p_class = 'publicable' then
    execute format('alter table %s add column if not exists is_public boolean not null default false', t);
  end if;
  case p_class
    when 'catalogo'   then r := 'true'; w := 'core.access_mode() = ''platform'''; i := w;
    when 'propia'     then r := own;  w := own;  i := own;
    when 'bilateral'  then r := shared; w := own;  i := own;
    when 'compartida' then r := shared; w := shared; i := shared;
    when 'delegada'   then
      r := shared || format(' or core.has_grant(%L, %I, ''read'', organization_id)', p_root_type, p_root_col);
      w := own || format(' or core.has_grant(%L, %I, ''write'', organization_id)', p_root_type, p_root_col); i := w;
    when 'publicable' then
      r := 'is_public or ' || own || ' or core.access_mode() = ''platform''';
      w := own || ' or core.access_mode() = ''platform'''; i := w;
    when 'usuario'    then
      r := 'user_id = core.current_user_id() or core.access_mode() in (''auth'',''worker'')'; w := r; i := r;
    when 'interna'    then r := 'core.access_mode() in (''worker'',''platform'')'; w := r; i := 'true';
    when 'auditoria'  then
      r := 'organization_id = core.current_org() or core.access_mode() = ''platform'''; w := 'false'; i := 'true';
    else raise exception 'clase de acceso desconocida: %', p_class;
  end case;
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format('create policy leer on %s for select to agd_app using (%s)', t, r);
  execute format('create policy crear on %s for insert to agd_app with check (%s)', t, i);
  execute format('create policy cambiar on %s for update to agd_app using (%s) with check (%s)', t, w, w);
  execute format('create policy borrar on %s for delete to agd_app using (%s)', t, w);
  execute format('grant select, insert, update, delete on %s to agd_app', t);
  execute format('grant select on %s to agd_security', t);
end $$;

-- Dice a la API de quién es un registro que la petición no puede ver. Solo sirve para anotar el intento; nunca se devuelve
create function core.owner_of(p_table regclass, p_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare o uuid;
begin
  execute format('select organization_id from %s where id = $1', p_table::text) into o using p_id;
  return o;
end $$;
alter function core.owner_of(regclass, uuid) owner to agd_security;

create function core.reject_change() returns trigger language plpgsql as $$
begin raise exception 'registro inalterable: %.%', tg_table_schema, tg_table_name using errcode = '23514'; end $$;
create function core.make_append_only(p_table regclass) returns void language plpgsql as $$
begin
  execute format('create trigger inalterable before update or delete on %s
                  for each row execute function core.reject_change()', p_table::text);
end $$;
