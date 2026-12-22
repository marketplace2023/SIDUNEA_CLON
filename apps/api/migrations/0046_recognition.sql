-- Confrontación, acta de reconocimiento, corrección de la DUA, multas (art. 120 LOA) y boletín de liquidación (MODCBR).
-- El acta sustituye a la liberación con nota. La DUA declarada no se modifica: lo reconocido se guarda aparte.
do $$ begin
 if exists(select from customs.selectivity where released_by is not null) then
  raise exception 'Hay canales liberados sin acta. Respáldalos y trasládalos antes de aplicar esta migración.';
 end if;
end $$;
alter table customs.registry_counters drop constraint registry_counters_kind_check, add check(kind in ('M','A','C','R','AR','MU','L'));
alter table customs.customs_offices add column opens_at time not null default '08:00', add column closes_at time not null default '16:00', add check(opens_at<closes_at);
alter table customs.deadline_rules drop constraint deadline_rules_unit_check, add check(unit in ('horas','dias','habiles','horas_habiles'));

create function core.add_business_hours(start_at timestamptz, hours int, opens time, closes time) returns timestamptz
language plpgsql stable strict set search_path='' as $$
declare t timestamp := start_at at time zone 'America/Caracas'; pending interval := make_interval(hours=>hours); room interval;
begin
 loop
  if t::time>=closes or core.add_business_days(t::date-1,1)<>t::date then
   t := core.add_business_days(t::date,1)+opens;
  elsif t::time<opens then t := t::date+opens; end if;
  room := t::date+closes-t;
  if pending<=room then return (t+pending) at time zone 'America/Caracas'; end if;
  pending := pending-room; t := t::date+closes;
 end loop;
end $$;

alter table customs.selectivity drop column release_note,
 add column confront_due timestamptz, add column confronted_at timestamptz, add column confronted_by uuid, add column dossier_sets int check(dossier_sets>0),
 add column inspect_on date, add check(num_nonnulls(confronted_at,confronted_by,dossier_sets) in (0,3)),
 add check(channel in ('verde','azul') or (released_at is null)=(released_by is null));
create or replace function customs.guard_selectivity() returns trigger language plpgsql as $$
declare open_fields text[] := array['inspector_id','inspector_name','released_at','released_by','official_channel','official_document_id',
 'confronted_at','confronted_by','dossier_sets','inspect_on','updated_at','row_version'];
begin
 if to_jsonb(old)-open_fields is distinct from to_jsonb(new)-open_fields
 or (old.released_at is not null and (old.released_at,old.released_by,old.inspector_id) is distinct from (new.released_at,new.released_by,new.inspector_id))
 or (old.confronted_at is not null and (old.confronted_at,old.confronted_by,old.dossier_sets,old.inspect_on) is distinct from (new.confronted_at,new.confronted_by,new.dossier_sets,new.inspect_on))
 or (old.official_channel is not null and old.official_channel is distinct from new.official_channel) then
  raise exception 'canal inalterable' using errcode='23514';
 end if;
 return new;
end $$;
create or replace function customs.assign_channel(did uuid) returns text language plpgsql as $$
declare result text := customs.evaluate_risk(did); who uuid; who_name text; due timestamptz;
begin
 if result is null then return null; end if;
 if result in ('amarillo','rojo') then
  select id,name into who,who_name from core.customs_inspectors() order by pending,random() limit 1;
  select core.add_business_hours(now(),r.amount,o.opens_at,o.closes_at) into due
  from customs.declarations d join customs.customs_offices o on o.code=d.office_code join customs.deadline_rules r on r.code='CONFRONTACION' where d.id=did;
 end if;
 insert into customs.selectivity(organization_id,counterparty_org_id,case_id,declaration_id,reference,channel,inspector_id,inspector_name,released_at,confront_due)
 select organization_id,counterparty_org_id,case_id,id,core.next_registry(office_code,'R'),result,who,who_name,case when result in ('verde','azul') then now() end,due
 from customs.declarations where id=did;
 return result;
end $$;

create table customs.recognition_acts (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null unique references customs.declarations(id), number text not null unique,
 result text not null check(result in ('conforme','no_conforme')), findings text not null, false_data boolean not null default false,
 packages numeric(18,4) not null check(packages>0), origin_country char(2) not null,
 recorded_by uuid not null, recorded_name text not null, check(result='no_conforme' or not false_data));
select core.register_table('customs.recognition_acts','delegada','customs_case','case_id');
create index recognition_act_case on customs.recognition_acts(case_id);
-- Partidas según el reconocimiento. Sin partida declarada es mercancía no declarada; una partida ausente es un faltante.
create table customs.recognition_lines (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 act_id uuid not null references customs.recognition_acts(id), line_no int not null, declared_line_no int,
 description text not null, quantity numeric(18,4) not null check(quantity>0), uom_code text not null references core.uom(code),
 weight_kg numeric(18,4) not null check(weight_kg>0), tariff_code text not null,
 fob numeric(18,2) not null check(fob>=0), freight numeric(18,2) not null check(freight>=0), insurance numeric(18,2) not null check(insurance>=0),
 unique(act_id,line_no), unique(act_id,declared_line_no));
select core.register_table('customs.recognition_lines','delegada','customs_case','case_id');

create table fiscal.liquidation_bulletins (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null references customs.declarations(id), run_id uuid not null references fiscal.liquidation_runs(id),
 number text not null unique, kind text not null check(kind in ('principal','complementario')), currency text not null references core.currencies(code),
 lines jsonb not null, taxes numeric(18,2) not null check(taxes>=0), fines numeric(18,2) not null check(fines>=0),
 total numeric(18,2) generated always as (taxes+fines) stored, unique(declaration_id,kind));
select core.register_table('fiscal.liquidation_bulletins','delegada','customs_case','case_id');
create index bulletin_case on fiscal.liquidation_bulletins(case_id);

create table customs.fines (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null references customs.declarations(id), act_id uuid references customs.recognition_acts(id),
 letter char(1) not null check(letter in ('a','b','c','d','e','f')), line_no int, restricted boolean not null default false,
 base_amount numeric(18,2) not null default 0, amount numeric(18,2) check(amount>0), currency text not null references core.currencies(code),
 units_min int, units_max int, units int, unit_value numeric(18,2), unit_currency text, exchange_rate numeric(20,10),
 status text not null default 'propuesta' check(status in ('propuesta','emitida','desestimada')), number text unique,
 decided_by uuid, decided_at timestamptz, decision_note text, bulletin_id uuid references fiscal.liquidation_bulletins(id),
 check((letter='f')=(act_id is null)), check((units_min is null)=(units_max is null)), check(units_min is not null or amount is not null),
 check(units between units_min and units_max), check((status='propuesta')=(decided_by is null)), check((decided_by is null)=(decided_at is null)),
 check((status='emitida')=(number is not null)), check(status<>'emitida' or amount is not null),
 check(status<>'desestimada' or decision_note is not null), check(bulletin_id is null or status='emitida'));
select core.register_table('customs.fines','delegada','customs_case','case_id');
create index fine_declaration on customs.fines(declaration_id);
create index fine_case on customs.fines(case_id);
create unique index fine_late_once on customs.fines(declaration_id) where letter='f';

create function customs.reject_change() returns trigger language plpgsql as $$
begin raise exception '% inalterable',tg_table_name using errcode='23514'; end $$;
create trigger inalterable before update or delete on customs.recognition_acts for each row execute function customs.reject_change();
create trigger inalterable before update or delete on customs.recognition_lines for each row execute function customs.reject_change();
create trigger inalterable before update or delete on fiscal.liquidation_bulletins for each row execute function customs.reject_change();
create function customs.guard_fine() returns trigger language plpgsql as $$
begin
 if tg_op='UPDATE' and old.status='propuesta' and (old.declaration_id,old.act_id,old.letter,old.line_no,old.base_amount,old.currency) is not distinct from
  (new.declaration_id,new.act_id,new.letter,new.line_no,new.base_amount,new.currency) then return new; end if;
 if tg_op='UPDATE' and old.bulletin_id is null and to_jsonb(old)-array['bulletin_id','updated_at','row_version'] = to_jsonb(new)-array['bulletin_id','updated_at','row_version'] then return new; end if;
 raise exception 'multa inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.fines for each row execute function customs.guard_fine();

-- La unidad tributaria se publica como cualquier otra regla: la prepara el contador y la aprueba Jurídico.
alter table fiscal.tax_rule_versions drop constraint tax_rule_versions_concept_check,
 add check(concept in ('arancel','tasa','iva','retencion_iva','retencion_islr','igtf','otro','unidad_tributaria')),
 add check(concept<>'unidad_tributaria' or (base_formula='fijo' and fixed_amount>0));

-- Tributos declarados y reconocidos: dos cálculos de la misma DUA, el mismo día y con las mismas reglas.
alter table fiscal.liquidation_runs add column act_id uuid references customs.recognition_acts(id),
 drop constraint liquidation_runs_declaration_id_key, add unique nulls not distinct(declaration_id,act_id);
drop function fiscal.assess(uuid,uuid);
drop function fiscal.duty_rules(uuid,uuid,date);
create function fiscal.taxable_lines(did uuid, act uuid) returns table(line_id uuid,tariff text,cif numeric) language sql stable as $$
 select id,tariff_code,fob+freight+insurance from customs.declaration_lines where declaration_id=did and act is null
 union all select id,tariff_code,fob+freight+insurance from customs.recognition_lines where act_id=act
$$;
create function fiscal.duty_rules(did uuid, act uuid, org uuid, day date) returns table(line_id uuid,tariff text,cif numeric,rule_id uuid,ties bigint)
language sql stable as $$
 select l.line_id,l.tariff,l.cif,(array_agg(r.id))[1],count(r.id)
 from fiscal.taxable_lines(did,act) l left join lateral (
  select t.id,rank() over(order by length(coalesce(t.applies_to->>'prefix','')) desc) place from fiscal.tax_rule_versions t
  where t.organization_id=org and t.concept='arancel' and t.approved_by is not null and day between t.valid_from and coalesce(t.valid_until,'infinity')
  and l.tariff like coalesce(t.applies_to->>'prefix','')||'%') r on r.place=1
 group by l.line_id,l.tariff,l.cif
$$;
-- Devuelve el motivo que impide calcular o null cuando guarda la liquidación.
create function fiscal.assess(did uuid, uid uuid, act uuid default null) returns text language plpgsql as $$
declare d customs.declarations%rowtype; day date; run uuid; pending text; value numeric;
 duty numeric; fee numeric := 0; vat fiscal.tax_rule_versions%rowtype; charge fiscal.tax_rule_versions%rowtype; n int; base numeric;
begin
 select * into strict d from customs.declarations where id=did;
 select coalesce(max(calculated_on),(now() at time zone 'America/Caracas')::date) into day from fiscal.liquidation_runs where declaration_id=did and act_id is null;
 select sum(cif) into strict value from fiscal.taxable_lines(did,act);
 select string_agg(distinct tariff,', ') into pending from fiscal.duty_rules(did,act,d.organization_id,day) where ties<>1;
 if pending is not null then return 'Falta una regla única de arancel para '||pending||'.'; end if;
 select count(*) into n from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='iva' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if n<>1 then return case n when 0 then 'Falta una regla de IVA vigente.' else 'Hay más de una regla de IVA vigente.' end; end if;
 select count(*) into n from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='tasa' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if n>1 then return 'Hay más de una tasa aduanera vigente.'; end if;
 if exists(select from fiscal.tax_rule_versions t where t.organization_id=d.organization_id and t.concept in ('arancel','iva','tasa') and t.approved_by is not null
  and day between t.valid_from and coalesce(t.valid_until,'infinity') and t.currency<>d.currency
  and (t.concept<>'arancel' or t.id in (select r.rule_id from fiscal.duty_rules(did,act,d.organization_id,day) r))) then
  return 'El monto fijo de una regla usa una moneda distinta de la declaración.'; end if;
 insert into fiscal.liquidation_runs(organization_id,counterparty_org_id,code,case_id,declaration_id,act_id,currency,calculated_on,cif,total,calculated_by)
 values(d.organization_id,d.counterparty_org_id,'LIQ-'||d.registry_number||case when act is null then '' else '-R' end,d.case_id,did,act,d.currency,day,value,0,uid) returning id into run;
 insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,sequence,base_amount,rate,amount)
 select d.organization_id,d.counterparty_org_id,d.case_id,run,t.id,row_number() over(order by t.code),
  case when t.base_formula='fijo' then 0 else sum(r.cif) end,t.rate,coalesce(t.fixed_amount,round(sum(r.cif)*t.rate/100,2))
 from fiscal.duty_rules(did,act,d.organization_id,day) r join fiscal.tax_rule_versions t on t.id=r.rule_id group by t.id;
 select sum(amount),count(*) into duty,n from fiscal.liquidation_lines where run_id=run;
 select * into charge from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='tasa' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if found then
  n := n+1; fee := coalesce(charge.fixed_amount,round(value*charge.rate/100,2));
  insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,sequence,base_amount,rate,amount)
  values(d.organization_id,d.counterparty_org_id,d.case_id,run,charge.id,n,case when charge.base_formula='fijo' then 0 else value end,charge.rate,fee);
 end if;
 select * into strict vat from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='iva' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 base := case vat.base_formula when 'fijo' then 0 when 'cif' then value when 'cif_mas_arancel' then value+duty else value+duty+fee end;
 insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,sequence,base_amount,rate,amount)
 values(d.organization_id,d.counterparty_org_id,d.case_id,run,vat.id,n+1,base,vat.rate,coalesce(vat.fixed_amount,round(base*vat.rate/100,2)));
 update fiscal.liquidation_runs set total=(select sum(amount) from fiscal.liquidation_lines where run_id=run) where id=run;
 return null;
end $$;
-- Tributos que genera una sola partida. Los montos fijos no dependen de la mercancía y quedan fuera, salvo el arancel fijo.
create function fiscal.tax_on(org uuid, day date, tariff text, value numeric) returns numeric language sql stable as $$
 with rules as (select * from fiscal.tax_rule_versions t where t.organization_id=org and t.approved_by is not null and day between t.valid_from and coalesce(t.valid_until,'infinity')),
 duty as (select coalesce((select case when value=0 then 0 else coalesce(fixed_amount,value*rate/100) end from rules
  where concept='arancel' and tariff like coalesce(applies_to->>'prefix','')||'%' order by length(coalesce(applies_to->>'prefix','')) desc limit 1),0) x),
 fee as (select coalesce((select value*rate/100 from rules where concept='tasa' and rate is not null limit 1),0) x)
 select round(duty.x+fee.x+coalesce((select case base_formula when 'cif' then value when 'cif_mas_arancel' then value+duty.x else value+duty.x+fee.x end*rate/100
  from rules where concept='iva' and rate is not null limit 1),0),2) from duty,fee
$$;

-- Propone las multas del art. 120. Jurídico las emite o las desestima.
-- Partida por partida: primero el cambio de código al valor declarado (a) y después el de valor (b), o el de peso si pasa del 3 % (c).
create function customs.propose_fines(aid uuid) returns void language plpgsql as $$
declare a customs.recognition_acts%rowtype; d customs.declarations%rowtype; day date;
begin
 select * into strict a from customs.recognition_acts where id=aid;
 select * into strict d from customs.declarations where id=a.declaration_id;
 select calculated_on into day from fiscal.liquidation_runs where act_id=aid;
 if not found then return; end if;
 with pairs as (
  select l.line_no,l.tariff_code t0,coalesce(r.tariff_code,l.tariff_code) t1,l.weight_kg w0,coalesce(r.weight_kg,0) w1,
   l.fob+l.freight+l.insurance v0,coalesce(r.fob+r.freight+r.insurance,0) v1
  from customs.declaration_lines l left join customs.recognition_lines r on r.act_id=aid and r.declared_line_no=l.line_no where l.declaration_id=d.id
 ), changes as (
  select p.*,abs(w1-w0)>w0*0.03 heavy,fiscal.tax_on(d.organization_id,day,t1,v0)-fiscal.tax_on(d.organization_id,day,t0,v0) da,
   fiscal.tax_on(d.organization_id,day,t1,v1)-fiscal.tax_on(d.organization_id,day,t1,v0) db,
   exists(select from customs.permit_requirements q where q.organization_id=d.organization_id and q.approved_by is not null
    and day between q.valid_from and coalesce(q.valid_until,'infinity') and t1 like q.tariff_prefix||'%') restricted from pairs p
 ), extra as (
  select r.line_no,r.fob+r.freight+r.insurance v,fiscal.tax_on(d.organization_id,day,r.tariff_code,r.fob+r.freight+r.insurance) tax,
   exists(select from customs.permit_requirements q where q.organization_id=d.organization_id and q.approved_by is not null
    and day between q.valid_from and coalesce(q.valid_until,'infinity') and r.tariff_code like q.tariff_prefix||'%') restricted
  from customs.recognition_lines r where r.act_id=aid and r.declared_line_no is null
 ), found_fines(letter,line_no,restricted,base,amount,light) as (
  select 'a',line_no,restricted,da,case when da>0 then case when restricted then greatest(2*da,v1) else 2*da end end,da<0 from changes where t0<>t1 and not a.false_data
  union all select 'b',line_no,false,case when v1>v0 then db else v0-v1 end,case when v1>v0 then 2*db else v0-v1 end,false from changes where v0<>v1 and not heavy and not a.false_data
  union all select 'c',line_no,false,db,case when w1>w0 and db>0 then 2*db end,w1<w0 from changes where heavy and not a.false_data
  union all select 'd',line_no,restricted,tax,3*tax+case when restricted then v else 0 end,false from extra
  union all select 'e',null,false,sum(da+db),2*sum(da+db),false from changes where a.false_data having sum(da+db)>0)
 insert into customs.fines(organization_id,counterparty_org_id,case_id,declaration_id,act_id,letter,line_no,restricted,base_amount,amount,currency,units_min,units_max)
 select d.organization_id,d.counterparty_org_id,d.case_id,d.id,aid,letter,line_no,restricted,base,case when light then null else amount end,d.currency,case when light then 1 end,case when light then 5 end
 from found_fines where light or amount>0;
end $$;

-- Emite el boletín cuando el canal está libre y no quedan multas por decidir. Tras un pago ya liquidado solo cobra la diferencia.
create function customs.issue_bulletin(did uuid) returns uuid language plpgsql as $$
declare d customs.declarations%rowtype; final fiscal.liquidation_runs%rowtype; first fiscal.liquidation_runs%rowtype; form text; content jsonb;
 taxes numeric; penalties numeric; result uuid;
begin
 select * into strict d from customs.declarations where id=did for update;
 if not exists(select from customs.selectivity where declaration_id=did and released_at is not null)
 or exists(select from customs.fines where declaration_id=did and status='propuesta') then return null; end if;
 select * into final from fiscal.liquidation_runs where declaration_id=did order by act_id nulls last limit 1;
 if not found then return null; end if;
 form := 'principal';
 if exists(select from fiscal.liquidation_bulletins where declaration_id=did) then
  if final.act_id is null or exists(select from fiscal.liquidation_bulletins where declaration_id=did and (kind='complementario' or run_id=final.id)) then return null; end if;
  form := 'complementario';
  select * into strict first from fiscal.liquidation_runs where declaration_id=did and act_id is null;
 end if;
 select coalesce(sum(amount),0) into penalties from customs.fines where declaration_id=did and status='emitida' and bulletin_id is null;
 taxes := greatest(final.total-coalesce(first.total,0),0);
 if taxes+penalties=0 then return null; end if;
 select coalesce(jsonb_agg(jsonb_build_object('form',case concept when 'tasa' then '87' else '00086' end,'concept',concept,'amount',amount::text) order by place),'[]') into content
 from (select t.concept,min(l.sequence) place,sum(case when l.run_id=final.id then l.amount else -l.amount end) amount
  from fiscal.liquidation_lines l join fiscal.tax_rule_versions t on t.id=l.rule_id where l.run_id in (final.id,first.id) and taxes>0 group by t.concept) x where amount<>0;
 select content||coalesce(jsonb_agg(jsonb_build_object('form','00086','concept','multa '||letter,'amount',amount::text) order by number),'[]') into content
 from customs.fines where declaration_id=did and status='emitida' and bulletin_id is null;
 insert into fiscal.liquidation_bulletins(organization_id,counterparty_org_id,case_id,declaration_id,run_id,number,kind,currency,lines,taxes,fines)
 values(d.organization_id,d.counterparty_org_id,d.case_id,did,final.id,core.next_registry(d.office_code,'L'),form,d.currency,content,taxes,penalties) returning id into result;
 update customs.fines set bulletin_id=result where declaration_id=did and status='emitida' and bulletin_id is null;
 return result;
end $$;

-- Devuelve el motivo que impide decidir o null cuando guarda la decisión.
create function customs.decide_fine(fid uuid, uid uuid, issue boolean, wanted int, reason text) returns text language plpgsql as $$
declare f customs.fines%rowtype; day date := (now() at time zone 'America/Caracas')::date; ut fiscal.tax_rule_versions%rowtype; n int; rate_used numeric := 1; value numeric;
begin
 select * into strict f from customs.fines where id=fid for update;
 if f.status<>'propuesta' then return 'La multa ya fue decidida.'; end if;
 if exists(select from customs.recognition_acts where id=f.act_id and recorded_by=uid) then return 'Quien levantó el acta no decide la multa.'; end if;
 if not issue then
  if reason is null then return 'Explica por qué se desestima la multa.'; end if;
  update customs.fines set status='desestimada',decided_by=uid,decided_at=now(),decision_note=reason,updated_at=now() where id=fid;
  return null;
 end if;
 value := f.amount;
 if f.units_min is not null then
  wanted := case when f.units_min=f.units_max then f.units_min else wanted end;
  if wanted is null or wanted not between f.units_min and f.units_max then return format('Indica entre %s y %s unidades tributarias.',f.units_min,f.units_max); end if;
  select count(*) into n from fiscal.tax_rule_versions where organization_id=f.organization_id and concept='unidad_tributaria' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
  if n<>1 then return case n when 0 then 'Falta publicar el valor vigente de la unidad tributaria en Fiscal.' else 'Hay más de un valor vigente de la unidad tributaria.' end; end if;
  select * into strict ut from fiscal.tax_rule_versions where organization_id=f.organization_id and concept='unidad_tributaria' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
  if ut.currency<>f.currency then
   select case when from_currency=ut.currency then rate else 1/rate end into rate_used from core.exchange_rates
   where approved_by is not null and valid_on<=day and (from_currency,to_currency) in ((ut.currency,f.currency),(f.currency,ut.currency)) order by valid_on desc limit 1;
   if not found then return 'Falta una tasa de cambio aprobada entre '||ut.currency||' y '||f.currency||'.'; end if;
  end if;
  value := greatest(round(wanted*ut.fixed_amount*rate_used,2),0.01);
 end if;
 update customs.fines set status='emitida',number=core.next_registry((select office_code from customs.declarations where id=f.declaration_id),'MU'),amount=value,
  units=case when f.units_min is not null then wanted end,unit_value=ut.fixed_amount,unit_currency=ut.currency,exchange_rate=case when ut.id is not null then rate_used end,
  decided_by=uid,decided_at=now(),decision_note=reason,updated_at=now() where id=fid;
 return null;
end $$;
do $$ declare t text; begin
 foreach t in array array['customs.recognition_acts','customs.recognition_lines','customs.fines','fiscal.liquidation_bulletins'] loop
  execute format('drop policy borrar on %s',t);
 end loop;
end $$;

set local role agd_app;
select set_config('app.mode','platform',true);
insert into customs.deadline_rules(code,name,amount,unit,legal_source) values
 ('CONFRONTACION','Consignar el expediente físico en canal amarillo o rojo',4,'horas_habiles','Art. 49 RLOA'),
 ('RECONOCIMIENTO','Reconocimiento físico tras la confrontación',2,'habiles','Art. 156 RLOA');
reset role;
select set_config('app.mode','',true);
