-- infra/postgres/01-roles.sql
do $$
declare r text;
begin
  foreach r in array array[
    'agd_owner login', 'agd_app nologin',           -- dueño de las tablas; privilegios de la aplicación
    'agd_security nologin bypassrls',               -- dueño de las pocas funciones que miran entre empresas
    'agd_api login', 'agd_worker login'] loop
    if not exists (select 1 from pg_roles where rolname = split_part(r, ' ', 1)) then execute 'create role ' || r; end if;
  end loop;
end $$;
grant agd_app to agd_api, agd_worker, agd_owner;
grant agd_security to agd_owner;
alter role agd_api set transaction_timeout = '30s';
alter role agd_worker set transaction_timeout = '240s';
