alter table lms.course_versions
  add column max_attempts integer not null default 2 check(max_attempts between 1 and 10),
  add column time_limit_minutes integer not null default 60 check(time_limit_minutes between 1 and 1440);
alter table lms.assessments add unique(id,organization_id,course_version_id);
alter table lms.enrollments add column completed_at timestamptz;

create table lms.questions (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  previous_id uuid unique references lms.questions(id),
  version_no integer not null default 1,
  position integer not null,
  kind text not null check(kind in ('unica','multiple','verdadero_falso','abierta')),
  prompt text not null, options jsonb not null, answer_key jsonb not null,
  topic text not null, level integer not null check(level between 1 and 3),
  active boolean not null default true,
  foreign key(course_version_id,organization_id) references lms.course_versions(id,organization_id)
);
create unique index current_question on lms.questions(course_version_id,position) where active;
select core.register_table('lms.questions','propia');
drop policy borrar on lms.questions;

create table lms.attempts (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  course_version_id uuid not null,
  assessment_id uuid not null,
  enrollment_id uuid not null,
  attempt_no integer not null check(attempt_no>0),
  snapshot jsonb not null,
  answers jsonb not null default '[]',
  marks jsonb not null default '[]',
  score numeric(5,2) check(score between 0 and 100),
  passed boolean,
  status text not null default 'en_curso' check(status in ('en_curso','enviado','calificado','anulado')),
  started_at timestamptz not null default statement_timestamp(),
  deadline timestamptz not null,
  submitted_at timestamptz,
  graded_by uuid references core.users(id),
  evidence_version_id uuid references docs.document_versions(id),
  feedback text,
  unique(assessment_id,enrollment_id,attempt_no),
  check((status='calificado')=(passed is not null and score is not null)),
  foreign key(assessment_id,organization_id,course_version_id) references lms.assessments(id,organization_id,course_version_id),
  foreign key(enrollment_id,organization_id,course_version_id) references lms.enrollments(id,organization_id,course_version_id)
);
create unique index pending_attempt on lms.attempts(enrollment_id,assessment_id) where status in ('en_curso','enviado');
-- El servidor verifica la matrícula antes de acceder a la copia privada con las claves.
select core.register_table('lms.attempts','propia');
drop policy borrar on lms.attempts;
create policy resultado on lms.course_versions for select to agd_app using(exists(select from lms.enrollments e where e.course_version_id=course_versions.id and e.user_id=core.current_user_id() and e.status='no_aprobada'));
create policy resultado on lms.courses for select to agd_app using(exists(select from lms.enrollments e join lms.course_versions v on v.id=e.course_version_id where v.course_id=courses.id and e.user_id=core.current_user_id() and e.status='no_aprobada'));
create policy resultado on lms.lessons for select to agd_app using(exists(select from lms.enrollments e where e.course_version_id=lessons.course_version_id and e.user_id=core.current_user_id() and e.status='no_aprobada'));
create policy resultado on lms.learning_progress for select to agd_app using(exists(select from lms.enrollments e where e.id=enrollment_id and e.user_id=core.current_user_id() and e.status='no_aprobada'));
