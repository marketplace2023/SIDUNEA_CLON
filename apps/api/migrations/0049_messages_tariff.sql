-- Mensajes electrónicos entre actores (EDIFACT, X12 y XML) y arancel de aduanas en línea.
-- Los mensajes sustituyen los avisos COARRI pegados a mano y los intentos y acuses CODECO que la puerta anotaba por su contraparte.
-- El arancel sustituye las reglas tributarias por prefijo.
do $$ begin
 if exists(select from tos.coarri_evidence) or exists(select from tos.codeco_notices) then
  raise exception 'Hay avisos COARRI o CODECO del modelo anterior. Respáldalos y trasládalos antes de aplicar esta migración.'; end if;
 if exists(select from fiscal.tax_rule_versions where concept='arancel') then
  raise exception 'Hay reglas de arancel por prefijo. Trasládalas a una edición del arancel antes de aplicar esta migración.'; end if;
end $$;

-- Emisor = organización; receptor = contraparte. La entrega es interna, en la misma transacción que la produce.
create table ops.messages (
 id uuid primary key default uuidv7(), standard text not null check(standard in ('edifact','x12','xml')),
 type text not null check(type in ('CALINF','COPRAR','COARRI','CODECO','CUSRES','940','943','944','945','846','856','810')),
 reference text not null check(length(reference) between 1 and 70), function text not null default 'original' check(function in ('original','sustitucion')),
 -- «thread» identifica el asunto: dos envíos del mismo hilo son versiones y solo la última queda viva.
 thread text not null, replaces_id uuid references ops.messages(id), subject_type text not null, subject_id uuid, title text not null,
 body text not null check(length(body) between 1 and 2000000), data jsonb not null default '{}',
 status text not null default 'entregado' check(status in ('entregado','aceptado','rechazado','sustituido')),
 answered_at timestamptz, answered_by uuid, reason text,
 check((function='sustitucion')=(replaces_id is not null)), check((answered_at is null)=(answered_by is null)),
 check(status not in ('aceptado','rechazado') or answered_at is not null), check(status<>'rechazado' or reason is not null));
select core.register_table('ops.messages','bilateral');
alter table ops.messages alter column counterparty_org_id set not null, add unique(organization_id,type,reference);
drop policy borrar on ops.messages;
create unique index message_live on ops.messages(organization_id,counterparty_org_id,type,thread) where status in ('entregado','aceptado');
create index message_subject on ops.messages(subject_id,type);
create function ops.guard_message() returns trigger language plpgsql as $$
declare open_fields text[] := array['status','answered_at','answered_by','reason','updated_at','row_version'];
begin
 if tg_op='UPDATE' and to_jsonb(old)-open_fields=to_jsonb(new)-open_fields
 and (old.status='entregado' or (old.status='aceptado' and new.status='sustituido')) then return new; end if;
 raise exception 'mensaje inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on ops.messages for each row execute function ops.guard_message();

-- La escala nace del aviso CALINF de la naviera. El plan de estiba, de sus listas COPRAR.
alter table tos.vessel_calls add column announcement_id uuid references ops.messages(id), add column carrier_org_id uuid references core.organizations(id),
 add column manifest_id uuid references customs.manifests(id);
alter table tos.container_visits add column coarri_id uuid references ops.messages(id);
alter table tos.transfer_orders drop column coarri_evidence_id;
alter table tos.transfer_orders add check((coarri_reference is null)=(coarri_voyage is null)), add check(coarri_seal is null or coarri_reference is not null);
drop table tos.codeco_attempts;
drop table tos.codeco_notices;
drop table tos.coarri_evidence;

-- La lista de descarga necesita el tipo ISO; la clase de carga decide en qué bloque del patio cabe.
alter table customs.manifest_containers add column iso_type text check(iso_type ~ '^[24L][A-Z0-9]{3}$'),
 add column cargo_class text not null default 'GENERAL' check(length(cargo_class) between 1 and 48);

-- Levante de un contenedor manifestado: todos sus conocimientos finales tienen un pase de salida que sigue valiendo.
grant select on customs.duty_state to agd_security;
create function core.container_clearance(mid uuid, container text) returns text language sql stable security definer set search_path='' as $$
 select case when core.manifest_role(mid) is null then null when count(*)=0 then 'no_manifestado' when bool_and(x.live) then 'liberado' else 'pendiente' end
 from (select exists(select from customs.bills_of_lading b join customs.customs_cases c on c.id=b.case_id join core.organizations o on o.id=c.counterparty_org_id
   join customs.exit_passes p on p.bl_id=b.id join customs.duty_state s on s.declaration_id=p.declaration_id and s.settled
   where b.number=h.number and regexp_replace(upper(h.consignee_tax_id),'[^A-Z0-9]','','g')=regexp_replace(upper(o.tax_id),'[^A-Z0-9]','','g')) live
  from customs.manifest_containers k join customs.manifest_bills m on m.id=k.bill_id
  join customs.manifest_bills h on h.manifest_id=m.manifest_id and (h.parent_id=m.id or (h.id=m.id and not exists(select from customs.manifest_bills child where child.parent_id=m.id)))
  where k.manifest_id=mid and k.number=container) x
$$;
alter function core.container_clearance(uuid,text) owner to agd_security;
-- A qué terminal hay que avisar cuando un expediente recibe su pase de salida.
create function core.exit_notices(cid uuid) returns table(pass_id uuid,number text,valid boolean,terminal_id uuid,manifest_id uuid,registry text,voyage text,bill text,packages numeric,uom text,containers jsonb)
language sql stable security definer set search_path='' as $$
 select p.id,p.number,s.settled,m.counterparty_org_id,m.id,m.registry_number,m.voyage,b.number,p.quantity,p.uom_code,
  coalesce((select jsonb_agg(distinct k.number) from customs.manifest_containers k where k.bill_id in (h.id,h.parent_id)),'[]')
 from customs.exit_passes p join customs.duty_state s on s.declaration_id=p.declaration_id join customs.bills_of_lading b on b.id=p.bl_id
 cross join lateral core.case_transport(p.case_id) t join customs.manifests m on m.id=t.manifest_id
 join customs.manifest_bills h on h.manifest_id=m.id and h.number=b.number
 where p.case_id=cid and t.bl_id=b.id and t.consignee_ok and m.counterparty_org_id is not null and p.organization_id=core.current_org()
$$;
alter function core.exit_notices(uuid) owner to agd_security;

-- Arancel de aduanas por ediciones. Una partida puede no llevar tarifa: la toma de la más específica que la tenga.
create table fiscal.tariff_editions (
 id uuid primary key default uuidv7(), name text not null, legal_source text not null check(length(trim(legal_source))>0),
 valid_from date not null, valid_until date, status text not null default 'borrador' check(status in ('borrador','vigente','reemplazada')),
 drafted_by uuid not null, approved_by uuid, check(valid_until is null or valid_until>=valid_from),
 check((status='borrador')=(approved_by is null)), check(approved_by<>drafted_by));
select core.register_table('fiscal.tariff_editions','publicable');
alter table fiscal.tariff_editions add constraint una_edicion_por_dia
 exclude using gist(organization_id with =,daterange(valid_from,valid_until,'[]') with &&) where (status<>'borrador');
create table fiscal.tariff_lines (
 id uuid primary key default uuidv7(), edition_id uuid not null references fiscal.tariff_editions(id) on delete cascade,
 code text not null check(code ~ '^[0-9]{2,10}$'), description text not null check(length(trim(description))>0), unit text,
 rate numeric(9,6) check(rate>=0), unique(edition_id,code));
select core.register_table('fiscal.tariff_lines','publicable');
create index tariff_code on fiscal.tariff_lines(code text_pattern_ops);
create function fiscal.guard_tariff() returns trigger language plpgsql as $$
begin
 if tg_table_name='tariff_lines' then
  perform 1 from fiscal.tariff_editions where id=coalesce(new.edition_id,old.edition_id) and status='borrador' for share;
  if not found and not (tg_op='UPDATE' and to_jsonb(old)-'is_public'=to_jsonb(new)-'is_public') then raise exception 'edición publicada inalterable' using errcode='23514'; end if;
 elsif old.status<>'borrador' and (tg_op='DELETE' or to_jsonb(old)-array['status','valid_until','updated_at','row_version']<>to_jsonb(new)-array['status','valid_until','updated_at','row_version']) then
  raise exception 'edición publicada inalterable' using errcode='23514';
 end if;
 return coalesce(new,old);
end $$;
create trigger inalterable before insert or update or delete on fiscal.tariff_lines for each row execute function fiscal.guard_tariff();
create trigger inalterable before update or delete on fiscal.tariff_editions for each row execute function fiscal.guard_tariff();

create function fiscal.tariff_published(org uuid, day date) returns boolean language sql stable as $$
 select exists(select from fiscal.tariff_editions where organization_id=org and status<>'borrador' and day between valid_from and coalesce(valid_until,'infinity'))
$$;
create function fiscal.tariff_known(org uuid, day date, tariff text) returns boolean language sql stable as $$
 select exists(select from fiscal.tariff_lines l join fiscal.tariff_editions e on e.id=l.edition_id where e.organization_id=org and e.status<>'borrador'
  and day between e.valid_from and coalesce(e.valid_until,'infinity') and tariff like l.code||'%')
$$;
create function fiscal.tariff_rate(org uuid, day date, tariff text) returns table(line_id uuid,rate numeric) language sql stable as $$
 select l.id,l.rate from fiscal.tariff_lines l join fiscal.tariff_editions e on e.id=l.edition_id where e.organization_id=org and e.status<>'borrador'
  and day between e.valid_from and coalesce(e.valid_until,'infinity') and tariff like l.code||'%' and l.rate is not null order by length(l.code) desc limit 1
$$;

-- El arancel deja de ser una regla. Cada renglón de la liquidación cita su regla o su partida, nunca ambas.
alter table fiscal.tax_rule_versions drop constraint tax_rule_versions_concept_check,
 add constraint tax_rule_versions_concept_check check(concept in ('tasa','iva','retencion_iva','retencion_islr','igtf','otro','unidad_tributaria')), drop column applies_to;
alter table fiscal.liquidation_lines add column concept text;
update fiscal.liquidation_lines l set concept=t.concept from fiscal.tax_rule_versions t where t.id=l.rule_id;
alter table fiscal.liquidation_lines alter column concept set not null, alter column rule_id drop not null,
 add column tariff_line_id uuid references fiscal.tariff_lines(id), add check(num_nonnulls(rule_id,tariff_line_id)=1);
drop function fiscal.duty_rules(uuid,uuid,uuid,date);
create function fiscal.duty_rules(did uuid, act uuid, org uuid, day date) returns table(line_id uuid,tariff text,cif numeric,tariff_line_id uuid,rate numeric) language sql stable as $$
 select l.line_id,l.tariff,l.cif,r.line_id,r.rate from fiscal.taxable_lines(did,act) l left join lateral fiscal.tariff_rate(org,day,l.tariff) r on true
$$;
create or replace function fiscal.tax_on(org uuid, day date, tariff text, value numeric) returns numeric language sql stable as $$
 with rules as (select * from fiscal.tax_rule_versions t where t.organization_id=org and t.approved_by is not null and day between t.valid_from and coalesce(t.valid_until,'infinity')),
 duty as (select coalesce((select value*rate/100 from fiscal.tariff_rate(org,day,tariff)),0) x),
 fee as (select coalesce((select value*rate/100 from rules where concept='tasa' and rate is not null limit 1),0) x)
 select round(duty.x+fee.x+coalesce((select case base_formula when 'cif' then value when 'cif_mas_arancel' then value+duty.x else value+duty.x+fee.x end*rate/100
  from rules where concept='iva' and rate is not null limit 1),0),2) from duty,fee
$$;
create or replace function fiscal.suspended_taxes(did uuid, act uuid default null) returns numeric language sql stable as $$
 select case when bool_or(r.rate is null) then null else sum(fiscal.tax_on(d.organization_id,(now() at time zone 'America/Caracas')::date,r.tariff,r.cif)) end
 from customs.declarations d cross join lateral fiscal.duty_rules(did,act,d.organization_id,(now() at time zone 'America/Caracas')::date) r where d.id=did
$$;
create or replace function fiscal.assess(did uuid, uid uuid, act uuid default null) returns text language plpgsql as $$
declare d customs.declarations%rowtype; day date; run uuid; pending text; value numeric;
 duty numeric; fee numeric := 0; vat fiscal.tax_rule_versions%rowtype; charge fiscal.tax_rule_versions%rowtype; n int; base numeric;
begin
 select * into strict d from customs.declarations where id=did;
 select coalesce(max(calculated_on),(now() at time zone 'America/Caracas')::date) into day from fiscal.liquidation_runs where declaration_id=did and act_id is null;
 select sum(cif) into strict value from fiscal.taxable_lines(did,act);
 select string_agg(distinct x.tariff,', ') into pending from fiscal.taxable_lines(did,act) x
 where fiscal.tariff_published(d.organization_id,day) and not fiscal.tariff_known(d.organization_id,day,x.tariff);
 if pending is not null then return 'El arancel vigente no contiene el código '||pending||'.'; end if;
 -- Solo la importación y la nacionalización pagan. Los demás destinos guardan un cálculo en cero que recibe las multas.
 if d.procedure not in ('importacion','nacionalizacion') then
  insert into fiscal.liquidation_runs(organization_id,counterparty_org_id,code,case_id,declaration_id,act_id,currency,calculated_on,cif,total,calculated_by)
  values(d.organization_id,d.counterparty_org_id,'LIQ-'||d.registry_number||case when act is null then '' else '-R' end,d.case_id,did,act,d.currency,day,value,0,uid);
  return null;
 end if;
 select string_agg(distinct tariff,', ') into pending from fiscal.duty_rules(did,act,d.organization_id,day) where rate is null;
 if pending is not null then return 'El arancel vigente no tiene tarifa para '||pending||'.'; end if;
 select count(*) into n from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='iva' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if n<>1 then return case n when 0 then 'Falta una regla de IVA vigente.' else 'Hay más de una regla de IVA vigente.' end; end if;
 select count(*) into n from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='tasa' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if n>1 then return 'Hay más de una tasa aduanera vigente.'; end if;
 if exists(select from fiscal.tax_rule_versions t where t.organization_id=d.organization_id and t.concept in ('iva','tasa') and t.approved_by is not null
  and day between t.valid_from and coalesce(t.valid_until,'infinity') and t.currency<>d.currency) then
  return 'El monto fijo de una regla usa una moneda distinta de la declaración.'; end if;
 insert into fiscal.liquidation_runs(organization_id,counterparty_org_id,code,case_id,declaration_id,act_id,currency,calculated_on,cif,total,calculated_by)
 values(d.organization_id,d.counterparty_org_id,'LIQ-'||d.registry_number||case when act is null then '' else '-R' end,d.case_id,did,act,d.currency,day,value,0,uid) returning id into run;
 insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,tariff_line_id,concept,sequence,base_amount,rate,amount)
 select d.organization_id,d.counterparty_org_id,d.case_id,run,r.tariff_line_id,'arancel',row_number() over(order by min(r.tariff)),sum(r.cif),r.rate,round(sum(r.cif)*r.rate/100,2)
 from fiscal.duty_rules(did,act,d.organization_id,day) r group by r.tariff_line_id,r.rate;
 select sum(amount),count(*) into duty,n from fiscal.liquidation_lines where run_id=run;
 select * into charge from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='tasa' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 if found then
  n := n+1; fee := coalesce(charge.fixed_amount,round(value*charge.rate/100,2));
  insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,concept,sequence,base_amount,rate,amount)
  values(d.organization_id,d.counterparty_org_id,d.case_id,run,charge.id,'tasa',n,case when charge.base_formula='fijo' then 0 else value end,charge.rate,fee);
 end if;
 select * into strict vat from fiscal.tax_rule_versions where organization_id=d.organization_id and concept='iva' and approved_by is not null and day between valid_from and coalesce(valid_until,'infinity');
 base := case vat.base_formula when 'fijo' then 0 when 'cif' then value when 'cif_mas_arancel' then value+duty else value+duty+fee end;
 insert into fiscal.liquidation_lines(organization_id,counterparty_org_id,case_id,run_id,rule_id,concept,sequence,base_amount,rate,amount)
 values(d.organization_id,d.counterparty_org_id,d.case_id,run,vat.id,'iva',n+1,base,vat.rate,coalesce(vat.fixed_amount,round(base*vat.rate/100,2)));
 update fiscal.liquidation_runs set total=(select sum(amount) from fiscal.liquidation_lines where run_id=run) where id=run;
 return null;
end $$;
CREATE OR REPLACE FUNCTION customs.issue_bulletin(did uuid)
 RETURNS uuid
 LANGUAGE plpgsql
AS $$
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
 from (select l.concept,min(l.sequence) place,sum(case when l.run_id=final.id then l.amount else -l.amount end) amount
  from fiscal.liquidation_lines l where l.run_id in (final.id,first.id) and taxes>0 group by l.concept) x where amount<>0;
 select content||coalesce(jsonb_agg(jsonb_build_object('form','00086','concept','multa '||letter,'amount',amount::text) order by number),'[]') into content
 from customs.fines where declaration_id=did and status='emitida' and bulletin_id is null;
 insert into fiscal.liquidation_bulletins(organization_id,counterparty_org_id,case_id,declaration_id,run_id,number,kind,currency,lines,taxes,fines)
 values(d.organization_id,d.counterparty_org_id,d.case_id,did,final.id,core.next_registry(d.office_code,'L'),form,d.currency,content,taxes,penalties) returning id into result;
 update customs.fines set bulletin_id=result where declaration_id=did and status='emitida' and bulletin_id is null;
 return result;
end $$;
