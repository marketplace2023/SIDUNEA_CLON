create table customs.regime_rule_versions (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  regime_code text not null, name text not null, version_no int not null,
  direction text not null check (direction in ('importacion','exportacion','transito','suspensivo')), legal_source text not null,
  valid_from date not null, valid_until date, status text not null default 'borrador' check (status in ('borrador','vigente','reemplazada')),
  drafted_by uuid not null, approved_by uuid, unique (organization_id, regime_code, version_no),
  check (approved_by <> drafted_by), check (status = 'borrador' or approved_by is not null));
select core.register_table('customs.regime_rule_versions','publicable');
drop policy borrar on customs.regime_rule_versions;

create table customs.regime_requirements (
  id uuid primary key default uuidv7(), regime_rule_id uuid not null references customs.regime_rule_versions(id),
  document_type_code text not null references docs.document_types(code), is_critical boolean not null,
  needed_for text not null check (needed_for in ('declaracion','liberacion','cierre')), condition jsonb,
  unique (regime_rule_id, document_type_code, needed_for));
select core.register_table('customs.regime_requirements','publicable');
drop policy borrar on customs.regime_requirements;

create table customs.permit_requirements (           
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  code text not null, version_no int not null, tariff_prefix text not null,
  regime_code text, document_type_code text not null references docs.document_types(code), legal_source text not null,
  valid_from date not null, valid_until date, approved_by uuid, unique (organization_id, code, version_no),
  drafted_by uuid not null, check(approved_by<>drafted_by));
select core.register_table('customs.permit_requirements','publicable');
drop policy borrar on customs.permit_requirements;

create table customs.case_requirements (             
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  document_type_code text not null references docs.document_types(code), origin text not null check (origin in ('regimen','permiso','manual')),
  is_critical boolean not null, needed_for text not null, document_id uuid references docs.documents(id),
  status text not null default 'pendiente' check (status in ('pendiente','cargado','conforme','observado','vencido','no_aplica')),
  waiver_reason text, waiver_requested_by uuid, waived_by uuid, check (waived_by <> waiver_requested_by),
  check (status <> 'no_aplica' or num_nulls(waiver_reason, waiver_requested_by, waived_by) = 0),
  unique (case_id, document_type_code, needed_for),
  version_id uuid references docs.document_versions(id), permit_id uuid references customs.permit_requirements(id));
select core.register_table('customs.case_requirements','delegada','customs_case','case_id');
drop policy borrar on customs.case_requirements;

create table customs.manifests (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), number text not null, version_no int not null,
  voyage text not null, issued_on date not null, carrier_name text not null, vessel_name text not null, flag char(2) not null,
  master_name text, port_of_origin char(5) not null, port_of_destination char(5) not null, eta timestamptz, etd timestamptz,
  declared_packages numeric(18,4) not null, gross_weight_kg numeric(18,4) not null, document_id uuid references docs.documents(id),
  remarks text, review_status text not null default 'recibido', unique (case_id, number, version_no),
  unique(id,case_id));
select core.register_table('customs.manifests','delegada','customs_case','case_id');
drop policy borrar on customs.manifests;

create table customs.customs_declaration_refs (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), code text not null, version_no int not null default 1,
  invoice_number text, origin_country char(2), provenance_country char(2), currency text not null references core.currencies(code),
  fob numeric(18,2) not null default 0, freight numeric(18,2) not null default 0, insurance numeric(18,2) not null default 0,
  cif numeric(18,2) generated always as (fob + freight + insurance) stored, 
  official_number text, official_document_id uuid references docs.documents(id),
  status text not null default 'borrador' check (status in ('borrador','en_revision','revisado_interno','observado','reemplazado')),
  prepared_by uuid not null, reviewed_by uuid, check (reviewed_by is null or reviewed_by <> prepared_by),
  check (official_number is null or official_document_id is not null),
  unique(case_id,code,version_no));
select core.register_table('customs.customs_declaration_refs','delegada','customs_case','case_id');
drop policy borrar on customs.customs_declaration_refs;

create table customs.declaration_lines (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  declaration_id uuid not null references customs.customs_declaration_refs(id), line_no int not null,
  description text not null, quantity numeric(18,4) not null, uom_code text not null references core.uom(code), weight_kg numeric(18,4) not null,
  tariff_code text, tariff_proposed_by uuid, tariff_reviewed_by uuid,        
  fob numeric(18,2) not null, freight numeric(18,2) not null, insurance numeric(18,2) not null, unique (declaration_id, line_no));
select core.register_table('customs.declaration_lines','delegada','customs_case','case_id');
drop policy borrar on customs.declaration_lines;

create table customs.official_status_events (        
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  kind text not null check (kind in ('acuse','canal','reconocimiento','liquidacion','levante','retencion','levantamiento_retencion','otro')),
  channel text check (channel in ('verde','azul','amarillo','rojo')), official_reference text not null,
  occurred_at timestamptz not null, document_id uuid not null references docs.documents(id),
  recorded_by uuid not null, reviewed_by uuid, reviewed_at timestamptz,
  check ((kind = 'canal') = (channel is not null)), check (reviewed_by is null or reviewed_by <> recorded_by),
  version_id uuid not null references docs.document_versions(id), status text not null default 'pendiente', unique(case_id,kind,official_reference));
select core.register_table('customs.official_status_events','delegada','customs_case','case_id');
drop policy borrar on customs.official_status_events;

create table customs.clearance_evidence (            
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  status_event_id uuid not null references customs.official_status_events(id), bl_id uuid references customs.bills_of_lading(id),
  quantity numeric(18,4) not null check (quantity > 0), uom_code text not null references core.uom(code),
  valid_until timestamptz, status text not null default 'pendiente' check (status in ('pendiente','vigente','vencida','revocada')), reason text,
  unique(status_event_id), foreign key(bl_id,case_id) references customs.bills_of_lading(id,case_id));
select core.register_table('customs.clearance_evidence','delegada','customs_case','case_id');
drop policy borrar on customs.clearance_evidence;

create table customs.clearance_usages (              
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  clearance_id uuid not null references customs.clearance_evidence(id), release_line_id uuid not null,
  quantity numeric(18,4) not null check (quantity > 0), reversed_at timestamptz, unique (clearance_id, release_line_id));
select core.register_table('customs.clearance_usages','delegada','customs_case','case_id');
drop policy borrar on customs.clearance_usages;

create table customs.customs_holds (                 
  id uuid primary key default uuidv7(), case_id uuid references customs.customs_cases(id), custody_id uuid references agd.custody_records(id),
  origin text not null check (origin in ('oficial','interna','juridica')), reason text not null, quantity numeric(18,4),
  document_id uuid references docs.documents(id), placed_by uuid not null, placed_at timestamptz not null default now(),
  lifted_by uuid, lifted_at timestamptz, lift_document_id uuid references docs.documents(id),
  check (lifted_at is null or (lifted_by is not null and lifted_by <> placed_by)),
  check (origin <> 'oficial' or document_id is not null),
  check (num_nonnulls(case_id, custody_id) = 1),
  check (lifted_at is null or origin <> 'oficial' or lift_document_id is not null),
  version_id uuid references docs.document_versions(id), lift_version_id uuid references docs.document_versions(id));
select core.register_table('customs.customs_holds','delegada','customs_case','case_id');
drop policy borrar on customs.customs_holds;

create table customs.case_discrepancies (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), kind text not null
    check (kind in ('mbl_hbl','manifiesto_bl','bl_recepcion','peso','valor','identidad')), expected text not null, found text not null,
  status text not null default 'abierta' check (status in ('abierta','conciliada','aceptada')), resolution text, resolved_by uuid,
  resource_id uuid not null, constraint distinct_difference unique(case_id,kind,resource_id,expected,found));
select core.register_table('customs.case_discrepancies','delegada','customs_case','case_id');
drop policy borrar on customs.case_discrepancies;

alter table customs.customs_cases add column regime_rule_id uuid references customs.regime_rule_versions(id);
alter table customs.bills_of_lading drop constraint bills_of_lading_kind_check,
 add column manifest_id uuid, add column parent_id uuid,
 add foreign key(manifest_id,case_id) references customs.manifests(id,case_id),
 add foreign key(parent_id,case_id) references customs.bills_of_lading(id,case_id),
 add check ((kind='MBL' and manifest_id is not null and parent_id is null) or (kind='HBL' and manifest_id is null));
create index active_case_hold on customs.customs_holds(case_id) where lifted_at is null;
create index active_custody_hold on customs.customs_holds(custody_id) where lifted_at is null;
create unique index current_declaration on customs.customs_declaration_refs(case_id,code) where status<>'reemplazado';
create unique index clearance_line on customs.clearance_usages(release_line_id) where reversed_at is null;
alter table customs.clearance_usages add check(quantity>0);
alter table customs.customs_holds add check(quantity is null or quantity>0);
create index customs_bl_parent on customs.bills_of_lading(parent_id);
create index customs_bl_manifest on customs.bills_of_lading(manifest_id);
create index customs_hold_document on customs.official_status_events(version_id);
create index customs_required_document on customs.case_requirements(version_id);
create or replace function core.agent_custody(cid uuid) returns table(id uuid,code text,reference text,uom text,balance text)
language sql stable security definer set search_path='' as $$
 select k.id,k.code,l.bl_reference,k.uom_code,(k.received_qty+k.adjusted_qty-k.released_qty)::text
 from customs.customs_cases c join customs.mandates m on m.id=c.mandate_id
 join agd.custody_records k on k.contract_id=c.contract_id and k.organization_id=c.organization_id
 and k.counterparty_org_id=c.counterparty_org_id join agd.inbound_lines l on l.id=k.inbound_line_id
 where c.id=cid and m.agent_org_id=core.current_org() and 'editar'=any(m.powers)
 and core.has_grant('customs_case',c.id,'read',c.organization_id) and core.mandate_active(m.id)
 and exists(select 1 from customs.bills_of_lading h where h.case_id=c.id and h.kind='HBL' and h.number=upper(trim(l.bl_reference)) and h.uom_code=k.uom_code)
$$;
alter function core.agent_custody(uuid) owner to agd_security;
create table customs.case_history(
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 action text not null, resource_id uuid not null
);
select core.register_table('customs.case_history','delegada','customs_case','case_id');
select core.make_append_only('customs.case_history');
create policy active_history on customs.case_history as restrictive for select to agd_app
 using(exists(select 1 from customs.customs_cases c where c.id=case_id));

create view customs.transport_differences with (security_invoker=true) as
select m.case_id,m.id as resource_id,'mbl_hbl' as kind,m.packages::text as expected,coalesce(sum(h.packages),0)::text as found
from customs.bills_of_lading m left join customs.bills_of_lading h on h.parent_id=m.id where m.kind='MBL'
group by m.id having m.packages<>coalesce(sum(h.packages),0)
union all
select a.case_id,a.id,'manifiesto_bl',a.declared_packages||' / '||a.gross_weight_kg,coalesce(sum(b.packages),0)||' / '||coalesce(sum(b.gross_weight_kg),0)
from customs.manifests a left join customs.bills_of_lading b on b.manifest_id=a.id and b.kind='MBL'
group by a.id having a.declared_packages<>coalesce(sum(b.packages),0) or a.gross_weight_kg<>coalesce(sum(b.gross_weight_kg),0)
union all
select h.case_id,h.id,'bl_recepcion',h.packages::text,sum(k.received_qty)::text
from customs.bills_of_lading h join customs.custody_dossiers l on l.bl_id=h.id and l.status='vigente'
join agd.custody_records k on k.id=l.custody_id group by h.id having h.packages<>sum(k.received_qty);
grant select on customs.transport_differences to agd_app;

create function customs.reconcile_case(cid uuid) returns void language plpgsql as $$
declare a customs.customs_cases%rowtype; blocked boolean;
begin
 select * into strict a from customs.customs_cases where id=cid and organization_id=core.current_org() for update;
 if a.status='cerrado' then return; end if;
 update customs.case_discrepancies x set status='conciliada',updated_at=now()
 where x.case_id=cid and x.status='abierta' and not exists(select 1 from customs.transport_differences t
 where t.case_id=cid and t.resource_id=x.resource_id and t.expected=x.expected and t.found=x.found);
 insert into customs.case_discrepancies(organization_id,counterparty_org_id,case_id,resource_id,kind,expected,found)
 select a.organization_id,a.counterparty_org_id,cid,resource_id,kind,expected,t.found from customs.transport_differences t where case_id=cid
 on conflict on constraint distinct_difference do update set status='abierta' where case_discrepancies.status='conciliada';
 blocked:=exists(select 1 from customs.case_discrepancies where case_id=cid and status='abierta')
 or exists(select 1 from customs.customs_holds h where h.lifted_at is null and (h.case_id=cid or h.custody_id in
 (select custody_id from customs.custody_dossiers where case_id=cid and status='vigente')))
 or exists(select 1 from customs.customs_declaration_refs where case_id=cid and status='observado')
 or exists(select 1 from customs.official_status_events e where e.case_id=cid and e.status='observado' and not exists(
 select 1 from customs.official_status_events newer where newer.case_id=cid and newer.kind=e.kind and newer.id>e.id and newer.status='conforme'));
 update customs.customs_cases set status=case when blocked then 'observado' when regime_rule_id is null then 'no_iniciado'
 when status='aprobado' then 'aprobado' else 'en_tramite' end,updated_at=now(),row_version=row_version+1 where id=cid;
end $$;
create function customs.reconcile_link() returns trigger language plpgsql as $$
begin
 if new.case_id is null then
  perform customs.reconcile_case(case_id) from customs.custody_dossiers where custody_id=new.custody_id and status='vigente';
 else perform customs.reconcile_case(new.case_id); end if;
 return null;
end $$;
create trigger dossier_changed after update of status on customs.custody_dossiers for each row execute function customs.reconcile_link();
create trigger custody_hold_changed after insert or update of lifted_at on customs.customs_holds for each row when (new.custody_id is not null) execute function customs.reconcile_link();
create policy active_case on customs.case_requirements as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.manifests as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.customs_declaration_refs as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.declaration_lines as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.official_status_events as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.clearance_evidence as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.clearance_usages as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.customs_holds as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy active_case on customs.case_discrepancies as restrictive for select to agd_app using (organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));

