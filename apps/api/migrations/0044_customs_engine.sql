-- Motor aduanero propio, primera parte: manifiesto (MODCAR), DAI y DUA (MODBRK), plazos y tributos.
-- Sustituye el manifiesto por expediente, el MBL tecleado por el agente, la declaración con revisión del AGD
-- y la simulación manual de tributos.
do $$ begin
 if exists(select from customs.manifests) or exists(select from customs.bills_of_lading)
 or exists(select from customs.customs_declaration_refs) or exists(select from fiscal.liquidation_runs) then
  raise exception 'Hay expedientes del modelo anterior. Respáldalos y trasládalos antes de aplicar esta migración.';
 end if;
end $$;

create table customs.customs_offices (code char(4) primary key check(code ~ '^[0-9]{4}$'), name text not null);
select core.register_table('customs.customs_offices','catalogo');
create table customs.deadline_rules (
 code text primary key, name text not null, amount int not null check(amount>0),
 unit text not null check(unit in ('horas','dias','habiles')), legal_source text not null);
select core.register_table('customs.deadline_rules','catalogo');
create table customs.registry_counters (
 office_code char(4) not null references customs.customs_offices(code), kind text not null check(kind in ('M','A','C')),
 year int not null, last_value bigint not null, primary key(office_code,kind,year));
select core.register_table('customs.registry_counters','interna');
grant insert,update on customs.registry_counters to agd_security;

create function core.next_registry(office text, series text) returns text language plpgsql security definer set search_path='' as $$
declare y int := extract(year from now() at time zone 'America/Caracas'); n bigint;
begin
 insert into customs.registry_counters as c(office_code,kind,year,last_value) values(office,series,y,1)
 on conflict(office_code,kind,year) do update set last_value=c.last_value+1 returning last_value into n;
 return series||'-'||office||'-'||y||'-'||lpad(n::text,6,'0');
end $$;
alter function core.next_registry(text,text) owner to agd_security;

-- Un número negativo cuenta hacia atrás. No cuenta sábados, domingos ni feriados cargados.
create function core.add_business_days(start_on date, days int) returns date language plpgsql stable strict set search_path='' as $$
declare d date := start_on; left_days int := abs(days);
begin
 while left_days>0 loop
  d := d + sign(days)::int;
  if extract(isodow from d)<=5 and not exists(select from core.holidays where day=d) then left_days := left_days-1; end if;
 end loop;
 return d;
end $$;

drop view customs.transport_differences;
alter table customs.bills_of_lading drop column manifest_id, drop column parent_id, drop column kind;
drop table customs.manifests;

create table customs.manifests (
 id uuid primary key default uuidv7(), mode text not null check(mode in ('maritimo','aereo','terrestre')),
 office_code char(4) not null references customs.customs_offices(code), reference text not null,
 carrier_name text not null, vehicle_name text not null, imo_number char(7) check(imo_number ~ '^[0-9]{7}$'), flag char(2) not null,
 voyage text not null, master_name text, port_of_loading char(5) not null, port_of_discharge char(5) not null,
 eta timestamptz not null, declared_packages numeric(18,4) not null check(declared_packages>0),
 gross_weight_kg numeric(18,4) not null check(gross_weight_kg>0),
 status text not null default 'borrador' check(status in ('borrador','transmitido','registrado','anulado')),
 due_at timestamptz, transmitted_at timestamptz, transmitted_by uuid, late boolean,
 arrived_at timestamptz, confirmed_by uuid, registry_number text unique, void_reason text,
 check((status='registrado')=(registry_number is not null)), check((registry_number is null)=(arrived_at is null)),
 check(status in ('borrador','anulado') or transmitted_at is not null), check((status='anulado')=(void_reason is not null)));
select core.register_table('customs.manifests','bilateral');
drop policy borrar on customs.manifests;
create unique index manifest_reference on customs.manifests(organization_id,reference) where status<>'anulado';

create table customs.manifest_bills (
 id uuid primary key default uuidv7(), manifest_id uuid not null references customs.manifests(id), parent_id uuid,
 number text not null, issuer_name text not null, issued_on date not null, consignee_name text not null, consignee_tax_id text not null,
 goods_description text not null, packages numeric(18,4) not null check(packages>0), uom_code text not null references core.uom(code),
 gross_weight_kg numeric(18,4) not null check(gross_weight_kg>0),
 unique(id,manifest_id), unique(manifest_id,number), foreign key(parent_id,manifest_id) references customs.manifest_bills(id,manifest_id));
select core.register_table('customs.manifest_bills','bilateral');
create index manifest_bill_number on customs.manifest_bills(number);
create index manifest_bill_parent on customs.manifest_bills(parent_id);
create table customs.manifest_containers (
 id uuid primary key default uuidv7(), manifest_id uuid not null, bill_id uuid not null,
 number text not null check(number ~ '^[A-Z]{4}[0-9]{7}$'), seal_number text not null, gross_weight_kg numeric(18,4) not null check(gross_weight_kg>0),
 unique(bill_id,number), foreign key(bill_id,manifest_id) references customs.manifest_bills(id,manifest_id) on delete cascade);
select core.register_table('customs.manifest_containers','bilateral');

-- La terminal ve el manifiesto completo; el consolidador, solo sus conocimientos. Ninguno ve los borradores.
create function core.manifest_role(mid uuid) returns text language sql stable security definer set search_path='' as $$
 select case when m.organization_id=core.current_org() then 'naviera'
 when m.status='borrador' then null
 when m.counterparty_org_id=core.current_org() then 'terminal'
 when exists(select from customs.manifest_bills b where b.manifest_id=m.id and b.counterparty_org_id=core.current_org()) then 'consolidador' end
 from customs.manifests m where m.id=mid
$$;
alter function core.manifest_role(uuid) owner to agd_security;
create policy participante on customs.manifests for select to agd_app using(core.manifest_role(id) is not null);
create policy transmitido on customs.manifests as restrictive for select to agd_app using(organization_id=core.current_org() or status<>'borrador');
do $$ declare t text; begin
 foreach t in array array['customs.manifest_bills','customs.manifest_containers'] loop
  execute format('create policy terminal on %s for select to agd_app using(core.manifest_role(manifest_id)=''terminal'')',t);
  execute format('create policy transmitido on %s as restrictive for select to agd_app using(organization_id=core.current_org() or core.manifest_role(manifest_id) is not null)',t);
 end loop;
end $$;

-- Con el arribo confirmado el manifiesto recibe su número definitivo y queda cerrado.
create function customs.guard_manifest() returns trigger language plpgsql as $$
begin
 if old.status in ('registrado','anulado') then raise exception 'manifiesto cerrado' using errcode='23514'; end if;
 return new;
end $$;
create trigger cerrado before update on customs.manifests for each row execute function customs.guard_manifest();
create function customs.guard_manifest_part() returns trigger language plpgsql as $$
begin
 perform 1 from customs.manifests where id=coalesce(new.manifest_id,old.manifest_id) and status in ('borrador','transmitido') for update;
 if not found then raise exception 'manifiesto cerrado' using errcode='23514'; end if;
 return coalesce(new,old);
end $$;
create trigger cerrado before insert or update or delete on customs.manifest_bills for each row execute function customs.guard_manifest_part();
create trigger cerrado before insert or update or delete on customs.manifest_containers for each row execute function customs.guard_manifest_part();

create view customs.manifest_differences with(security_invoker=true) as
select m.id manifest_id,null::uuid bill_id,'Conocimientos principales' concept,m.declared_packages expected_packages,coalesce(sum(b.packages),0) packages,
 m.gross_weight_kg expected_weight,coalesce(sum(b.gross_weight_kg),0) weight
from customs.manifests m left join customs.manifest_bills b on b.manifest_id=m.id and b.parent_id is null group by m.id
having m.declared_packages<>coalesce(sum(b.packages),0) or m.gross_weight_kg<>coalesce(sum(b.gross_weight_kg),0)
union all
select p.manifest_id,p.id,p.number,p.packages,sum(h.packages),p.gross_weight_kg,sum(h.gross_weight_kg)
from customs.manifest_bills p join customs.manifest_bills h on h.parent_id=p.id group by p.id
having p.packages<>sum(h.packages) or p.gross_weight_kg<>sum(h.gross_weight_kg);
grant select on customs.manifest_differences to agd_app;

-- Cruce del conocimiento que aporta el agente con el que declaró la naviera o el consolidador.
create function core.case_transport(cid uuid) returns table(
 bl_id uuid, manifest_id uuid, registry_number text, status text, mode text, office_code text, eta timestamptz, arrived_at timestamptz,
 packages numeric, weight numeric, uom text, consignee_ok boolean, received_at timestamptz)
language sql stable security definer set search_path='' as $$
 select b.id,x.id,x.registry_number,x.status,x.mode,x.office_code,x.eta,x.arrived_at,
  case when x.ok then x.packages end,case when x.ok then x.gross_weight_kg end,case when x.ok then x.uom_code end,x.ok,
  (select min(k.created_at) from customs.custody_dossiers l join agd.custody_records k on k.id=l.custody_id where l.bl_id=b.id and l.status='vigente')
 from customs.customs_cases c join customs.bills_of_lading b on b.case_id=c.id join core.organizations o on o.id=c.counterparty_org_id
 left join lateral (
  select m.id,m.registry_number,m.status,m.mode,m.office_code,m.eta,m.arrived_at,h.packages,h.gross_weight_kg,h.uom_code,
  regexp_replace(upper(h.consignee_tax_id),'[^A-Z0-9]','','g')=regexp_replace(upper(o.tax_id),'[^A-Z0-9]','','g') ok
  from customs.manifest_bills h join customs.manifests m on m.id=h.manifest_id
  where h.number=b.number and m.status in ('transmitido','registrado')
  and not exists(select from customs.manifest_bills child where child.parent_id=h.id)
  order by ok desc,h.id desc limit 1) x on true
 where c.id=cid and (core.current_org() in (c.organization_id,c.counterparty_org_id)
  or (c.agent_org_id=core.current_org() and core.mandate_active(c.mandate_id)))
$$;
alter function core.case_transport(uuid) owner to agd_security;

create view customs.transport_differences with (security_invoker=true) as
select c.id case_id,b.id resource_id,'manifiesto_bl' kind,t.packages||' '||t.uom||' / '||t.weight expected,b.packages||' '||b.uom_code||' / '||b.gross_weight_kg found
from customs.customs_cases c cross join lateral core.case_transport(c.id) t join customs.bills_of_lading b on b.id=t.bl_id
where t.consignee_ok and (t.packages<>b.packages or t.weight<>b.gross_weight_kg or t.uom<>b.uom_code)
union all
select h.case_id,h.id,'bl_recepcion',h.packages::text,sum(k.received_qty)::text
from customs.bills_of_lading h join customs.custody_dossiers l on l.bl_id=h.id and l.status='vigente'
join agd.custody_records k on k.id=l.custody_id group by h.id having h.packages<>sum(k.received_qty);
grant select on customs.transport_differences to agd_app;
alter table customs.case_discrepancies drop constraint case_discrepancies_kind_check,
 add check(kind in ('manifiesto_bl','bl_recepcion'));

-- DAI y DUA comparten tabla: mismos datos, distinto efecto.
alter table customs.customs_declaration_refs rename to declarations;
drop index customs.current_declaration;
alter table customs.declarations drop column code, drop column reviewed_by, drop constraint customs_declaration_refs_status_check,
 add column kind text not null check(kind in ('DAI','DUA')),
 add column bl_id uuid not null, add foreign key(bl_id,case_id) references customs.bills_of_lading(id,case_id),
 add column office_code char(4) not null references customs.customs_offices(code),
 add column transport_mode text not null check(transport_mode in ('maritimo','aereo','terrestre')),
 add column packages numeric(18,4) not null check(packages>0), add column gross_weight_kg numeric(18,4) not null check(gross_weight_kg>0),
 add column consignee_tax_id text not null, add column arrival_on date not null,
 add column incoterm char(3) not null, add column valuation_method smallint not null default 1 check(valuation_method between 1 and 6),
 add column valuation_note text, add check(valuation_method=1 or valuation_note is not null),
 add column dai_id uuid references customs.declarations(id), add column dai_exemption text
  check(dai_exemption in ('equipaje','bultos_postales','courier','zona_franca','diplomatico')),
 add check(kind='DUA' or num_nonnulls(dai_id,dai_exemption)=0), add check(num_nonnulls(dai_id,dai_exemption)<2),
 add column registry_number text unique, add column registered_at timestamptz, add column registered_by uuid,
 add column due_on date, add column late boolean, add column validated_at timestamptz,
 add check(status in ('borrador','registrada','validada','reemplazado')),
 add check((status in ('registrada','validada'))=(registry_number is not null)),
 add check((status='validada')=(validated_at is not null)), add check(status<>'validada' or kind='DUA'),
 add check(official_number is null or registry_number is not null), add unique(bl_id,kind,version_no);
create unique index current_declaration on customs.declarations(bl_id,kind) where status<>'reemplazado';
create index declaration_case on customs.declarations(case_id);
alter table customs.declaration_lines drop column tariff_proposed_by, drop column tariff_reviewed_by, alter column tariff_code set not null;

-- Art. 48: registrada, el declarante no puede rectificar, modificar ni ampliar.
create function customs.guard_declaration() returns trigger language plpgsql as $$
declare open_fields text[] := array['status','validated_at','official_number','official_document_id','updated_at','row_version','cif'];
begin
 if old.status='borrador' then return new; end if;
 if to_jsonb(old)-open_fields is distinct from to_jsonb(new)-open_fields
 or (old.status<>new.status and not(old.status='registrada' and new.status='validada')) then
  raise exception 'declaración inalterable' using errcode='23514';
 end if;
 return new;
end $$;
create trigger inalterable before update on customs.declarations for each row execute function customs.guard_declaration();
create function customs.guard_declaration_line() returns trigger language plpgsql as $$
begin
 if not exists(select from customs.declarations where id=coalesce(new.declaration_id,old.declaration_id) and status='borrador') then
  raise exception 'declaración inalterable' using errcode='23514';
 end if;
 return coalesce(new,old);
end $$;
create trigger inalterable before insert or update or delete on customs.declaration_lines for each row execute function customs.guard_declaration_line();

create or replace function core.agent_custody(cid uuid) returns table(id uuid,code text,reference text,uom text,balance text)
language sql stable security definer set search_path='' as $$
 select k.id,k.code,l.bl_reference,k.uom_code,(k.received_qty+k.adjusted_qty-k.released_qty)::text
 from customs.customs_cases c join customs.mandates m on m.id=c.mandate_id
 join agd.custody_records k on k.contract_id=c.contract_id and k.organization_id=c.organization_id
 and k.counterparty_org_id=c.counterparty_org_id join agd.inbound_lines l on l.id=k.inbound_line_id
 where c.id=cid and m.agent_org_id=core.current_org() and 'editar'=any(m.powers)
 and core.has_grant('customs_case',c.id,'read',c.organization_id) and core.mandate_active(m.id)
 and exists(select 1 from customs.bills_of_lading h where h.case_id=c.id and h.number=upper(trim(l.bl_reference)) and h.uom_code=k.uom_code)
$$;
alter function core.agent_custody(uuid) owner to agd_security;
create or replace function customs.reconcile_case(cid uuid) returns void language plpgsql as $$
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
 or exists(select 1 from customs.official_status_events e where e.case_id=cid and e.status='observado' and not exists(
 select 1 from customs.official_status_events newer where newer.case_id=cid and newer.kind=e.kind and newer.id>e.id and newer.status='conforme'));
 update customs.customs_cases set status=case when blocked then 'observado' when regime_rule_id is null then 'no_iniciado'
 when status='aprobado' then 'aprobado' else 'en_tramite' end,updated_at=now(),row_version=row_version+1 where id=cid;
end $$;

-- El número de registro sustituye al acuse y el cálculo de la DUA a la liquidación transcrita.
alter table customs.official_status_events drop constraint official_status_events_kind_check,
 add check(kind in ('canal','reconocimiento','levante','retencion','levantamiento_retencion','otro'));

-- Un único cálculo por DUA, con las reglas vigentes. No se escogen a mano.
alter table fiscal.liquidation_runs drop column input_hash, drop column status, drop column reviewed_by, drop column review_note,
 add unique(declaration_id);
create function fiscal.duty_rules(did uuid, org uuid, day date) returns table(line_id uuid,tariff text,cif numeric,rule_id uuid,ties bigint)
language sql stable as $$
 select l.id,l.tariff_code,l.fob+l.freight+l.insurance,(array_agg(r.id))[1],count(r.id)
 from customs.declaration_lines l left join lateral (
  select t.id,rank() over(order by length(coalesce(t.applies_to->>'prefix','')) desc) place from fiscal.tax_rule_versions t
  where t.organization_id=org and t.concept='arancel' and t.approved_by is not null and day between t.valid_from and coalesce(t.valid_until,'infinity')
  and l.tariff_code like coalesce(t.applies_to->>'prefix','')||'%') r on r.place=1
 where l.declaration_id=did group by l.id
$$;
-- Devuelve el motivo que impide calcular o null cuando guarda la liquidación.
create function fiscal.assess(did uuid, uid uuid) returns text language plpgsql as $$
declare d customs.declarations%rowtype; day date := (now() at time zone 'America/Caracas')::date; run uuid; pending text;
 duty numeric; fee numeric := 0; vat fiscal.tax_rule_versions%rowtype; charge fiscal.tax_rule_versions%rowtype; n int; base numeric;
begin
 select * into strict d from customs.declarations where id=did;
 select string_agg(distinct tariff,', ') into pending from fiscal.duty_rules(did,d.organization_id,day) where ties<>1;
 if pending is not null then return 'Falta una regla única de arancel para '||pending||'.'; end if;
 select count(*) into n from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='iva' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if n<>1 then return case n when 0 then 'Falta una regla de IVA vigente.' else 'Hay más de una regla de IVA vigente.' end; end if;
 select count(*) into n from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='tasa' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if n>1 then return 'Hay más de una tasa aduanera vigente.'; end if;
 if exists(select from fiscal.tax_rule_versions t where t.organization_id=d.organization_id and t.concept in ('arancel','iva','tasa') and t.approved_by is not null
  and day between t.valid_from and coalesce(t.valid_until,'infinity') and t.currency<>d.currency
  and (t.concept<>'arancel' or t.id in (select r.rule_id from fiscal.duty_rules(did,d.organization_id,day) r))) then
  return 'El monto fijo de una regla usa una moneda distinta de la declaración.'; end if;
 insert into fiscal.liquidation_runs(organization_id,counterparty_org_id,code,case_id,declaration_id,currency,calculated_on,cif,total,calculated_by)
 values(d.organization_id,d.counterparty_org_id,'LIQ-'||d.registry_number,d.case_id,did,d.currency,day,d.cif,0,uid) returning id into run;
 insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,sequence,base_amount,rate,amount)
 select d.organization_id,d.counterparty_org_id,d.case_id,run,t.id,row_number() over(order by t.code),
  case when t.base_formula='fijo' then 0 else sum(r.cif) end,t.rate,coalesce(t.fixed_amount,round(sum(r.cif)*t.rate/100,2))
 from fiscal.duty_rules(did,d.organization_id,day) r join fiscal.tax_rule_versions t on t.id=r.rule_id group by t.id;
 select sum(amount),count(*) into duty,n from fiscal.liquidation_lines where run_id=run;
 select * into charge from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='tasa' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if found then
  n := n+1; fee := coalesce(charge.fixed_amount,round(d.cif*charge.rate/100,2));
  insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,sequence,base_amount,rate,amount)
  values(d.organization_id,d.counterparty_org_id,d.case_id,run,charge.id,n,case when charge.base_formula='fijo' then 0 else d.cif end,charge.rate,fee);
 end if;
 select * into strict vat from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='iva' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 base := case vat.base_formula when 'fijo' then 0 when 'cif' then d.cif when 'cif_mas_arancel' then d.cif+duty else d.cif+duty+fee end;
 insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,sequence,base_amount,rate,amount)
 values(d.organization_id,d.counterparty_org_id,d.case_id,run,vat.id,n+1,base,vat.rate,coalesce(vat.fixed_amount,round(base*vat.rate/100,2)));
 update fiscal.liquidation_runs set total=(select sum(amount) from fiscal.liquidation_lines where run_id=run) where id=run;
 return null;
end $$;

set local role agd_app;
select set_config('app.mode','platform',true);
delete from core.role_permissions where permission_code='fiscal.liquidation.run';
delete from core.permissions where code='fiscal.liquidation.run';
insert into customs.deadline_rules(code,name,amount,unit,legal_source) values
 ('MANIFIESTO_MARITIMO','Manifiesto marítimo antes del arribo',48,'horas','Documento de arquitectura v2, fase 0'),
 ('MANIFIESTO_AEREO','Manifiesto aéreo antes del arribo',4,'horas','Documento de arquitectura v2, fase 0'),
 ('DAI_APERTURA','DAI: antelación máxima',15,'dias','Art. 41 LOA'),
 ('DAI_MARITIMO','DAI marítima: antelación mínima',2,'habiles','Art. 41 LOA'),
 ('DAI_AEREO','DAI aérea: antelación mínima',1,'habiles','Art. 41 LOA'),
 ('DAI_TERRESTRE','DAI terrestre: antelación mínima',1,'habiles','Art. 41 LOA'),
 ('LOCALIZACION','Recepción y localización tras el arribo',2,'habiles','Art. 24 LOA y art. 36 RLOA'),
 ('DUA','DUA tras el ingreso al almacén',5,'habiles','Art. 30 LOA');
reset role;
select set_config('app.mode','',true);
