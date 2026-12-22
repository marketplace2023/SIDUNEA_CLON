# Formación y competencias (LMS)

**Módulo:** `lms` · **Esquema:** `lms` · **Etapa:** E7 · **Épica:** EP-14 · **Fuentes:** RE-001 pp. 13, 30, 57, 67, 80, 94–95, 107, 116

## Propósito y límites

Cumple dos funciones: vender y dictar cursos a través del marketplace, y **controlar que solo personal competente ejecute tareas críticas** en almacén, terminal y aduana.

Una constancia acredita formación interna. No es una licencia ni una autorización legal. SCORM es opcional según las fuentes y no entra en esta etapa.

## Proceso

```mermaid
flowchart LR
  C[Curso versionado] --> P[Revisión y publicación]
  P --> M[Matrícula en cohorte]
  M --> L[Lecciones y progreso]
  L --> T[Evaluación teórica]
  T --> R[Evaluación práctica con rúbrica]
  R --> K[Constancia]
  K --> Q[Competencia vigente]
  Q --> V[Vencimiento y recertificación]
  Q -->|revocada o vencida| B[Bloquea tareas críticas]
```

## Estados

| Entidad          | Transición                                             | Quién                      | Condición                                         |
| ---------------- | ------------------------------------------------------ | -------------------------- | ------------------------------------------------- |
| Versión de curso | `borrador` → `en_revision` → `publicada` → `retirada`  | Instructor, luego academia | Quien la escribió no la aprueba                   |
| Matrícula        | `solicitada` → `activa` → `completada` o `no_aprobada` | Academia y sistema         | Cupo y condición contractual                      |
| Intento          | `en_curso` → `enviado` → `calificado`                  | Alumno, luego evaluador    | Dentro del tiempo y del número de intentos        |
| Constancia       | `vigente` → `vencida` o `revocada`                     | Sistema o academia         | Motivo al revocar                                 |
| Competencia      | `vigente` → `por_vencer` → `vencida`; o `revocada`     | Sistema o supervisor       | Avisos a 60, 30 y 7 días; `por_vencer` se calcula |

## Modelo de datos

```sql
create table lms.courses (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null, slug text not null unique,
  title text not null, category text not null, modality text not null check (modality in ('virtual','presencial','mixta')), unique (organization_id, code));
create table lms.course_versions (
  id uuid primary key default uuidv7(), course_id uuid not null references lms.courses(id), version_no int not null, objectives text not null,
  requirements text, hours numeric(6,2) not null check (hours > 0), pass_score numeric(5,2) not null check (pass_score between 0 and 100),
  requires_practical boolean not null default false, authored_by uuid not null, approved_by uuid,
  status text not null default 'borrador' check (status in ('borrador','en_revision','publicada','retirada')), unique (course_id, version_no),
  check (approved_by is null or approved_by <> authored_by));
create table lms.lessons (
  id uuid primary key default uuidv7(), course_version_id uuid not null references lms.course_versions(id), position int not null, title text not null,
  kind text not null check (kind in ('texto','video','documento','actividad')), body text, document_id uuid references docs.documents(id),
  minutes int not null, rights_note text, unique (course_version_id, position));
create table lms.instructors (
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id), slug text not null unique, bio text not null, specialties text[] not null);
create table lms.learning_routes (
  id uuid primary key default uuidv7(), code text not null, title text not null, audience text not null);
create table lms.route_courses (
  route_id uuid not null references lms.learning_routes(id), course_id uuid not null references lms.courses(id), position int not null, required boolean not null default true,
  primary key (route_id, course_id));
create table lms.cohorts (
  id uuid primary key default uuidv7(), course_version_id uuid not null references lms.course_versions(id), code text not null,
  instructor_id uuid references lms.instructors(id), period daterange not null, capacity int not null check (capacity > 0), enrolled int not null default 0,
  check (enrolled between 0 and capacity));
create table lms.enrollments (                       -- organización = academia; contraparte = empresa del alumno
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id), cohort_id uuid not null references lms.cohorts(id),
  course_version_id uuid not null references lms.course_versions(id), seller_order_id uuid,
  status text not null default 'solicitada' check (status in ('solicitada','activa','completada','no_aprobada','cancelada')), completed_at timestamptz,
  unique (user_id, cohort_id));
create table lms.learning_progress (
  id uuid primary key default uuidv7(), enrollment_id uuid not null references lms.enrollments(id), lesson_id uuid not null references lms.lessons(id),
  seconds int not null default 0, completed_at timestamptz, unique (enrollment_id, lesson_id));
create table lms.questions (
  id uuid primary key default uuidv7(), course_id uuid not null references lms.courses(id), version_no int not null default 1, previous_id uuid references lms.questions(id),
  kind text not null check (kind in ('unica','multiple','verdadero_falso','abierta')), prompt text not null, options jsonb, answer_key jsonb,
  topic text not null, level smallint not null check (level between 1 and 3), active boolean not null default true);
create table lms.assessments (
  id uuid primary key default uuidv7(), course_version_id uuid not null references lms.course_versions(id), kind text not null check (kind in ('teorica','practica')),
  title text not null, weight numeric(5,2) not null check (weight between 0 and 100), max_attempts int not null default 2, time_limit_minutes int,
  selection jsonb, rubric jsonb, check ((kind = 'practica') = (rubric is not null)));
create table lms.attempts (
  id uuid primary key default uuidv7(), assessment_id uuid not null references lms.assessments(id), enrollment_id uuid not null references lms.enrollments(id),
  attempt_no int not null, snapshot jsonb not null, answers jsonb not null default '{}', score numeric(5,2) check (score between 0 and 100), passed boolean,
  status text not null default 'en_curso' check (status in ('en_curso','enviado','calificado','anulado')), started_at timestamptz not null, submitted_at timestamptz,
  graded_by uuid, evidence_document_id uuid references docs.documents(id), feedback text, unique (assessment_id, enrollment_id, attempt_no));
create table lms.training_certificates (
  id uuid primary key default uuidv7(), code text not null unique, enrollment_id uuid not null unique references lms.enrollments(id),
  verification_code text not null unique, issued_on date not null, valid_until date, status text not null default 'vigente'
    check (status in ('vigente','vencida','revocada')), revoked_reason text, revoked_by uuid, document_id uuid references docs.documents(id),
  check (status <> 'revocada' or revoked_reason is not null));

create table lms.competencies (code text primary key, name text not null, validity_months int check (validity_months > 0));
create table lms.course_competencies (
  course_id uuid not null references lms.courses(id), competency_code text not null references lms.competencies(code), primary key (course_id, competency_code));
create table lms.job_positions (
  id uuid primary key default uuidv7(), code text not null, name text not null);
create table lms.position_competencies (
  position_id uuid not null references lms.job_positions(id), competency_code text not null references lms.competencies(code), primary key (position_id, competency_code));
create table lms.position_assignments (
  id uuid primary key default uuidv7(), position_id uuid not null references lms.job_positions(id), user_id uuid not null references core.users(id), since date not null);
create table lms.task_requirements (                 -- permiso operativo que exige competencia
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), permission_code text not null references core.permissions(code),
  competency_code text not null references lms.competencies(code), enforced_from date not null, unique (organization_id, permission_code, competency_code));
create table lms.competency_records (                -- organización = empleador
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id), competency_code text not null references lms.competencies(code),
  certificate_id uuid references lms.training_certificates(id), evidence_document_id uuid references docs.documents(id), valid_from date not null, valid_until date,
  status text not null default 'vigente' check (status in ('vigente','vencida','revocada')), validated_by uuid not null, revoked_reason text,
  check (num_nonnulls(certificate_id, evidence_document_id) >= 1), check (validated_by <> user_id));
create index on lms.competency_records (user_id, competency_code) where status = 'vigente';

select core.register_table('lms.competencies', 'catalogo');
select core.register_table(t::regclass, 'publicable') from unnest(array['lms.courses','lms.course_versions','lms.instructors','lms.learning_routes',
  'lms.route_courses','lms.cohorts','lms.course_competencies']) t;
select core.register_table(t::regclass, 'bilateral') from unnest(array['lms.lessons','lms.enrollments','lms.learning_progress',
  'lms.assessments','lms.attempts','lms.training_certificates']) t;
select core.register_table(t::regclass, 'propia') from unnest(array['lms.questions','lms.job_positions','lms.position_competencies',
  'lms.position_assignments','lms.task_requirements','lms.competency_records']) t;

-- El alumno entra por su matrícula, aunque ninguna empresa suya participe
create policy alumno on lms.enrollments for select to agd_app using (user_id = core.current_user_id());
create policy alumno on lms.lessons for select to agd_app using (exists (select 1 from lms.enrollments e
  where e.course_version_id = lessons.course_version_id and e.user_id = core.current_user_id() and e.status in ('activa','completada')));
create policy alumno on lms.learning_progress to agd_app using (exists (select 1 from lms.enrollments e
  where e.id = learning_progress.enrollment_id and e.user_id = core.current_user_id()));
create policy alumno on lms.attempts to agd_app using (exists (select 1 from lms.enrollments e
  where e.id = attempts.enrollment_id and e.user_id = core.current_user_id()));
create policy alumno on lms.training_certificates for select to agd_app using (exists (select 1 from lms.enrollments e
  where e.id = training_certificates.enrollment_id and e.user_id = core.current_user_id()));

-- Verificación pública: solo lo necesario para comprobar una constancia
create function lms.verify_certificate(p_code text) returns table (course text, issued_on date, valid_until date, status text, holder text)
language sql stable security definer set search_path = '' as $$
  select c.title, t.issued_on, t.valid_until, t.status, regexp_replace(u.full_name, '(\S)\S*', '\1.', 'g')
  from lms.training_certificates t join lms.enrollments e on e.id = t.enrollment_id
  join lms.course_versions v on v.id = e.course_version_id join lms.courses c on c.id = v.course_id
  join core.users u on u.id = e.user_id where t.verification_code = p_code $$;
grant select (id, full_name) on core.users to agd_security;
alter function lms.verify_certificate(text) owner to agd_security;
```

```sql
-- claves cruzadas: las crea la migración de la etapa que llegue después
alter table lms.enrollments add foreign key (seller_order_id) references market.seller_orders(id);
```

El alumno no necesita empresa: si compra como persona, la contraparte queda vacía y accede por su propia matrícula. El servidor filtra por `user_id`; las notas solo se muestran al alumno, al evaluador y a la academia. La empresa que paga ve asistencia y resultado final, no las respuestas.

## Cómo bloquea una tarea crítica

1. La organización define, por ejemplo, que `tos.job.manage` como operador exige la competencia `GRUA-MUELLE`.
2. Al ejecutar el comando, el módulo llama a `lms.assertCompetency(userId, permissionCode)`.
3. Sin registro vigente, responde 422 `COMPETENCY_REQUIRED` con el nombre de la competencia.
4. `enforced_from` permite anunciar la regla antes de aplicarla, para no detener la operación el primer día.

Antes de E7 la tabla está vacía y ninguna tarea se bloquea. La excepción por emergencia no existe en el sistema: se asigna a otra persona competente.

## Evaluación

- Al iniciar, el intento guarda una copia de las preguntas (`snapshot`). Cambiar el banco no altera intentos pasados.
- La clave de respuestas no se envía nunca al navegador.
- Una pregunta abierta y toda práctica las califica una persona.
- Si el curso exige práctica, se aprueba cada parte por separado. La teoría no compensa la práctica.

## Comandos

| Comando                                     | Permiso                   | Reglas                                                        |
| ------------------------------------------- | ------------------------- | ------------------------------------------------------------- |
| `POST /v1/lms/courses/{id}/versions`        | `lms.course.author`       | Copia la anterior como borrador                               |
| `POST /v1/lms/course-versions/{id}/publish` | `lms.course.publish`      | Otra persona; contenido y evaluación completos                |
| `POST /v1/lms/enrollments`                  | `lms.enrollment.manage`   | Cupo disponible; desde un subpedido o por la empresa          |
| `PUT /v1/lms/enrollments/{id}/progress`     | Alumno                    | Solo sus lecciones                                            |
| `POST /v1/lms/assessments/{id}/attempts`    | Alumno                    | 409 sin intentos restantes                                    |
| `POST /v1/lms/attempts/{id}/submit`         | Alumno                    | El tiempo lo mide el servidor                                 |
| `POST /v1/lms/attempts/{id}/grade`          | `lms.attempt.grade`       | Rúbrica y evidencia en la práctica                            |
| `POST /v1/lms/certificates/{id}/revoke`     | `lms.certificate.revoke`  | Motivo; revoca también la competencia derivada                |
| `GET /v1/lms/verify/{code}`                 | Público                   | Muestra curso, fecha y estado; el nombre, parcialmente oculto |
| `POST /v1/lms/competencies/records`         | `lms.competency.validate` | El supervisor no puede validarse a sí mismo                   |

**Emite:** `lms.enrollment.completed`, `lms.competency.expired`, `lms.competency.revoked`.
**Escucha:** `market.order.confirmed` para crear la matrícula solicitada.

## Pantallas

| Ruta                | Contenido                                                                        |
| ------------------- | -------------------------------------------------------------------------------- |
| `/cursos/:slug`     | Programa, requisitos, modalidad, fechas e instructor                             |
| `/app/aprendizaje`  | Cursos, lección actual, evaluaciones y constancias                               |
| `/app/instructor`   | Contenido, cohortes, calificaciones pendientes                                   |
| `/app/academia`     | Catálogo, matrículas, revisión y resultados                                      |
| `/app/organizacion` | Pestaña de competencias: matriz de puesto, competencia y curso, con vencimientos |

El catálogo inicial de las fuentes tiene 24 cursos y 9 rutas. Se carga como borrador hasta que una academia revise su contenido.

## Historias

| Código   | Historia                                 | Criterio de aceptación                                                  |
| -------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| CU-075   | Publicar curso                           | Publicar la versión 2 no cambia la de los alumnos matriculados en la 1  |
| CU-076   | Matricular                               | Con un cupo libre, dos solicitudes simultáneas matriculan a una persona |
| CU-077   | Completar lección                        | Retoma donde quedó en otro dispositivo                                  |
| CU-078   | Evaluar teoría y práctica                | 100 en teoría y práctica reprobada significa curso no aprobado          |
| CU-079   | Emitir constancia                        | El código público confirma su validez sin exponer datos personales      |
| CU-080   | Consultar competencia                    | El supervisor ve quién puede operar hoy y quién vence pronto            |
| CU-113   | Revocar competencia                      | La tarea crítica siguiente se rechaza                                   |
| P-LMS-01 | Mantener banco de preguntas              | Editar crea una versión; los intentos anteriores no cambian             |
| P-LMS-02 | Definir matriz de puestos y competencias | Muestra brechas por persona                                             |
| P-LMS-03 | Recertificar                             | Crea la matrícula propuesta antes del vencimiento                       |
