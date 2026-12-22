create or replace function core.owner_of(p_table regclass, p_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare o uuid;
begin
  if core.access_mode() <> 'tenant' or core.current_org() is null or core.current_user_id() is null
     or p_table not in ('core.recintos'::regclass, 'core.org_authorizations'::regclass,
       'docs.documents'::regclass, 'docs.document_versions'::regclass, 'ops.incident_reports'::regclass) then
    return null;
  end if;
  execute format('select organization_id from %s where id = $1', p_table::text) into o using p_id;
  return o;
end $$;

revoke execute on function core.owner_of(regclass, uuid) from public;
grant execute on function core.owner_of(regclass, uuid) to agd_app;

create index outbox_cross_access_session
  on ops.outbox_events (aggregate_id, created_at)
  where name = 'identity.cross_access.detected';
