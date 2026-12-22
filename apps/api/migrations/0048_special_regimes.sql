-- Regímenes especiales: tránsito con garantía (MODTRB), depósito In Bond con cuenta suspensiva (W.O.),
-- exportación por VUCE (Decreto 5.191), reexportación, reimportación y reembarque de bultos sobrantes.
-- Sustituye el pase de salida automático que recibía una DUA suspensiva y la DUA de exportación sin Acto Único.
do $$ begin
 if exists(select from customs.declarations d join customs.customs_cases c on c.id=d.case_id join customs.regime_rule_versions g on g.id=c.regime_rule_id
  where g.direction<>'importacion' and d.status in ('registrada','validada')) then
  raise exception 'Hay DUA de tránsito, depósito o exportación del modelo anterior. Respáldalas y trasládalas antes de aplicar esta migración.';
 end if;
end $$;
alter table customs.registry_counters drop constraint registry_counters_kind_check,
 add constraint registry_counters_kind_check check(kind in ('M','A','C','R','AR','MU','L','S','V','T','TL','WO','AU','AC','RB'));

-- Destino aduanero de cada declaración. En In Bond, varias DUA de salida descuentan de la misma DUA de entrada.
alter table customs.declarations add column procedure text, add column previous_id uuid references customs.declarations(id);
update customs.declarations d set procedure=case g.direction when 'exportacion' then 'exportacion' when 'transito' then 'transito' when 'suspensivo' then 'deposito' else 'importacion' end
from customs.customs_cases c left join customs.regime_rule_versions g on g.id=c.regime_rule_id where c.id=d.case_id;
alter table customs.declarations alter column procedure set not null,
 add check(procedure in ('importacion','exportacion','transito','deposito','nacionalizacion','reexportacion','reimportacion')),
 add check(procedure not in ('nacionalizacion','reimportacion') or previous_id is not null),
 add check(previous_id is null or (kind='DUA' and procedure in ('nacionalizacion','reexportacion','reimportacion'))),
 add column ex_warehouse boolean generated always as (procedure='nacionalizacion' or (procedure='reexportacion' and previous_id is not null)) stored;
alter table customs.declaration_lines add column source_line int;
drop index customs.current_declaration;
create unique index current_declaration on customs.declarations(bl_id,kind) where status<>'reemplazado' and not ex_warehouse;
create unique index current_withdrawal on customs.declarations(bl_id) where status='borrador' and ex_warehouse;
create index declaration_previous on customs.declarations(previous_id);
create or replace function customs.guard_declaration() returns trigger language plpgsql as $$
-- «cif» y «ex_warehouse» son generadas y todavía no están calculadas en un trigger BEFORE.
declare open_fields text[] := array['status','validated_at','official_number','official_document_id','updated_at','row_version','cif','ex_warehouse'];
begin
 if old.status='borrador' then return new; end if;
 if to_jsonb(old)-open_fields is distinct from to_jsonb(new)-open_fields
 or (old.status<>new.status and not(old.status='registrada' and new.status='validada')) then
  raise exception 'declaración inalterable' using errcode='23514';
 end if;
 return new;
end $$;

-- Tributos en suspenso: lo que pagaría la mercancía si se importara hoy. Null si falta una regla de arancel.
create function fiscal.suspended_taxes(did uuid, act uuid default null) returns numeric language sql stable as $$
 select case when bool_or(r.ties<>1) then null else sum(fiscal.tax_on(d.organization_id,(now() at time zone 'America/Caracas')::date,r.tariff,r.cif)) end
 from customs.declarations d cross join lateral fiscal.duty_rules(did,act,d.organization_id,(now() at time zone 'America/Caracas')::date) r where d.id=did
$$;

create or replace function fiscal.assess(did uuid, uid uuid, act uuid default null) returns text language plpgsql as $$
declare d customs.declarations%rowtype; day date; run uuid; pending text; value numeric;
 duty numeric; fee numeric := 0; vat fiscal.tax_rule_versions%rowtype; charge fiscal.tax_rule_versions%rowtype; n int; base numeric;
begin
 select * into strict d from customs.declarations where id=did;
 select coalesce(max(calculated_on),(now() at time zone 'America/Caracas')::date) into day from fiscal.liquidation_runs where declaration_id=did and act_id is null;
 select sum(cif) into strict value from fiscal.taxable_lines(did,act);
 -- Solo la importación y la nacionalización pagan. Los demás destinos guardan un cálculo en cero que recibe las multas.
 if d.procedure not in ('importacion','nacionalizacion') then
  insert into fiscal.liquidation_runs(organization_id,counterparty_org_id,code,case_id,declaration_id,act_id,currency,calculated_on,cif,total,calculated_by)
  values(d.organization_id,d.counterparty_org_id,'LIQ-'||d.registry_number||case when act is null then '' else '-R' end,d.case_id,did,act,d.currency,day,value,0,uid);
  return null;
 end if;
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
create or replace function customs.propose_fines(aid uuid) returns void language plpgsql as $$
declare a customs.recognition_acts%rowtype; d customs.declarations%rowtype; day date;
begin
 select * into strict a from customs.recognition_acts where id=aid;
 select * into strict d from customs.declarations where id=a.declaration_id;
 -- Sin gravamen en juego no hay diferencial que multiplicar. El depósito sí: sus tributos están en suspenso.
 if d.procedure not in ('importacion','nacionalizacion','deposito') then return; end if;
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

drop view fiscal.case_condition;
drop view customs.duty_state;
create view customs.duty_state with(security_invoker=true) as
select x.*,x.free and x.pending=0 and (x.bulletins>0 or not exists(select from fiscal.liquidation_runs r where r.declaration_id=x.declaration_id and r.total>0)) settled
from (select d.id declaration_id,d.organization_id,d.case_id,d.bl_id,d.procedure,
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

-- Una DUA de depósito no autoriza salidas. En exportación el pase lleva además el número de validación.
alter table customs.exit_passes add column validation_number text unique;
create or replace function customs.issue_exit_passes(cid uuid) returns int language plpgsql as $$
declare issued int;
begin
 insert into customs.exit_passes(organization_id,counterparty_org_id,case_id,declaration_id,bl_id,number,quantity,uom_code,validation_number)
 select d.organization_id,d.counterparty_org_id,d.case_id,d.id,d.bl_id,core.next_registry(d.office_code,'S'),coalesce(a.packages,d.packages),b.uom_code,
  case when d.procedure='exportacion' then core.next_registry(d.office_code,'V') end
 from customs.duty_state s join customs.declarations d on d.id=s.declaration_id join customs.bills_of_lading b on b.id=d.bl_id
 left join customs.recognition_acts a on a.declaration_id=d.id
 where s.case_id=cid and s.settled and s.procedure<>'deposito' and not exists(select from customs.exit_passes p where p.declaration_id=d.id);
 get diagnostics issued = row_count;
 if issued>0 then update customs.customs_cases set phase=greatest(phase,6) where id=cid; end if;
 return issued;
end $$;

-- In Bond. La cuenta W.O. nace al quedar libre la DUA de entrada. El saldo se calcula: no hay una cifra guardada que pueda desviarse.
create table customs.bonded_accounts (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 bl_id uuid not null references customs.bills_of_lading(id), entry_id uuid not null unique references customs.declarations(id),
 number text not null unique, packages numeric(18,4) not null check(packages>0), uom_code text not null references core.uom(code),
 suspended_amount numeric(18,2) check(suspended_amount>=0), currency text not null references core.currencies(code),
 opened_on date not null, due_on date not null, reminded_at timestamptz, check(due_on>opened_on));
select core.register_table('customs.bonded_accounts','delegada','customs_case','case_id');
create index bonded_account_case on customs.bonded_accounts(case_id);
create function customs.guard_bonded_account() returns trigger language plpgsql as $$
declare open_fields text[] := array['reminded_at','updated_at','row_version'];
begin
 if tg_op='UPDATE' and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields then return new; end if;
 raise exception 'cuenta suspensiva inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.bonded_accounts for each row execute function customs.guard_bonded_account();

-- Partidas de una DUA tal como quedaron: las reconocidas si hubo acta no conforme; si no, las declaradas.
create view customs.final_lines with(security_invoker=true) as
select l.declaration_id,l.line_no,l.source_line,l.description,l.tariff_code,l.uom_code,l.quantity,l.weight_kg,l.fob,l.freight,l.insurance
from customs.declaration_lines l where not exists(select from customs.recognition_acts a where a.declaration_id=l.declaration_id and a.result='no_conforme')
union all
select a.declaration_id,r.line_no,l.source_line,r.description,r.tariff_code,r.uom_code,r.quantity,r.weight_kg,r.fob,r.freight,r.insurance
from customs.recognition_lines r join customs.recognition_acts a on a.id=r.act_id
left join customs.declaration_lines l on l.declaration_id=a.declaration_id and l.line_no=r.declared_line_no;
grant select on customs.final_lines to agd_app;
create view customs.bonded_balances with(security_invoker=true) as
select a.id account_id,a.case_id,a.packages,coalesce(w.committed,0) committed,coalesce(w.dispatched,0) dispatched,
 a.packages-coalesce(w.dispatched,0) balance,a.packages-coalesce(w.committed,0) available
from customs.bonded_accounts a left join lateral (
 select sum(coalesce(r.packages,d.packages)) committed,
  sum((select sum(u.quantity) from customs.exit_passes p join customs.exit_pass_usages u on u.pass_id=p.id and u.reversed_at is null where p.declaration_id=d.id)) dispatched
 from customs.declarations d left join customs.recognition_acts r on r.declaration_id=d.id
 where d.previous_id=a.entry_id and d.ex_warehouse and d.status in ('registrada','validada')) w on true;
grant select on customs.bonded_balances to agd_app;
create view customs.bonded_line_balances with(security_invoker=true) as
select a.id account_id,a.case_id,e.line_no,e.description,e.tariff_code,e.uom_code,e.quantity,e.weight_kg,e.fob,e.freight,e.insurance,
 e.quantity-coalesce(w.quantity,0) available,e.weight_kg-coalesce(w.weight_kg,0) weight_left,e.fob-coalesce(w.fob,0) fob_left,
 e.freight-coalesce(w.freight,0) freight_left,e.insurance-coalesce(w.insurance,0) insurance_left
from customs.bonded_accounts a join customs.final_lines e on e.declaration_id=a.entry_id left join lateral (
 select sum(l.quantity) quantity,sum(l.weight_kg) weight_kg,sum(l.fob) fob,sum(l.freight) freight,sum(l.insurance) insurance
 from customs.final_lines l join customs.declarations d on d.id=l.declaration_id
 where d.previous_id=a.entry_id and d.ex_warehouse and d.status in ('registrada','validada') and l.source_line=e.line_no) w on true;
grant select on customs.bonded_line_balances to agd_app;
-- Devuelve el exceso sobre el saldo, o null. Se comprueba tras cada cambio del expediente, con el expediente bloqueado.
create function customs.bond_overdrawn(cid uuid) returns text language sql stable as $$
 select string_agg(x.detail,' · ') from (
  select 'faltan '||(-available)::float8||' bultos' detail from customs.bonded_balances where case_id=cid and available<0
  union all select 'faltan '||(-available)::float8||' '||uom_code||' de '||description from customs.bonded_line_balances where case_id=cid and available<0) x
$$;
create function customs.open_bonded_accounts(cid uuid) returns int language plpgsql as $$
declare opened int;
begin
 insert into customs.bonded_accounts(organization_id,counterparty_org_id,case_id,bl_id,entry_id,number,packages,uom_code,suspended_amount,currency,opened_on,due_on)
 select d.organization_id,d.counterparty_org_id,d.case_id,d.bl_id,d.id,core.next_registry(d.office_code,'WO'),coalesce(a.packages,d.packages),b.uom_code,
  fiscal.suspended_taxes(d.id,case when a.result='no_conforme' then a.id end),d.currency,x.opened,x.opened+r.amount
 from customs.duty_state s join customs.declarations d on d.id=s.declaration_id join customs.bills_of_lading b on b.id=d.bl_id
 join customs.deadline_rules r on r.code='BOND' left join customs.recognition_acts a on a.declaration_id=d.id
 cross join lateral (select coalesce((select (min(k.created_at) at time zone 'America/Caracas')::date from customs.custody_dossiers l join agd.custody_records k on k.id=l.custody_id
  where l.bl_id=d.bl_id and l.status='vigente'),(now() at time zone 'America/Caracas')::date) opened) x
 where s.case_id=cid and s.settled and s.procedure='deposito' and not exists(select from customs.bonded_accounts o where o.entry_id=d.id);
 get diagnostics opened = row_count;
 return opened;
end $$;

-- Tránsito. La garantía es de la empresa y ampara varias operaciones; el libro solo crece.
create table customs.transit_guarantees (
 id uuid primary key default uuidv7(), kind text not null check(kind in ('fianza','deposito')), issuer text not null, number text not null,
 amount numeric(18,2) not null check(amount>0), currency text not null references core.currencies(code), valid_until date not null,
 document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id),
 status text not null default 'por_aprobar' check(status in ('por_aprobar','vigente','rechazada')),
 recorded_by uuid not null, reviewed_by uuid, review_note text,
 check((status='por_aprobar')=(reviewed_by is null)), check(reviewed_by<>recorded_by), check(status<>'rechazada' or review_note is not null));
select core.register_table('customs.transit_guarantees','bilateral');
create unique index guarantee_once on customs.transit_guarantees(organization_id,issuer,number) where status<>'rechazada';
create table customs.transit_operations (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null unique references customs.declarations(id), number text unique,
 destination_office char(4) not null references customs.customs_offices(code), guarantee_id uuid not null references customs.transit_guarantees(id),
 carrier text not null, vehicle_plate text not null, driver_name text not null, driver_national_id text not null, route text not null,
 status text not null default 'preparado' check(status in ('preparado','garantizado','en_transito','concluido','con_diferencias','ejecutado')),
 departure_seal text, due_at timestamptz, departed_at timestamptz, departed_by uuid, departed_name text,
 arrival_seal text, arrival_packages numeric(18,4), arrival_weight_kg numeric(18,4), arrival_note text, arrived_at timestamptz, arrived_by uuid, arrived_name text,
 differences text[] not null default '{}', resolved_at timestamptz, resolved_by uuid, resolution text, reminded_at timestamptz,
 check((status='preparado')=(number is null)), check(num_nonnulls(departure_seal,due_at,departed_at,departed_by,departed_name) in (0,5)),
 check(num_nonnulls(arrival_seal,arrival_packages,arrival_weight_kg,arrived_at,arrived_by,arrived_name) in (0,6)),
 check((status in ('preparado','garantizado'))=(departed_at is null)), check((status in ('concluido','con_diferencias','ejecutado'))=(arrived_at is not null)),
 check(arrived_by<>departed_by), check(due_at>departed_at), check(num_nonnulls(resolved_at,resolved_by,resolution) in (0,3)), check(resolved_by<>arrived_by));
select core.register_table('customs.transit_operations','delegada','customs_case','case_id');
create index transit_case on customs.transit_operations(case_id);
create index transit_guarantee on customs.transit_operations(guarantee_id);
create table customs.guarantee_movements (
 id uuid primary key default uuidv7(), guarantee_id uuid not null references customs.transit_guarantees(id),
 transit_id uuid not null references customs.transit_operations(id), kind text not null check(kind in ('afectacion','liberacion','ejecucion')),
 amount numeric(18,2) not null check(amount>0), reference text not null, created_name text, unique(transit_id,kind));
select core.register_table('customs.guarantee_movements','bilateral');
select core.make_append_only('customs.guarantee_movements');
create index guarantee_movement on customs.guarantee_movements(guarantee_id);
create unique index guarantee_outcome on customs.guarantee_movements(transit_id) where kind<>'afectacion';
-- Una garantía ejecutada no recupera saldo.
create view customs.guarantee_balances with(security_invoker=true) as
select g.id guarantee_id,g.amount-coalesce(sum(case m.kind when 'afectacion' then m.amount when 'liberacion' then -m.amount else 0 end),0) available,
 g.status='vigente' and g.valid_until>=(now() at time zone 'America/Caracas')::date usable
from customs.transit_guarantees g left join customs.guarantee_movements m on m.guarantee_id=g.id group by g.id;
grant select on customs.guarantee_balances to agd_app;
create function customs.guard_transit() returns trigger language plpgsql as $$
begin
 if tg_op='UPDATE' and old.status in ('preparado','garantizado','en_transito','con_diferencias')
 and (old.status='preparado' or (old.declaration_id,old.number,old.destination_office,old.guarantee_id,old.vehicle_plate,old.driver_national_id)
  is not distinct from (new.declaration_id,new.number,new.destination_office,new.guarantee_id,new.vehicle_plate,new.driver_national_id))
 and (old.departed_at is null or (old.departure_seal,old.due_at,old.departed_at,old.departed_by) is not distinct from (new.departure_seal,new.due_at,new.departed_at,new.departed_by))
 and (old.arrived_at is null or (old.arrival_seal,old.arrival_packages,old.arrival_weight_kg,old.arrived_at,old.arrived_by,old.differences)
  is not distinct from (new.arrival_seal,new.arrival_packages,new.arrival_weight_kg,new.arrived_at,new.arrived_by,new.differences)) then return new; end if;
 raise exception 'tránsito inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.transit_operations for each row execute function customs.guard_transit();
-- Al registrar la DUA la garantía queda afectada por los tributos en suspenso, en la moneda de la garantía.
create function customs.commit_guarantee(did uuid) returns void language plpgsql as $$
declare t customs.transit_operations%rowtype; d customs.declarations%rowtype; g customs.transit_guarantees%rowtype;
begin
 select * into strict d from customs.declarations where id=did;
 select * into strict t from customs.transit_operations where declaration_id=did for update;
 select * into strict g from customs.transit_guarantees where id=t.guarantee_id for update;
 update customs.transit_operations set status='garantizado',number=core.next_registry(d.office_code,'T'),updated_at=now() where id=t.id;
 insert into customs.guarantee_movements(organization_id,counterparty_org_id,guarantee_id,transit_id,kind,amount,reference)
 select t.organization_id,t.counterparty_org_id,g.id,t.id,'afectacion',greatest(round(fiscal.suspended_taxes(did)*core.rate_on(d.currency,g.currency,(now() at time zone 'America/Caracas')::date),2),0.01),d.registry_number;
 if (select available from customs.guarantee_balances where guarantee_id=g.id)<0 then raise exception 'garantía insuficiente' using errcode='23514'; end if;
end $$;
-- La aduana de destino avisa a la de partida (art. 50): el mensaje numerado libera o ejecuta la garantía.
create function customs.close_guarantee(tid uuid, outcome text, who text) returns text language plpgsql as $$
declare t customs.transit_operations%rowtype; message text;
begin
 select * into strict t from customs.transit_operations where id=tid;
 message := core.next_registry(t.destination_office,'TL');
 insert into customs.guarantee_movements(organization_id,counterparty_org_id,guarantee_id,transit_id,kind,amount,reference,created_name)
 select organization_id,counterparty_org_id,guarantee_id,transit_id,outcome,amount,message,who from customs.guarantee_movements where transit_id=tid and kind='afectacion';
 return message;
end $$;

-- VUCE. El exportador y su portafolio se registran una sola vez y sirven para todos sus expedientes.
create table customs.exporters (
 id uuid primary key default uuidv7(), legal_name text not null, tax_id text not null, activity text not null,
 status text not null default 'por_aprobar' check(status in ('por_aprobar','vigente','rechazado')),
 recorded_by uuid not null, reviewed_by uuid, review_note text,
 check((status='por_aprobar')=(reviewed_by is null)), check(reviewed_by<>recorded_by), check(status<>'rechazado' or review_note is not null));
select core.register_table('customs.exporters','bilateral');
create unique index exporter_once on customs.exporters(organization_id,counterparty_org_id) where status<>'rechazado';
create table customs.exporter_documents (
 id uuid primary key default uuidv7(), exporter_id uuid not null references customs.exporters(id),
 kind text not null check(kind in ('acta_constitutiva','rif','cedula','poder')),
 document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id), unique(exporter_id,kind));
select core.register_table('customs.exporter_documents','bilateral');
create table customs.export_products (
 id uuid primary key default uuidv7(), exporter_id uuid not null references customs.exporters(id), name text not null, tariff_code text not null,
 uom_code text not null references core.uom(code), document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id),
 status text not null default 'por_aprobar' check(status in ('por_aprobar','vigente','rechazado')),
 recorded_by uuid not null, reviewed_by uuid, review_note text,
 check((status='por_aprobar')=(reviewed_by is null)), check(reviewed_by<>recorded_by), check(status<>'rechazado' or review_note is not null));
select core.register_table('customs.export_products','bilateral');
create unique index export_product_once on customs.export_products(exporter_id,tariff_code,name) where status<>'rechazado';
create table customs.inspection_requests (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), bl_id uuid not null references customs.bills_of_lading(id),
 exporter_id uuid not null references customs.exporters(id), number text not null unique, requested_on date not null, shipment_on date not null, place text not null,
 security_document_id uuid not null references docs.documents(id), security_version_id uuid not null references docs.document_versions(id),
 cini_document_id uuid not null references docs.documents(id), cini_version_id uuid not null references docs.document_versions(id),
 status text not null default 'solicitado' check(status in ('solicitado','programado','ejecutado','no_conforme','anulado')),
 requested_by uuid not null, scheduled_at timestamptz, scheduled_by uuid, due_at timestamptz, void_reason text,
 check(num_nonnulls(scheduled_at,scheduled_by,due_at) in (0,3)), check(status not in ('programado','ejecutado','no_conforme') or scheduled_at is not null),
 check((status='anulado')=(void_reason is not null)));
select core.register_table('customs.inspection_requests','delegada','customs_case','case_id');
create index inspection_request_case on customs.inspection_requests(case_id);
create unique index inspection_request_live on customs.inspection_requests(bl_id) where status in ('solicitado','programado','ejecutado');
create table customs.export_permits (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), request_id uuid not null references customs.inspection_requests(id),
 agency text not null, name text not null, express boolean not null default false, due_on date not null,
 status text not null default 'pendiente' check(status in ('pendiente','aprobado','negado')),
 decided_by uuid, decided_at timestamptz, note text, document_id uuid references docs.documents(id), version_id uuid references docs.document_versions(id),
 check((status='pendiente')=(decided_by is null)), check((decided_by is null)=(decided_at is null)), check(status<>'negado' or note is not null), unique(request_id,agency,name));
select core.register_table('customs.export_permits','delegada','customs_case','case_id');
create index export_permit_case on customs.export_permits(case_id);
-- Art. 11: vencidos los tres días hábiles sin respuesta el permiso se entiende aprobado, salvo mandato legal expreso.
create view customs.export_permit_state with(security_invoker=true) as
select p.*,case when p.status='pendiente' and not p.express and p.due_on<(now() at time zone 'America/Caracas')::date then 'aprobado_por_silencio' else p.status end effective
from customs.export_permits p;
grant select on customs.export_permit_state to agd_app;
create table customs.conformity_acts (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), request_id uuid not null unique references customs.inspection_requests(id),
 number text not null unique, result text not null check(result in ('conforme','no_conforme')), packages numeric(18,4) not null check(packages>0), weight_kg numeric(18,4) not null check(weight_kg>0),
 seal_number text not null, guard_name text not null, guard_national_id text not null, notes text, late boolean not null,
 recorded_by uuid not null, recorded_name text not null, chain_closed_at timestamptz, chain_closed_by uuid,
 check(result='conforme' or notes is not null), check((chain_closed_at is null)=(chain_closed_by is null)), check(chain_closed_at is null or result='conforme'));
select core.register_table('customs.conformity_acts','delegada','customs_case','case_id');
create index conformity_act_case on customs.conformity_acts(case_id);
create table customs.conformity_photos (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), act_id uuid not null references customs.conformity_acts(id),
 caption text not null, document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id), unique(act_id,version_id));
select core.register_table('customs.conformity_photos','delegada','customs_case','case_id');
create trigger inalterable before update or delete on customs.conformity_photos for each row execute function customs.reject_change();
create function customs.guard_conformity_act() returns trigger language plpgsql as $$
declare open_fields text[] := array['chain_closed_at','chain_closed_by','updated_at','row_version'];
begin
 if tg_op='UPDATE' and old.chain_closed_at is null and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields then return new; end if;
 raise exception 'acta de conformidad inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.conformity_acts for each row execute function customs.guard_conformity_act();

-- Comprobaciones propias de cada destino aduanero antes de registrar la DUA.
create function customs.procedure_checks(did uuid) returns table(ok boolean,title text,detail text) language plpgsql stable as $$
declare d customs.declarations%rowtype; today date := (now() at time zone 'America/Caracas')::date;
 t customs.transit_operations%rowtype; g customs.transit_guarantees%rowtype; needed numeric; rate numeric; room customs.guarantee_balances%rowtype;
 a record; w customs.bonded_accounts%rowtype; b customs.bonded_balances%rowtype; p customs.declarations%rowtype; excess text; missing text; returned numeric;
begin
 select * into strict d from customs.declarations where id=did;
 if d.kind<>'DUA' then return; end if;
 if d.procedure='exportacion' then
  return query select exists(select from customs.exporters e where e.organization_id=d.organization_id and e.counterparty_org_id=d.counterparty_org_id and e.status='vigente'),'Exportador inscrito en VUCE',null::text;
  select string_agg(distinct l.tariff_code,', ') into missing from customs.declaration_lines l where l.declaration_id=did and not exists(
   select from customs.export_products x join customs.exporters e on e.id=x.exporter_id where e.organization_id=d.organization_id and e.counterparty_org_id=d.counterparty_org_id
   and e.status='vigente' and x.status='vigente' and x.tariff_code=l.tariff_code);
  return query select missing is null,'Productos en el portafolio aprobado',missing;
  select c.number,c.packages,c.weight_kg into a from customs.conformity_acts c join customs.inspection_requests r on r.id=c.request_id where r.bl_id=d.bl_id and r.status='ejecutado';
  return query select a.number is not null,'Acta de Conformidad del Acto Único',a.number;
  return query select coalesce(a.packages=d.packages and a.weight_kg=d.gross_weight_kg,false),'Bultos y peso iguales al Acta de Conformidad',
   case when a.number is not null then a.packages::float8||' bultos · '||a.weight_kg::float8||' kg' end;
 elsif d.procedure='transito' then
  select * into t from customs.transit_operations where declaration_id=did;
  return query select t.id is not null,'Operación de tránsito preparada',case when t.id is not null then d.office_code||' → '||t.destination_office||' · '||t.vehicle_plate end;
  if t.id is null then return; end if;
  select * into g from customs.transit_guarantees where id=t.guarantee_id;
  select * into room from customs.guarantee_balances where guarantee_id=g.id;
  return query select room.usable,'Garantía aprobada y vigente',g.number||' hasta '||to_char(g.valid_until,'DD/MM/YYYY');
  needed := fiscal.suspended_taxes(did); rate := core.rate_on(d.currency,g.currency,today);
  return query select coalesce(room.available>=round(needed*rate,2),false),'La garantía cubre los tributos en suspenso',
   case when needed is null then 'Falta una regla única de arancel' when rate is null then 'Falta la tasa de cambio entre '||d.currency||' y '||g.currency
    else 'Necesita '||round(needed*rate,2)||' y quedan '||room.available||' '||g.currency end;
 elsif d.ex_warehouse then
  select * into w from customs.bonded_accounts where entry_id=d.previous_id;
  select * into b from customs.bonded_balances where account_id=w.id;
  return query select w.id is not null,'Cuenta suspensiva abierta',w.number;
  return query select coalesce(d.packages<=b.available,false),'Bultos dentro del saldo de la cuenta',b.available::float8||' disponibles';
  select string_agg(coalesce(s.description,l.description)||' · quedan '||coalesce(s.available,0)::float8,' · ') into excess from customs.declaration_lines l
  left join customs.bonded_line_balances s on s.account_id=w.id and s.line_no=l.source_line where l.declaration_id=did and l.quantity>coalesce(s.available,0);
  return query select excess is null,'Partidas dentro del saldo de la cuenta',excess;
  return query select coalesce((d.packages=b.available)=not exists(select from customs.bonded_line_balances s where s.account_id=w.id
   and s.available>coalesce((select sum(l.quantity) from customs.declaration_lines l where l.declaration_id=did and l.source_line=s.line_no),0)),false),
   'Bultos y partidas se agotan a la vez',null::text;
 elsif d.procedure='reimportacion' then
  select * into p from customs.declarations where id=d.previous_id;
  return query select p.procedure='exportacion' and p.status='validada' and p.consignee_tax_id=d.consignee_tax_id,'DUA de exportación precedente',p.registry_number;
  select string_agg(distinct l.tariff_code,', ') into missing from customs.declaration_lines l where l.declaration_id=did
  and not exists(select from customs.final_lines x where x.declaration_id=p.id and x.tariff_code=l.tariff_code);
  return query select missing is null,'Mismos códigos que se exportaron',missing;
  select coalesce(sum(x.packages),0) into returned from customs.declarations x where x.previous_id=p.id and x.id<>did and x.status in ('registrada','validada');
  return query select returned+d.packages<=p.packages,'No regresa más de lo exportado',(p.packages-returned)::float8||' bultos pendientes de regreso';
 end if;
end $$;

-- Bultos sobrantes: el porteador (art. 16) o el consolidador (art. 29) piden reembarcarlos; decide la terminal que los custodia.
create table customs.reshipments (
 id uuid primary key default uuidv7(), manifest_id uuid not null references customs.manifests(id), requester_org_id uuid not null references core.organizations(id),
 number text not null unique, goods text not null, packages numeric(18,4) not null check(packages>0), uom_code text not null references core.uom(code),
 weight_kg numeric(18,4) not null check(weight_kg>0), found_on date not null, report_due_on date not null, due_on date not null, late boolean not null,
 status text not null default 'solicitado' check(status in ('solicitado','autorizado','negado','reembarcado')),
 requested_by uuid not null, decided_by uuid, decided_at timestamptz, decision_note text, shipped_on date, voyage text,
 check((status='solicitado')=(decided_by is null)), check((decided_by is null)=(decided_at is null)), check(status<>'negado' or decision_note is not null),
 check(num_nonnulls(shipped_on,voyage) in (0,2)), check((status='reembarcado')=(shipped_on is not null)));
select core.register_table('customs.reshipments','bilateral');
create index reshipment_manifest on customs.reshipments(manifest_id);
create policy solicitante on customs.reshipments for select to agd_app using(requester_org_id=core.current_org());
create function customs.guard_reshipment() returns trigger language plpgsql as $$
declare open_fields text[] := array['status','decided_by','decided_at','decision_note','shipped_on','voyage','updated_at','row_version'];
begin
 if tg_op='UPDATE' and old.status||'>'||new.status in ('solicitado>autorizado','solicitado>negado','autorizado>reembarcado')
 and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields then return new; end if;
 raise exception 'reembarque inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.reshipments for each row execute function customs.guard_reshipment();

-- El agente con mandato vigente ve las garantías y el registro VUCE de su cliente.
do $$ declare t text; begin
 foreach t in array array['customs.transit_guarantees','customs.guarantee_movements','customs.exporters','customs.exporter_documents','customs.export_products'] loop
  execute format('create policy representante on %s for select to agd_app using(exists(select from customs.mandates m
   where m.organization_id=%s.organization_id and m.counterparty_org_id=%s.counterparty_org_id and m.agent_org_id=core.current_org() and core.mandate_active(m.id)))',t,t,t);
 end loop;
 foreach t in array array['customs.bonded_accounts','customs.transit_guarantees','customs.transit_operations','customs.guarantee_movements','customs.exporters','customs.exporter_documents',
  'customs.export_products','customs.inspection_requests','customs.export_permits','customs.conformity_acts','customs.conformity_photos','customs.reshipments'] loop
  execute format('drop policy borrar on %s',t);
 end loop;
 foreach t in array array['customs.bonded_accounts','customs.transit_operations','customs.inspection_requests','customs.export_permits','customs.conformity_acts','customs.conformity_photos'] loop
  execute format('create policy active_case on %s as restrictive for select to agd_app using(organization_id=core.current_org() or counterparty_org_id=core.current_org() or exists(select from customs.customs_cases c where c.id=case_id))',t);
 end loop;
end $$;

set local role agd_app;
select set_config('app.mode','platform',true);
insert into customs.deadline_rules(code,name,amount,unit,legal_source) values
 ('BOND','Permanencia máxima en depósito In Bond',365,'dias','Arts. 89 y ss. del Reglamento de regímenes especiales'),
 ('VUCE_SOLICITUD','Solicitar el Acto Único antes del embarque',10,'dias','Decreto N.° 5.191'),
 ('VUCE_PERMISO','Respuesta de los entes; después se entiende aprobado',3,'habiles','Art. 11 Decreto N.° 5.191'),
 ('VUCE_ACTO','Ejecutar el Acto Único programado',24,'horas','Decreto N.° 5.191'),
 ('DUA_EXPORTACION','Transmitir la DUA de exportación tras el Acto Único',5,'habiles','Decreto N.° 5.191'),
 ('SOBRANTE_REPORTE','Reportar faltantes y sobrantes',1,'habiles','Art. 28 LOA'),
 ('REEMBARQUE','Solicitar el reembarque de bultos sobrantes',5,'habiles','Arts. 16 y 29 LOA');
reset role;
select set_config('app.mode','',true);
