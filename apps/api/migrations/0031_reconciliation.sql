create table ops.reconciliation_items (
 id uuid primary key default uuidv7(),
 organization_id uuid not null references core.organizations(id),recinto_id uuid references core.recintos(id),
 kind text not null check(kind in ('wms_agd','tos_agd','agd_erp','market_erp','fiscal_erp','bitacora')),
 entity_type text not null,entity_id uuid not null,reference text not null,expected text not null,found text not null,
 detected_at timestamptz not null default now(),last_seen timestamptz not null default now(),
 status text not null default 'abierta' check(status in ('abierta','explicada','corregida')),
 explanation text,resolved_by uuid references core.users(id),explained_at timestamptz,corrected_at timestamptz,
 check ((status='corregida')=(corrected_at is not null)),
 check(status<>'explicada' or (length(trim(explanation))>0 and explanation is not null and resolved_by is not null and explained_at is not null))
);
select core.register_table('ops.reconciliation_items','propia');
drop policy borrar on ops.reconciliation_items;
create unique index reconciliation_active on ops.reconciliation_items(organization_id,kind,entity_id,reference) where status<>'corregida';
create index reconciliation_history on ops.reconciliation_items(organization_id,recinto_id,detected_at desc);
create table ops.reconciliation_checks (
 id uuid primary key default uuidv7(),organization_id uuid not null references core.organizations(id),
 kind text not null,checked_at timestamptz not null default now(),unique(organization_id,kind)
);
select core.register_table('ops.reconciliation_checks','propia');
