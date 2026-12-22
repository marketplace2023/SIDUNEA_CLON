create table fiscal.tax_rule_versions (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  code text not null, version_no int not null, name text not null,
  concept text not null check (concept in ('arancel','tasa','iva','retencion_iva','retencion_islr','igtf','otro')),
  base_formula text not null check (base_formula in ('cif','cif_mas_arancel','cif_mas_arancel_y_tasa','monto_gravado','monto_retenido','fijo')),
  rate numeric(9,6), fixed_amount numeric(18,2), currency text references core.currencies(code), applies_to jsonb not null default '{}',
  legal_source text not null, valid_from date not null, valid_until date, drafted_by uuid not null, approved_by uuid,
  status text not null default 'borrador' check (status in ('borrador','vigente','reemplazada')), unique (organization_id, code, version_no),
  check ((base_formula = 'fijo') = (fixed_amount is not null and rate is null)),
  check (status = 'borrador' or (approved_by is not null and approved_by <> drafted_by)),
  exclude using gist (organization_id with =, code with =, daterange(valid_from, valid_until, '[]') with &&) where (status = 'vigente'),
  check(valid_until is null or valid_until>=valid_from),check(length(trim(legal_source))>0),
check((base_formula='fijo' and fixed_amount>=0 and currency is not null) or (base_formula<>'fijo' and rate is not null and rate>=0 and fixed_amount is null)));
select core.register_table('fiscal.tax_rule_versions','publicable');
drop policy borrar on fiscal.tax_rule_versions;
create table fiscal.liquidation_runs (               
  id uuid primary key default uuidv7(), code text not null, case_id uuid not null references customs.customs_cases(id),
  declaration_id uuid not null references customs.customs_declaration_refs(id), currency text not null references core.currencies(code),
  calculated_on date not null, cif numeric(18,2) not null, total numeric(18,2) not null, input_hash char(64) not null,
  status text not null default 'calculada' check (status in ('calculada','revisada','observada','reemplazada')),
  calculated_by uuid not null, reviewed_by uuid, check (reviewed_by is null or reviewed_by <> calculated_by),
  unique(case_id,input_hash));
select core.register_table('fiscal.liquidation_runs','delegada','customs_case','case_id');
drop policy borrar on fiscal.liquidation_runs;
create policy fiscal_scope on fiscal.liquidation_runs as restrictive for select to agd_app using (organization_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create table fiscal.liquidation_lines (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  run_id uuid not null references fiscal.liquidation_runs(id), rule_id uuid not null references fiscal.tax_rule_versions(id),
  sequence int not null, base_amount numeric(18,2) not null, rate numeric(9,6), amount numeric(18,2) not null, unique (run_id, sequence));
select core.register_table('fiscal.liquidation_lines','delegada','customs_case','case_id');
drop policy borrar on fiscal.liquidation_lines;
create policy fiscal_scope on fiscal.liquidation_lines as restrictive for select to agd_app using (organization_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create table fiscal.obligations (
  id uuid primary key default uuidv7(), code text not null, concept text not null, period daterange not null, due_on date not null,
  status text not null default 'pendiente' check (status in ('pendiente','documentada','cerrada','vencida')), owner_id uuid references core.users(id),
  reminded_at timestamptz,closed_by uuid);
select core.register_table('fiscal.obligations','propia');
drop policy borrar on fiscal.obligations;
create table fiscal.fiscal_evidence (
  id uuid primary key default uuidv7(), case_id uuid references customs.customs_cases(id), obligation_id uuid references fiscal.obligations(id),
  kind text not null check (kind in ('liquidacion_oficial','comprobante_tributo','acuse','retencion','factura_fiscal','otro')),
  official_reference text not null, amount numeric(18,2), currency text references core.currencies(code), issued_on date not null,
  document_id uuid not null references docs.documents(id), recorded_by uuid not null, reviewed_by uuid,
  status text not null default 'pendiente' check (status in ('pendiente','conforme','observada','revocada')),
  check (reviewed_by is null or reviewed_by <> recorded_by),
  version_id uuid not null references docs.document_versions(id), review_note text, revoked_by uuid, check(num_nonnulls(case_id,obligation_id)=1), check((amount is null)=(currency is null)),check(amount is null or amount>0));
select core.register_table('fiscal.fiscal_evidence','delegada','customs_case','case_id');
drop policy borrar on fiscal.fiscal_evidence;
create policy fiscal_scope on fiscal.fiscal_evidence as restrictive for select to agd_app using (organization_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create table fiscal.tax_payment_links (              
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  assessment_id uuid not null references fiscal.fiscal_evidence(id), payment_evidence_id uuid not null references fiscal.fiscal_evidence(id),
  amount numeric(18,2) not null check (amount > 0), unique (assessment_id, payment_evidence_id), check (assessment_id <> payment_evidence_id));
select core.register_table('fiscal.tax_payment_links','delegada','customs_case','case_id');
drop policy borrar on fiscal.tax_payment_links;
create policy fiscal_scope on fiscal.tax_payment_links as restrictive for select to agd_app using (organization_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create table fiscal.exemptions (
id uuid primary key default uuidv7(), case_id uuid not null unique references customs.customs_cases(id), justification text not null, reviewed_by uuid not null);
select core.register_table('fiscal.exemptions','delegada','customs_case','case_id');
drop policy borrar on fiscal.exemptions;
create policy fiscal_scope on fiscal.exemptions as restrictive for select to agd_app using (organization_id=core.current_org() or exists(select 1 from customs.customs_cases c where c.id=case_id));
create table fiscal.authority_requests (             
  id uuid primary key default uuidv7(), reference text not null, received_on date not null, due_on date not null, subject text not null,
  document_id uuid not null references docs.documents(id), response_document_id uuid references docs.documents(id),
  status text not null default 'recibido' check (status in ('recibido','en_respuesta','respondido','cerrado')),
  response_version_id uuid references docs.document_versions(id),check(due_on>=received_on),check(status<>'cerrado' or response_document_id is not null));
select core.register_table('fiscal.authority_requests','propia');
drop policy borrar on fiscal.authority_requests;
create unique index fiscal_reference_uq on fiscal.fiscal_evidence(organization_id,kind,official_reference) where status<>'revocada';
create unique index fiscal_payment_once on fiscal.tax_payment_links(payment_evidence_id);
create unique index fiscal_obligation_code on fiscal.obligations(organization_id,code);
create unique index fiscal_authority_ref on fiscal.authority_requests(organization_id,reference);
create index fiscal_evidence_case on fiscal.fiscal_evidence(case_id,kind);
create index fiscal_evidence_version on fiscal.fiscal_evidence(version_id);
create index fiscal_payment_target on fiscal.tax_payment_links(assessment_id);
create index fiscal_due on fiscal.obligations(organization_id,due_on) where status='pendiente';
create function core.fiscal_reference_shared(eid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from fiscal.fiscal_evidence a join fiscal.fiscal_evidence b on a.kind=b.kind and a.official_reference=b.official_reference
 where a.id=eid and a.organization_id=core.current_org() and b.organization_id<>a.organization_id and b.status<>'revocada')
$$;
alter function core.fiscal_reference_shared(uuid) owner to agd_security;

create view fiscal.evidence_state with (security_invoker=true) as
select e.*,case when e.status in ('pendiente','conforme') and not coalesce(v.status='aprobado' and d.current_version_id=v.id
and (now() at time zone 'America/Caracas')::date between coalesce(v.valid_from,'-infinity') and coalesce(v.valid_until,'infinity'),false)
then 'revocada' else e.status end as effective_status
from fiscal.fiscal_evidence e left join docs.document_versions v on v.id=e.version_id left join docs.documents d on d.id=e.document_id;
grant select on fiscal.evidence_state to agd_app;
alter table fiscal.liquidation_runs add column review_note text;
alter table fiscal.authority_requests add column version_id uuid not null references docs.document_versions(id);
create unique index fiscal_receipt_version on fiscal.fiscal_evidence(organization_id,version_id) where status<>'revocada';
create view fiscal.assessment_coverage with (security_invoker=true) as
select a.id,a.case_id,a.amount,a.effective_status,
 coalesce(sum(l.amount) filter(where p.effective_status='conforme' and p.currency=a.currency),0)::numeric(18,2) as covered
from fiscal.evidence_state a left join fiscal.tax_payment_links l on l.assessment_id=a.id and l.case_id=a.case_id
left join fiscal.evidence_state p on p.id=l.payment_evidence_id and p.case_id=a.case_id
where a.kind='liquidacion_oficial' and not (a.status='revocada' and exists(
 select 1 from fiscal.fiscal_evidence newer where newer.case_id=a.case_id and newer.kind=a.kind and newer.official_reference=a.official_reference and newer.id>a.id))
group by a.id,a.case_id,a.amount,a.effective_status;
create view fiscal.case_condition with (security_invoker=true) as
select c.id,c.organization_id,c.recinto_id,c.code,e.justification,
case when count(a.id)=0 then case when e.id is null then 'desconocido' else 'no_aplica' end
when bool_and(a.effective_status='conforme' and a.covered>=a.amount) then 'cumple' else 'no_cumple' end as condition
from customs.customs_cases c left join fiscal.assessment_coverage a on a.case_id=c.id
left join fiscal.exemptions e on e.case_id=c.id group by c.id,e.id;
grant select on fiscal.assessment_coverage,fiscal.case_condition to agd_app;

create function fiscal.refresh_obligation(oid_value uuid) returns void language sql as $$
 update fiscal.obligations o set status=case when exists(
   select 1 from fiscal.evidence_state e where e.obligation_id=o.id and e.effective_status='conforme'
 ) then case when o.status='cerrada' then 'cerrada' else 'documentada' end
 when o.due_on<(now() at time zone 'America/Caracas')::date then 'vencida' else 'pendiente' end,
 updated_at=now(),row_version=row_version+1 where o.id=oid_value and o.organization_id=core.current_org()
$$;
