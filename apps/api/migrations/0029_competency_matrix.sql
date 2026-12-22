create table lms.job_positions (
 id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
 code text not null, name text not null, unique(organization_id,code), unique(organization_id,id)
);
create table lms.position_competencies (
 id uuid primary key default uuidv7(), organization_id uuid not null, position_id uuid not null, competency_code text not null,
 foreign key(organization_id,position_id) references lms.job_positions(organization_id,id), unique(position_id,competency_code)
);
create table lms.position_assignments (
 id uuid primary key default uuidv7(), organization_id uuid not null, position_id uuid not null, user_id uuid not null references core.users(id),
 since date not null, foreign key(organization_id,position_id) references lms.job_positions(organization_id,id), unique(position_id,user_id)
);
create table lms.task_requirements (
 id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
 permission_code text not null references core.permissions(code), competency_code text not null, enforced_from date not null,
 unique(organization_id,permission_code,competency_code)
);
select core.register_table(t::regclass,'propia') from unnest(array['lms.job_positions','lms.position_competencies','lms.position_assignments','lms.task_requirements']) t;
create index competency_check on lms.competency_records(organization_id,user_id,competency_code) where status='vigente';
