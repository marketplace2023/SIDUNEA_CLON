alter table lms.course_versions
  add column validity_months integer check(validity_months between 1 and 600),
  add column competencies jsonb not null default '[]' check(jsonb_typeof(competencies)='array');

create table lms.training_certificates (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  enrollment_id uuid not null unique references lms.enrollments(id),
  code text not null unique,
  verification_code text not null unique,
  holder text not null, course text not null,
  issued_on date not null, valid_until date,
  status text not null default 'vigente' check(status in ('vigente','revocada','vencida')),
  revoked_reason text, revoked_by uuid references core.users(id), revoked_at timestamptz,
  document_id uuid not null unique references docs.documents(id),
  pdf_version_id uuid not null unique references docs.document_versions(id),
  check(status<>'revocada' or (revoked_reason is not null and revoked_at is not null))
);
select core.register_table('lms.training_certificates','propia');
drop policy borrar on lms.training_certificates;
create policy alumno on lms.training_certificates for select to agd_app using(exists(
 select from lms.enrollments e where e.id=enrollment_id and e.user_id=core.current_user_id()));
create policy caducidad on lms.training_certificates for select to agd_app using(core.access_mode()='worker');
create index expiring_certificates on lms.training_certificates(valid_until) where status='vigente';

create table lms.competency_records (
  id uuid primary key default uuidv7(),organization_id uuid not null references core.organizations(id),
  user_id uuid not null references core.users(id), competency_code text not null,
  certificate_id uuid not null references lms.training_certificates(id),
  valid_from date not null,valid_until date,validated_by uuid not null references core.users(id),
  status text not null default 'vigente' check(status in ('vigente','vencida','revocada')),
  revoked_reason text,
  check(user_id<>validated_by),unique(organization_id,certificate_id,competency_code)
);
select core.register_table('lms.competency_records','bilateral');
drop policy borrar on lms.competency_records;
create index competency_source on lms.competency_records(certificate_id);

-- Una academia solo puede obtener el nombre completo para una matrícula aprobada propia.
grant select(id,full_name) on core.users to agd_security;
create function lms.certificate_holder(p_id uuid) returns text language sql stable security definer set search_path='' as $$
 select u.full_name from lms.enrollments e join core.users u on u.id=e.user_id where e.id=p_id and e.organization_id=core.current_org() and e.status='completada'
$$;
create function lms.verify_certificate(p_code text) returns table(course text,issued_on date,valid_until date,status text,holder text)
language sql stable security definer set search_path='' as $$
 select t.course,t.issued_on,t.valid_until,case when e.status='cancelada' then 'revocada'
 when t.status='vigente' and t.valid_until<(now() at time zone 'America/Caracas')::date then 'vencida' else t.status end,
 regexp_replace(btrim(t.holder),'(\S)\S*','\1.','g')
 from lms.training_certificates t join lms.enrollments e on e.id=t.enrollment_id where t.verification_code=p_code
$$;
-- El código solo permite acreditar a un miembro de la empresa que solicita la validación.
create function lms.certificate_issuer(p_code text,p_user uuid) returns uuid language sql stable security definer set search_path='' as $$
 select t.organization_id from lms.training_certificates t join lms.enrollments e on e.id=t.enrollment_id
 where t.verification_code=p_code and e.user_id=p_user and exists(select from core.memberships m
 where m.user_id=p_user and m.organization_id=core.current_org() and m.status='activa' and (m.valid_until is null or m.valid_until>now()))
$$;
alter function lms.certificate_holder(uuid) owner to agd_security;
alter function lms.verify_certificate(text) owner to agd_security;
alter function lms.certificate_issuer(text,uuid) owner to agd_security;
revoke all on function lms.certificate_holder(uuid),lms.verify_certificate(text),lms.certificate_issuer(text,uuid) from public;
grant execute on function lms.certificate_holder(uuid),lms.verify_certificate(text),lms.certificate_issuer(text,uuid) to agd_app;
