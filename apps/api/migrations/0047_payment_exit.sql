-- Pago del boletín (CODA), pase de salida interno (CUSRES), pesaje y escaneo (CINI) y control del Resguardo (arts. 74 a 79).
-- Sustituye al levante manual, a la liquidación y al comprobante por expediente, a la exención manual y al cotejo del vigilante.
do $$ begin
 if exists(select from customs.clearance_evidence) or exists(select from customs.official_status_events where kind='levante')
 or exists(select from fiscal.fiscal_evidence where case_id is not null) or exists(select from fiscal.exemptions)
 or exists(select from agd.release_waivers where condition='F') then
  raise exception 'Hay levantes, comprobantes o exenciones manuales. Respáldalos y trasládalos antes de aplicar esta migración.';
 end if;
end $$;
drop table customs.clearance_usages;
drop table customs.clearance_evidence;
alter table customs.official_status_events drop constraint official_status_events_kind_check, add constraint official_status_events_kind_check check(kind='otro');
alter table agd.release_waivers drop constraint release_waivers_condition_check, add constraint release_waivers_condition_check check(condition in ('P','V'));

-- La evidencia fiscal queda solo para las obligaciones propias del AGD.
drop view fiscal.case_condition;
drop view fiscal.assessment_coverage;
drop table fiscal.tax_payment_links;
drop table fiscal.exemptions;
drop view fiscal.evidence_state;
drop policy fiscal_scope on fiscal.fiscal_evidence;
drop policy leer on fiscal.fiscal_evidence;
drop policy crear on fiscal.fiscal_evidence;
drop policy cambiar on fiscal.fiscal_evidence;
alter table fiscal.fiscal_evidence drop column case_id, drop column counterparty_org_id, alter column obligation_id set not null,
 drop constraint fiscal_evidence_kind_check, add constraint fiscal_evidence_kind_check check(kind in ('comprobante_tributo','acuse'));
create policy leer on fiscal.fiscal_evidence for select to agd_app using(organization_id=core.current_org());
create policy crear on fiscal.fiscal_evidence for insert to agd_app with check(organization_id=core.current_org());
create policy cambiar on fiscal.fiscal_evidence for update to agd_app using(organization_id=core.current_org()) with check(organization_id=core.current_org());
create view fiscal.evidence_state with (security_invoker=true) as
select e.*,case when e.status in ('pendiente','conforme') and not coalesce(v.status='aprobado' and d.current_version_id=v.id
and (now() at time zone 'America/Caracas')::date between coalesce(v.valid_from,'-infinity') and coalesce(v.valid_until,'infinity'),false)
then 'revocada' else e.status end as effective_status
from fiscal.fiscal_evidence e left join docs.document_versions v on v.id=e.version_id left join docs.documents d on d.id=e.document_id;
grant select on fiscal.evidence_state to agd_app;

alter table customs.registry_counters drop constraint registry_counters_kind_check, add constraint registry_counters_kind_check check(kind in ('M','A','C','R','AR','MU','L','S'));
-- Tasa aprobada más reciente entre dos monedas, o null si no hay ninguna.
create function core.rate_on(source text, target text, day date) returns numeric language sql stable as $$
 select case when source=target then 1 else (select case when from_currency=source then rate else 1/rate end from core.exchange_rates
  where approved_by is not null and valid_on<=day and (from_currency,to_currency) in ((source,target),(target,source)) order by valid_on desc limit 1) end
$$;

-- El banco receptor imprime un código de seguridad en el boletín (art. 72). Otra persona lo confirma contra CODA.
create table customs.duty_payments (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 bulletin_id uuid not null references fiscal.liquidation_bulletins(id),
 bank text not null, operation text not null, security_code text not null, paid_on date not null,
 amount numeric(18,2) not null check(amount>0), currency text not null references core.currencies(code),
 exchange_rate numeric not null check(exchange_rate>0), equivalent numeric(18,2) not null,
 official_number text, document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id),
 status text not null default 'por_confirmar' check(status in ('por_confirmar','confirmado','rechazado')),
 recorded_by uuid not null, reviewed_by uuid, reviewed_at timestamptz, review_note text,
 check(reviewed_by<>recorded_by), check((status='por_confirmar')=(reviewed_by is null)), check((reviewed_by is null)=(reviewed_at is null)),
 check(status<>'rechazado' or review_note is not null));
select core.register_table('customs.duty_payments','delegada','customs_case','case_id');
create index duty_payment_case on customs.duty_payments(case_id);
create index duty_payment_version on customs.duty_payments(version_id);
create unique index duty_payment_live on customs.duty_payments(bulletin_id) where status<>'rechazado';
create unique index duty_payment_code on customs.duty_payments(organization_id,bank,security_code) where status<>'rechazado';
create function core.payment_shared(pid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from customs.duty_payments a join customs.duty_payments b on b.bank=a.bank and b.security_code=a.security_code
 where a.id=pid and a.organization_id=core.current_org() and b.organization_id<>a.organization_id and b.status<>'rechazado')
$$;
alter function core.payment_shared(uuid) owner to agd_security;

create table customs.exit_passes (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null unique references customs.declarations(id), bl_id uuid not null references customs.bills_of_lading(id),
 number text not null unique, quantity numeric(18,4) not null check(quantity>0), uom_code text not null references core.uom(code),
 official_number text, official_document_id uuid references docs.documents(id), check((official_number is null)=(official_document_id is null)));
select core.register_table('customs.exit_passes','delegada','customs_case','case_id');
create index exit_pass_case on customs.exit_passes(case_id);
create index exit_pass_bill on customs.exit_passes(bl_id);
create table customs.exit_pass_usages (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 pass_id uuid not null references customs.exit_passes(id), release_line_id uuid not null references agd.release_lines(id),
 quantity numeric(18,4) not null check(quantity>0), reversed_at timestamptz, unique(pass_id,release_line_id));
select core.register_table('customs.exit_pass_usages','delegada','customs_case','case_id');
create unique index exit_pass_line on customs.exit_pass_usages(release_line_id) where reversed_at is null;

create function customs.guard_payment() returns trigger language plpgsql as $$
declare open_fields text[] := array['status','reviewed_by','reviewed_at','review_note','updated_at','row_version'];
begin
 if tg_op='UPDATE' and old.status<>'rechazado' and new.status<>'por_confirmar' and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields then return new; end if;
 raise exception 'pago inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.duty_payments for each row execute function customs.guard_payment();
create function customs.guard_exit_pass() returns trigger language plpgsql as $$
declare open_fields text[] := array['official_number','official_document_id','updated_at','row_version'];
begin
 if tg_op='UPDATE' and old.official_number is null and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields then return new; end if;
 raise exception 'pase de salida inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.exit_passes for each row execute function customs.guard_exit_pass();

-- Una DUA está saldada con el canal libre, sin multas ni hallazgos por resolver y con todos sus boletines pagados.
-- El soporte de pago revocado deja de contar. Un pase emitido solo vale mientras su DUA siga saldada.
create view customs.duty_state with(security_invoker=true) as
select x.*,x.free and x.pending=0 and (x.bulletins>0 or not exists(select from fiscal.liquidation_runs r where r.declaration_id=x.declaration_id and r.total>0)) settled
from (select d.id declaration_id,d.organization_id,d.case_id,d.bl_id,
 exists(select from customs.selectivity s where s.declaration_id=d.id and s.released_at is not null)
 and not exists(select from customs.fines f where f.declaration_id=d.id and f.status='propuesta')
 and not exists(select from customs.risk_evaluations e where e.declaration_id=d.id and e.audit_result='hallazgo' and not exists(select from customs.recognition_acts a where a.declaration_id=d.id)) free,
 (select count(*) from fiscal.liquidation_bulletins b where b.declaration_id=d.id) bulletins,
 (select count(*) from fiscal.liquidation_bulletins b where b.declaration_id=d.id and not exists(
  select from customs.duty_payments p left join docs.document_versions v on v.id=p.version_id
  where p.bulletin_id=b.id and p.status='confirmado' and coalesce(v.status,'aprobado')<>'revocado')) pending
 from customs.declarations d where d.kind='DUA' and d.status='validada') x;
grant select on customs.duty_state to agd_app;
create view fiscal.case_condition with(security_invoker=true) as
select c.id,c.organization_id,c.recinto_id,c.code,
case when count(s.declaration_id)=0 then 'desconocido' when not bool_and(s.settled) then 'no_cumple' when sum(s.bulletins)>0 then 'cumple' else 'no_aplica' end as condition
from customs.customs_cases c left join customs.duty_state s on s.case_id=c.id group by c.id;
grant select on fiscal.case_condition to agd_app;

-- Emite los pases que falten en el expediente y devuelve cuántos emitió.
create function customs.issue_exit_passes(cid uuid) returns int language plpgsql as $$
declare issued int;
begin
 insert into customs.exit_passes(organization_id,counterparty_org_id,case_id,declaration_id,bl_id,number,quantity,uom_code)
 select d.organization_id,d.counterparty_org_id,d.case_id,d.id,d.bl_id,core.next_registry(d.office_code,'S'),coalesce(a.packages,d.packages),b.uom_code
 from customs.duty_state s join customs.declarations d on d.id=s.declaration_id join customs.bills_of_lading b on b.id=d.bl_id
 left join customs.recognition_acts a on a.declaration_id=d.id
 where s.case_id=cid and s.settled and not exists(select from customs.exit_passes p where p.declaration_id=d.id);
 get diagnostics issued = row_count;
 if issued>0 then update customs.customs_cases set phase=greatest(phase,6) where id=cid; end if;
 return issued;
end $$;

-- El pase de almacén pasa por el CINI y por el Resguardo antes de que la puerta registre la salida.
alter table agd.gate_passes drop constraint gate_passes_status_check,
 add constraint gate_passes_status_check check(status in ('emitido','retenido','verificado','salido','anulado')),
 add column seal_number text, add column container_number text;
create table agd.cini_inspections (
 id uuid primary key default uuidv7(), pass_id uuid not null references agd.gate_passes(id),
 gross_kg numeric(18,3) not null, tare_kg numeric(18,3) not null check(tare_kg>0), declared_kg numeric(18,3) not null check(declared_kg>0),
 net_kg numeric(18,3) generated always as (gross_kg-tare_kg) stored,
 -- Misma tolerancia del 3 % que el literal c del art. 120.
 weight_ok boolean generated always as (abs(gross_kg-tare_kg-declared_kg)<=declared_kg*0.03) stored,
 scan_reference text not null, finding text not null check(finding in ('sin_novedad','anomalia')), note text,
 recorded_by uuid not null, recorded_name text not null, check(gross_kg>tare_kg), check(finding='sin_novedad' or note is not null));
select core.register_table('agd.cini_inspections','bilateral');
select core.make_append_only('agd.cini_inspections');
create index cini_pass on agd.cini_inspections(pass_id,id desc);
create table agd.exit_controls (
 id uuid primary key default uuidv7(), pass_id uuid not null references agd.gate_passes(id), inspection_id uuid references agd.cini_inspections(id),
 vehicle_plate text not null, driver_national_id text not null, packages int not null, seal_number text, container_number text,
 inconsistencies text[] not null default '{}', result text generated always as (case when cardinality(inconsistencies)=0 then 'conforme' else 'retenido' end) stored,
 recorded_by uuid not null, recorded_name text not null, resolved_by uuid, resolved_at timestamptz, resolution text,
 check(num_nonnulls(resolved_by,resolved_at,resolution) in (0,3)), check(resolved_by<>recorded_by), check(resolved_by is null or cardinality(inconsistencies)>0));
select core.register_table('agd.exit_controls','bilateral');
create index exit_control_pass on agd.exit_controls(pass_id,id desc);
create function agd.guard_exit_control() returns trigger language plpgsql as $$
-- «result» es generada y todavía no está calculada en un trigger BEFORE.
declare open_fields text[] := array['resolved_by','resolved_at','resolution','result','updated_at','row_version'];
begin
 if tg_op='UPDATE' and old.resolved_by is null and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields then return new; end if;
 raise exception 'control de salida inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on agd.exit_controls for each row execute function agd.guard_exit_control();
do $$ declare t text; begin
 foreach t in array array['customs.duty_payments','customs.exit_passes','customs.exit_pass_usages','agd.cini_inspections','agd.exit_controls'] loop
  execute format('drop policy borrar on %s',t);
 end loop;
end $$;

-- El importador y su agente ya no cargan comprobantes fiscales sueltos: el agente paga el boletín desde la DUA.
set local role agd_app;
select set_config('app.mode','platform',true);
delete from core.role_permissions p using core.roles r where r.id=p.role_id and p.permission_code='fiscal.evidence.record' and r.code in ('depositante','agente_aduanal');
reset role;
select set_config('app.mode','',true);
