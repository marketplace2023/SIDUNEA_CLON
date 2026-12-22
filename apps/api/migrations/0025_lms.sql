create table lms.courses (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  code text not null,
  slug text not null,
  title text not null,
  category text not null,
  modality text not null,
  unique(organization_id,code),
  unique(slug),
  check(modality in ('virtual','presencial','mixta')),
  unique(id,organization_id)
);
select core.register_table('lms.courses','publicable');
drop policy borrar on lms.courses;

create table lms.course_versions (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_id uuid not null,
  version_no integer not null,
  program jsonb not null default '[]',
  objectives text not null,
  requirements text not null,
  hours numeric(6,2) not null,
  pass_score numeric(5,2) not null,
  requires_practical boolean not null,
  authored_by uuid not null references core.users(id),
  approved_by uuid references core.users(id),
  instructor text not null,
  status text not null default 'borrador',
  unique(course_id,version_no),
  unique(id,organization_id),
  check(hours>0 and pass_score between 0 and 100),
  check(status in ('borrador','en_revision','publicada','retirada')),
  check(approved_by<>authored_by),
  check((approved_by is not null)=(status in ('publicada','retirada'))),
  foreign key(course_id,organization_id) references lms.courses(id,organization_id)
);
select core.register_table('lms.course_versions','publicable');
drop policy borrar on lms.course_versions;

create table lms.lessons (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  position integer not null,
  title text not null,
  kind text not null,
  body text not null,
  minutes integer not null,
  rights_note text not null,
  unique(course_version_id,position),
  check(minutes>0 and kind in ('texto','actividad','video','documento')),
  foreign key(course_version_id,organization_id) references lms.course_versions(id,organization_id)
);
select core.register_table('lms.lessons','bilateral');

create table lms.assessments (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  kind text not null,
  title text not null,
  rubric text,
  unique(course_version_id,kind),
  check(kind in ('teorica','practica')),
  check((kind='practica')=(rubric is not null)),
  foreign key(course_version_id,organization_id) references lms.course_versions(id,organization_id)
);
select core.register_table('lms.assessments','bilateral');

create table lms.cohorts (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  code text not null,
  starts_on date not null,
  ends_on date not null,
  capacity integer not null,
  enrolled integer not null,
  unique(organization_id,code),
  unique(id,course_version_id,organization_id),
  check(capacity>0 and enrolled between 0 and capacity and starts_on<=ends_on),
  foreign key(course_version_id,organization_id) references lms.course_versions(id,organization_id)
);
select core.register_table('lms.cohorts','publicable');
drop policy borrar on lms.cohorts;

create table lms.enrollments (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  cohort_id uuid not null,
  user_id uuid not null references core.users(id),
  status text not null,
  agreement text not null,
  unique(user_id,cohort_id),
  foreign key(cohort_id,course_version_id,organization_id) references lms.cohorts(id,course_version_id,organization_id),
  check(status in ('solicitada','activa','completada','no_aprobada','cancelada')),
  foreign key(course_version_id,organization_id) references lms.course_versions(id,organization_id)
);
select core.register_table('lms.enrollments','bilateral');
drop policy borrar on lms.enrollments;

create table lms.learning_routes (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  code text not null,
  title text not null,
  unique(organization_id,code),
  unique(id,organization_id)
);
select core.register_table('lms.learning_routes','publicable');
drop policy borrar on lms.learning_routes;

create table lms.route_courses (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  route_id uuid not null,
  course_id uuid not null,
  position integer not null,
  unique(route_id,course_id),
  unique(route_id,position),
  foreign key(course_id,organization_id) references lms.courses(id,organization_id),
  foreign key(route_id,organization_id) references lms.learning_routes(id,organization_id)
);
select core.register_table('lms.route_courses','publicable');
drop policy borrar on lms.route_courses;

create unique index single_draft on lms.course_versions(course_id) where status in ('borrador','en_revision');
create unique index single_publication on lms.course_versions(course_id) where status='publicada';
alter table lms.course_versions add check(is_public=(status='publicada'));
create policy alumno on lms.enrollments for select to agd_app using(user_id=core.current_user_id());
create policy alumno on lms.course_versions for select to agd_app using(exists(select 1 from lms.enrollments e where e.course_version_id=course_versions.id and e.user_id=core.current_user_id() and e.status in ('activa','completada')));
create policy alumno on lms.courses for select to agd_app using(exists(select 1 from lms.enrollments e join lms.course_versions v on v.id=e.course_version_id where v.course_id=courses.id and e.user_id=core.current_user_id() and e.status in ('activa','completada')));
create policy alumno on lms.lessons for select to agd_app using(exists(select 1 from lms.enrollments e where e.course_version_id=lessons.course_version_id and e.user_id=core.current_user_id() and e.status in ('activa','completada')));
