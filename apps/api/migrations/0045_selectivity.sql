-- Selectividad (MODSEL): matriz de riesgo versionada, canal asignado al validar la DUA y liberación del reconocedor.
-- Sustituye los hechos manuales de canal y reconocimiento.
do $$ begin
 if exists(select from customs.official_status_events where kind in ('canal','reconocimiento'))
 or exists(select from customs.declarations where status='validada') then
  raise exception 'Hay canales manuales o DUA validadas sin canal. Respáldalos y trasládalos antes de aplicar esta migración.';
 end if;
end $$;
alter table customs.official_status_events drop column channel;
alter table customs.official_status_events drop constraint official_status_events_kind_check,
 add check(kind in ('levante','retencion','levantamiento_retencion','otro'));
alter table customs.registry_counters drop constraint registry_counters_kind_check, add check(kind in ('M','A','C','R'));

create table customs.risk_matrices (
 id uuid primary key default uuidv7(), version_no int not null,
 status text not null default 'borrador' check(status in ('borrador','vigente','reemplazada')),
 blue_from int not null, yellow_from int not null, red_from int not null,
 source text not null, drafted_by uuid not null, approved_by uuid, approved_at timestamptz,
 check(0<blue_from and blue_from<yellow_from and yellow_from<red_from),
 check((status='borrador')=(approved_by is null)), check((approved_by is null)=(approved_at is null)), check(approved_by<>drafted_by));
select core.register_table('customs.risk_matrices','propia');
alter table customs.risk_matrices add unique(organization_id,version_no);
create unique index risk_matrix_active on customs.risk_matrices(organization_id,status) where status in ('borrador','vigente');

create table customs.risk_rules (
 id uuid primary key default uuidv7(), matrix_id uuid not null references customs.risk_matrices(id) on delete cascade, line_no int not null,
 criterion text not null check(criterion in ('arancel','origen','procedencia','consignatario','agente','valor','valoracion','extemporanea','sin_dai','permiso','primera','discrepancia','aleatorio')),
 value text, currency text references core.currencies(code), points int not null check(points between 0 and 100),
 min_channel text check(min_channel in ('azul','amarillo','rojo')),
 check((criterion in ('arancel','origen','procedencia','consignatario','agente','valor','aleatorio'))=(value is not null)),
 check((criterion='valor')=(currency is not null)), check(points>0 or min_channel is not null), unique(matrix_id,line_no));
select core.register_table('customs.risk_rules','propia');

create function customs.guard_risk_matrix() returns trigger language plpgsql as $$
begin
 if old.status='borrador' then return coalesce(new,old); end if;
 if tg_op='UPDATE' and old.status='vigente' and new.status='reemplazada'
 and to_jsonb(old)-array['status','updated_at','row_version'] = to_jsonb(new)-array['status','updated_at','row_version'] then return new; end if;
 raise exception 'matriz publicada inalterable' using errcode='23514';
end $$;
create trigger inalterable before update or delete on customs.risk_matrices for each row execute function customs.guard_risk_matrix();
create function customs.guard_risk_rule() returns trigger language plpgsql as $$
begin
 if exists(select from customs.risk_matrices where id=coalesce(new.matrix_id,old.matrix_id) and status<>'borrador') then
  raise exception 'matriz publicada inalterable' using errcode='23514';
 end if;
 return coalesce(new,old);
end $$;
create trigger inalterable before insert or update or delete on customs.risk_rules for each row execute function customs.guard_risk_rule();

-- El puntaje y los motivos son reservados: solo los ve el AGD. El declarante ve el canal en customs.selectivity.
create table customs.risk_evaluations (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null unique references customs.declarations(id), matrix_id uuid not null references customs.risk_matrices(id),
 score int not null, channel text not null check(channel in ('verde','azul','amarillo','rojo')), reasons jsonb not null,
 audited_at timestamptz, audited_by uuid, audit_result text check(audit_result in ('conforme','hallazgo')), audit_note text,
 check(num_nonnulls(audited_at,audited_by,audit_result,audit_note) in (0,4)));
select core.register_table('customs.risk_evaluations','propia');
drop policy borrar on customs.risk_evaluations;
create index risk_evaluation_case on customs.risk_evaluations(case_id);

create table customs.selectivity (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 declaration_id uuid not null unique references customs.declarations(id), reference text not null unique,
 channel text not null check(channel in ('verde','azul','amarillo','rojo')), assigned_at timestamptz not null default now(),
 inspector_id uuid references core.users(id), inspector_name text,
 released_at timestamptz, released_by uuid, release_note text,
 official_channel text check(official_channel in ('verde','azul','amarillo','rojo')), official_document_id uuid references docs.documents(id),
 check((inspector_id is null)=(inspector_name is null)), check(channel in ('amarillo','rojo') or (released_at is not null and inspector_id is null)),
 check((released_by is null)=(release_note is null)), check(channel in ('verde','azul') or (released_at is null)=(released_by is null)),
 check((official_channel is null)=(official_document_id is null)));
select core.register_table('customs.selectivity','delegada','customs_case','case_id');
drop policy borrar on customs.selectivity;
create index selectivity_case on customs.selectivity(case_id);
create index selectivity_pending on customs.selectivity(inspector_id) where released_at is null;
create function customs.guard_selectivity() returns trigger language plpgsql as $$
declare open_fields text[] := array['inspector_id','inspector_name','released_at','released_by','release_note','official_channel','official_document_id','updated_at','row_version'];
begin
 if to_jsonb(old)-open_fields is distinct from to_jsonb(new)-open_fields
 or (old.released_at is not null and (old.released_at,old.released_by,old.release_note,old.inspector_id) is distinct from (new.released_at,new.released_by,new.release_note,new.inspector_id))
 or (old.official_channel is not null and old.official_channel is distinct from new.official_channel) then
  raise exception 'canal inalterable' using errcode='23514';
 end if;
 return new;
end $$;
create trigger inalterable before update on customs.selectivity for each row execute function customs.guard_selectivity();

-- Reconocedores activos de la organización, con su carga pendiente.
grant select(id,full_name,status) on core.users to agd_security;
grant select on core.role_permissions to agd_security;
create function core.customs_inspectors() returns table(id uuid,name text,pending bigint)
language sql stable security definer set search_path='' as $$
 select u.id,u.full_name,(select count(*) from customs.selectivity s where s.inspector_id=u.id and s.organization_id=core.current_org() and s.released_at is null)
 from core.users u where u.status='activo' and exists(select from core.memberships m join core.role_permissions p on p.role_id=m.role_id
  where m.user_id=u.id and m.organization_id=core.current_org() and m.status='activa' and coalesce(m.valid_until,'infinity')>now() and p.permission_code='customs.inspection.perform')
$$;
alter function core.customs_inspectors() owner to agd_security;
create function core.case_agent_tax(cid uuid) returns text language sql stable security definer set search_path='' as $$
 select o.tax_id from customs.customs_cases c join core.organizations o on o.id=c.agent_org_id where c.id=cid and c.organization_id=core.current_org()
$$;
alter function core.case_agent_tax(uuid) owner to agd_security;

-- Aplica la matriz vigente y guarda puntaje y motivos. Devuelve el canal, o null si no hay matriz publicada.
create function customs.evaluate_risk(did uuid) returns text language plpgsql as $$
declare d customs.declarations%rowtype; m customs.risk_matrices%rowtype; total int; forced int; hits jsonb; result text;
 levels constant text[] := array['verde','azul','amarillo','rojo']; draw numeric := random()*100;
begin
 select * into strict d from customs.declarations where id=did;
 select * into m from customs.risk_matrices where organization_id=d.organization_id and status='vigente' for share;
 if not found then return null; end if;
 select coalesce(sum(r.points),0),coalesce(max(array_position(levels,r.min_channel)),1),
  coalesce(jsonb_agg(jsonb_build_object('criterion',r.criterion,'value',r.value,'currency',r.currency,'points',r.points,'minChannel',r.min_channel) order by r.line_no),'[]')
 into total,forced,hits
 from customs.risk_rules r where r.matrix_id=m.id and case r.criterion
  when 'arancel' then exists(select from customs.declaration_lines l where l.declaration_id=did and l.tariff_code like r.value||'%')
  when 'origen' then d.origin_country=r.value
  when 'procedencia' then d.provenance_country=r.value
  when 'consignatario' then regexp_replace(upper(d.consignee_tax_id),'[^A-Z0-9]','','g')=regexp_replace(upper(r.value),'[^A-Z0-9]','','g')
  when 'agente' then regexp_replace(upper(core.case_agent_tax(d.case_id)),'[^A-Z0-9]','','g')=regexp_replace(upper(r.value),'[^A-Z0-9]','','g')
  when 'valor' then d.currency=r.currency and d.cif>=r.value::numeric
  when 'valoracion' then d.valuation_method>1
  when 'extemporanea' then coalesce(d.late,false) or exists(select from customs.declarations a where a.id=d.dai_id and a.late)
  when 'sin_dai' then d.dai_exemption is not null
  when 'permiso' then exists(select from customs.case_requirements q where q.case_id=d.case_id and q.permit_id is not null)
  when 'primera' then not exists(select from customs.declarations p where p.organization_id=d.organization_id and p.id<>did and p.bl_id<>d.bl_id
   and p.status='validada' and p.consignee_tax_id=d.consignee_tax_id)
  when 'discrepancia' then exists(select from customs.case_discrepancies x where x.case_id=d.case_id and x.status in ('abierta','aceptada'))
  when 'aleatorio' then draw<r.value::numeric end;
 result := levels[greatest(forced,case when total>=m.red_from then 4 when total>=m.yellow_from then 3 when total>=m.blue_from then 2 else 1 end)];
 insert into customs.risk_evaluations(organization_id,case_id,declaration_id,matrix_id,score,channel,reasons)
 values(d.organization_id,d.case_id,did,m.id,total,result,hits);
 return result;
end $$;
-- Canal definitivo de la DUA. El reconocedor con menos carga recibe los canales amarillo y rojo.
create function customs.assign_channel(did uuid) returns text language plpgsql as $$
declare result text := customs.evaluate_risk(did); who uuid; who_name text;
begin
 if result is null then return null; end if;
 if result in ('amarillo','rojo') then
  select id,name into who,who_name from core.customs_inspectors() order by pending,random() limit 1;
 end if;
 insert into customs.selectivity(organization_id,counterparty_org_id,case_id,declaration_id,reference,channel,inspector_id,inspector_name,released_at)
 select organization_id,counterparty_org_id,case_id,id,core.next_registry(office_code,'R'),result,who,who_name,case when result in ('verde','azul') then now() end
 from customs.declarations where id=did;
 return result;
end $$;
