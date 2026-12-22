create table customs.mandates (
 id uuid primary key default uuidv7(), contract_id uuid not null references agd.deposit_contracts(id),
 recinto_id uuid not null references core.recintos(id), contract_code text not null,
 agent_org_id uuid not null references core.organizations(id), agent_name text not null, agent_license text not null,
 powers text[] not null check(cardinality(powers)>0 and powers <@ array['crear','editar']),
 document_id uuid not null references docs.documents(id), version_id uuid not null references docs.document_versions(id),
 valid_from date not null, valid_until date not null check(valid_until>=valid_from),
 status text not null default 'pendiente' check(status in ('pendiente','vigente','revocado')),
 reviewed_by uuid references core.users(id), unique(contract_id,version_id,agent_org_id)
);
create table customs.customs_cases (
 id uuid primary key default uuidv7(), mandate_id uuid not null references customs.mandates(id),
 contract_id uuid not null references agd.deposit_contracts(id), recinto_id uuid not null references core.recintos(id),
 agent_org_id uuid not null references core.organizations(id), code text not null,
 phase smallint not null default 1 check(phase between 1 and 7),
 status text not null default 'no_iniciado' check(status in ('no_iniciado','en_tramite','observado','aprobado','cerrado'))
);
create table customs.bills_of_lading (
 id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
 kind text not null default 'HBL' check(kind='HBL'), number text not null, version_no int not null default 1,
 issuer_name text not null, issued_on date not null, port_of_loading char(5) not null, port_of_discharge char(5) not null,
 goods_description text not null, packages numeric(18,4) not null check(packages>0),
 uom_code text not null references core.uom(code), gross_weight_kg numeric(18,4) not null check(gross_weight_kg>0),
 unique(id,case_id), unique(case_id,number,version_no)
);
create table customs.custody_dossiers (
 id uuid primary key default uuidv7(), custody_id uuid not null references agd.custody_records(id),
 case_id uuid not null references customs.customs_cases(id), bl_id uuid not null,
 custody_code text not null, version_no int not null, proposed_by uuid not null references core.users(id), reviewed_by uuid references core.users(id),
 reviewed_at timestamptz, status text not null default 'propuesto' check(status in ('propuesto','vigente','rechazado','reemplazado')),
 foreign key(bl_id,case_id) references customs.bills_of_lading(id,case_id), unique(custody_id,version_no),
 check(reviewed_by<>proposed_by),check((status='propuesto')=(reviewed_by is null))
);
create unique index one_live_dossier on customs.custody_dossiers(custody_id,status) where status in ('vigente','propuesto');
select core.register_table('customs.mandates','delegada','mandate','id');
select core.register_table('customs.customs_cases','delegada','customs_case','id');
select core.register_table('customs.bills_of_lading','delegada','customs_case','case_id');
select core.register_table('customs.custody_dossiers','delegada','customs_case','case_id');
alter table customs.customs_cases add unique(organization_id,code);
alter table customs.mandates add check(reviewed_by<>created_by);
create index customs_case_mandate on customs.customs_cases(mandate_id);
create index customs_dossier_case on customs.custody_dossiers(case_id);
create index mandate_grants on core.access_grants(source_id) where source_type='mandato';

-- El agente pierde acceso al vencer o sustituirse la evidencia, incluso antes del vencimiento del permiso.
create function core.mandate_active(mid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from customs.mandates m join docs.documents d on d.id=m.document_id
 join docs.document_versions v on v.id=m.version_id and v.document_id=d.id
 where m.id=mid and m.status='vigente' and d.current_version_id=v.id
 and v.status in ('normalizado','en_revision','aprobado')
 and (now() at time zone 'America/Caracas')::date between m.valid_from and least(m.valid_until,v.valid_until)
 and core.current_org() in (m.organization_id,m.counterparty_org_id,m.agent_org_id))
$$;
alter function core.mandate_active(uuid) owner to agd_security;
create policy current_mandate on customs.mandates as restrictive for select to agd_app
 using (core.current_org() in (organization_id,counterparty_org_id) or core.mandate_active(id));
create policy current_case on customs.customs_cases as restrictive for select to agd_app
 using (core.current_org() in (organization_id,counterparty_org_id) or core.mandate_active(mandate_id));
create policy current_bill on customs.bills_of_lading as restrictive for select to agd_app
 using (exists(select 1 from customs.customs_cases c where c.id=case_id));
create policy current_link on customs.custody_dossiers as restrictive for select to agd_app
 using (exists(select 1 from customs.customs_cases c where c.id=case_id));

-- El agente solo recibe las custodias que coinciden con un HBL de su expediente.
create function core.agent_custody(cid uuid) returns table(id uuid,code text,reference text,uom text,balance text)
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
