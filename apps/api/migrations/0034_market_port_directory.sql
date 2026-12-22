-- Maintained by the database owner with confirmed port assignments.
create table core.port_facilities (
  facility_id uuid primary key references core.recintos(id) on delete cascade,
  terminal_id uuid not null references core.recintos(id) on delete cascade,
  check (facility_id <> terminal_id)
);
grant select on core.port_facilities to agd_security;

create view core.market_facility_directory with (security_barrier = true) as
  select distinct r.id, r.name, r.kind,
    case when r.kind='terminal' then r.id else t.id end as port_id,
    case when r.kind='terminal' then r.name else t.name end as port_name
  from market.listings l
  join market.seller_profiles s on s.organization_id=l.organization_id and s.is_public
  join core.recintos r on r.id=l.recinto_id and r.organization_id=l.organization_id and r.active
  join core.organizations o on o.id=r.organization_id and o.status='verificada'
  left join core.port_facilities f on f.facility_id=r.id
  left join (core.recintos t join core.organizations p on p.id=t.organization_id and p.status='verificada')
    on t.id=f.terminal_id and t.kind='terminal' and t.active
  where l.is_public;
alter view core.market_facility_directory owner to agd_security;
grant select on core.market_facility_directory to agd_app;
