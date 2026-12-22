# Identidad, organizaciones y acceso

**Módulo:** `identity` · **Esquema:** `core` · **Etapa:** E1 · **Épica:** EP-02 · **Fuentes:** RE-001 pp. 24–25, 32–33

## Propósito y límites

Responde tres preguntas antes de cada acción: quién es la persona, en nombre de qué organización actúa y qué puede hacer en ese recinto. También guarda los datos maestros que comparten todos los motores: terceros, recintos, unidades y monedas.

No valida el RIF ante el SENIAT. Una persona revisa el comprobante aportado y deja constancia.

## Conceptos

- **Usuario:** una persona. Puede pertenecer a varias organizaciones con una sola cuenta.
- **Organización:** empresa que presta o contrata servicios.
- **Recinto:** lugar físico autorizado donde opera una organización.
- **Membresía:** usuario + organización + rol + recinto, con vencimiento.
- **Tercero:** persona o empresa que aparece en documentos sin tener cuenta, como un embarcador extranjero.
- **Concesión:** acceso temporal de una organización a un recurso concreto de otra.

## Estados

| Entidad      | Transición                         | Quién                         | Condición                                        | Efecto                                         |
| ------------ | ---------------------------------- | ----------------------------- | ------------------------------------------------ | ---------------------------------------------- |
| Usuario      | `pendiente` → `activo`             | El usuario                    | Usa una invitación válida o lo activa plataforma | Puede iniciar sesión                           |
| Usuario      | `activo` ↔ `bloqueado`             | Administración, con motivo    | —                                                | Revoca todas sus sesiones                      |
| Organización | `borrador` → `en_revision`         | Quien la crea                 | Comprobante RIF cargado                          | Crea tarea de revisión                         |
| Organización | `en_revision` → `verificada`       | Revisor de plataforma         | Otra persona distinta de quien la envió          | Puede contratar y publicar                     |
| Organización | `en_revision` → `observada`        | Revisor de plataforma         | Motivo obligatorio                               | El solicitante corrige y reenvía               |
| Organización | `verificada` → `suspendida`        | Plataforma, con motivo        | —                                                | Solo puede cerrar lo abierto (ver abajo)       |
| Organización | `suspendida` → `verificada`        | Plataforma, con motivo        | La causa está resuelta                           | Recupera todas sus funciones                   |
| Organización | `verificada` → `borrador`          | Administrador de organización | Cambia el RIF o la razón social                  | Debe enviarse de nuevo a revisión              |
| Membresía    | `invitada` → `activa` → `revocada` | Administrador de organización | No puede revocar al último administrador         | Al revocar, cierra sus sesiones en esa empresa |

`invitada` no es un estado guardado: es una invitación pendiente de aceptar.

Suspender no debe perjudicar a terceros: un AGD suspendido custodia mercancía ajena. Una empresa suspendida puede consultar, entregar mercancía, emitir notas de crédito, registrar y revisar pagos y responder solicitudes. No puede publicar, contratar, recibir mercancía ni abrir expedientes.

Una organización sin verificar puede navegar y preparar borradores, pero no confirmar pedidos.

## Modelo de datos

```sql
create table core.organizations (
  id uuid primary key default uuidv7(),
  legal_name text not null, trade_name text not null,
  tax_id text not null unique check (tax_id ~ '^[VEJPGC]-[0-9]{8}-[0-9]$'),   -- RIF
  kind text not null check (kind in ('agd','terminal','transportista','agente_aduanal','operador_logistico',
    'proveedor','aseguradora','academia','cliente','naviera','financiera','plataforma')),
  status text not null default 'borrador'
    check (status in ('borrador','en_revision','observada','verificada','suspendida')),
  submitted_by uuid, submitted_rif_version_id uuid, verified_by uuid, verified_at timestamptz, status_reason text,
  row_version integer not null default 1, updated_at timestamptz not null default now(),
  check (verified_by is null or verified_by is distinct from submitted_by));

create table core.users (
  id uuid primary key default uuidv7(),
  login text not null, full_name text not null, national_id text,
  password_hash text not null, must_change_password boolean not null default false,
  row_version integer not null default 1, updated_at timestamptz not null default now(),
  status text not null default 'pendiente' check (status in ('pendiente','activo','bloqueado')));
create unique index users_login_uq on core.users (lower(login));

create table core.recintos (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),
  code text not null, name text not null, address text not null,
  kind text not null check (kind in ('almacen','terminal','oficina','aula')),
  timezone text not null default 'America/Caracas', active boolean not null default true,
  unique (organization_id, code));

create table core.org_authorizations (             -- habilitaciones del recinto o la empresa
  id uuid primary key default uuidv7(),
  recinto_id uuid references core.recintos(id), kind text not null, number text not null,
  issued_by text not null, valid_from date not null, valid_until date,
  document_id uuid, status text not null default 'pendiente'
    check (status in ('pendiente','vigente','vencida','revocada')), reviewed_by uuid,
  check (valid_until is null or valid_until >= valid_from));

create table core.permissions (code text primary key, module text not null, description text not null,
  is_critical boolean not null default false,
  acts_on text not null default 'participante' check (acts_on in ('propia','revision','plataforma','participante')));
create table core.roles (
  id uuid primary key default uuidv7(), code text not null unique, name text not null,
  profile_code text unique,                        -- PR-001 a PR-035
  org_kinds text[] not null, requires_mfa boolean not null default false,
  scope text not null default 'organizacion' check (scope in ('organizacion','recinto','plataforma')));
create table core.role_permissions (
  role_id uuid not null references core.roles(id), permission_code text not null references core.permissions(code),
  primary key (role_id, permission_code));
create table core.role_conflicts (                 -- segregación de funciones
  role_a uuid not null references core.roles(id), role_b uuid not null references core.roles(id),
  reason text not null, primary key (role_a, role_b), check (role_a < role_b));

create table core.memberships (
  id uuid primary key default uuidv7(),
  user_id uuid not null references core.users(id),
  organization_id uuid not null references core.organizations(id),
  role_id uuid not null references core.roles(id),
  recinto_id uuid references core.recintos(id),    -- null = todos los recintos
  status text not null default 'activa' check (status in ('activa','revocada')),
  valid_until timestamptz, revoked_by uuid, revoked_reason text,
  row_version integer not null default 1, updated_at timestamptz not null default now(),
  unique nulls not distinct (user_id, organization_id, role_id, recinto_id));

create table core.invitations (
  id uuid primary key default uuidv7(), login text not null,
  role_id uuid not null references core.roles(id), recinto_id uuid references core.recintos(id),
  code_hash bytea not null unique, expires_at timestamptz not null, membership_valid_until timestamptz,
  accepted_at timestamptz, accepted_by uuid references core.users(id), revoked_at timestamptz);

create table core.sessions (
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id),
  token_hash bytea not null unique, csrf_hash bytea not null,
  active_org_id uuid references core.organizations(id), active_recinto_id uuid references core.recintos(id),
  mfa_verified_at timestamptz, mfa_failed_attempts integer not null default 0, mfa_failure_window_at timestamptz,
  ip inet, user_agent text,
  last_seen_at timestamptz not null default now(), expires_at timestamptz not null,
  revoked_at timestamptz, revoked_reason text);
create table core.mfa_factors (
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id),
  secret_encrypted bytea not null, confirmed_at timestamptz, last_used_step bigint);
create unique index one_confirmed_factor on core.mfa_factors (user_id) where confirmed_at is not null;
create unique index one_pending_factor on core.mfa_factors (user_id) where confirmed_at is null;
create table core.recovery_codes (
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id),
  code_hash bytea not null, used_at timestamptz);
create table core.login_attempts (
  id uuid primary key default uuidv7(), login text not null, ip inet not null,
  succeeded boolean not null, attempted_at timestamptz not null default now());
create index on core.login_attempts (lower(login), attempted_at);
create table core.recovery_requests (              -- recuperación sin correo
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id),
  reason text not null, status text not null default 'pendiente'
    check (status in ('pendiente','aprobada','rechazada','usada','vencida')),
  reviewed_by uuid, temp_code_hash bytea, reset_mfa boolean not null default false, expires_at timestamptz, ip inet not null,
  check (reviewed_by is null or reviewed_by <> user_id));

create table core.access_grants (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references core.organizations(id),   -- quien concede
  grantee_org_id uuid not null references core.organizations(id),
  resource_type text not null, resource_id uuid not null,
  scope text not null check (scope in ('read','write')), reason text not null,
  source_type text not null check (source_type in ('mandato','garantia','soporte','revision','orden')),
  source_id uuid, valid_from timestamptz not null default now(), valid_until timestamptz not null,
  revoked_at timestamptz, revoked_by uuid,
  row_version integer not null default 1, updated_at timestamptz not null default now(),
  check (valid_until > valid_from), check (grantee_org_id <> organization_id));
create index on core.access_grants (grantee_org_id, resource_type, resource_id);

create table core.parties (
  id uuid primary key default uuidv7(), name text not null, tax_id text, country char(2),
  linked_org_id uuid references core.organizations(id), address text);

create table core.uom (code text primary key, name text not null,
  dimension text not null check (dimension in ('unidad','peso','volumen','tiempo','longitud')),
  factor_to_base numeric(20,10) not null check (factor_to_base > 0));
create table core.currencies (code text primary key, name text not null, decimals smallint not null default 2);
create table core.exchange_rates (                 -- carga manual, con fuente
  id uuid primary key default uuidv7(), from_currency text not null references core.currencies(code),
  to_currency text not null references core.currencies(code), rate numeric(20,10) not null check (rate > 0),
  valid_on date not null, source text not null, document_id uuid, approved_by uuid,
  unique (from_currency, to_currency, valid_on), check (from_currency <> to_currency));
create table core.holidays (day date primary key, name text not null);
create table core.number_sequences (
  organization_id uuid not null references core.organizations(id), kind text not null, year int not null,
  last_value bigint not null default 0, primary key (organization_id, kind, year));

alter function core.has_grant(text, uuid, text, uuid) owner to agd_security;
grant select on core.access_grants to agd_security;

select core.register_table(t::regclass, 'catalogo') from unnest(array['core.permissions','core.roles',
  'core.role_permissions','core.role_conflicts','core.uom','core.currencies','core.exchange_rates','core.holidays']) t;
select core.register_table(t::regclass, 'propia') from unnest(array['core.recintos','core.org_authorizations',
  'core.invitations','core.parties','core.number_sequences']) t;
select core.register_table(t::regclass, 'usuario') from unnest(array['core.sessions','core.mfa_factors',
  'core.recovery_codes','core.recovery_requests']) t;
select core.register_table('core.login_attempts', 'interna');
```

Cuatro tablas necesitan políticas propias, porque deciden el acceso a las demás:

```sql
alter table core.organizations enable row level security;  alter table core.organizations force row level security;
alter table core.users enable row level security;          alter table core.users force row level security;
alter table core.memberships enable row level security;    alter table core.memberships force row level security;
alter table core.access_grants enable row level security;  alter table core.access_grants force row level security;
grant select, insert, update on core.organizations, core.users, core.memberships, core.access_grants to agd_app;

-- Leer es más amplio que escribir: cada operación tiene su política
create policy leer on core.memberships for select to agd_app using (
  organization_id = core.current_org() or user_id = core.current_user_id() or core.access_mode() in ('auth','platform'));
create policy crear on core.memberships for insert to agd_app with check (
  organization_id = core.current_org() or core.access_mode() = 'auth');
create policy cambiar on core.memberships for update to agd_app using (
  organization_id = core.current_org() or core.access_mode() = 'auth');
create policy leer on core.users for select to agd_app using (
  id = core.current_user_id() or core.access_mode() in ('auth','platform')
  or exists (select 1 from core.memberships m where m.user_id = users.id and m.organization_id = core.current_org()));
create policy crear on core.users for insert to agd_app with check (core.access_mode() in ('auth','platform'));
create policy cambiar on core.users for update to agd_app using (
  id = core.current_user_id() or core.access_mode() in ('auth','platform'));
create policy leer on core.organizations for select to agd_app using (
  id = core.current_org() or core.access_mode() in ('auth','platform','worker')
  or exists (select 1 from core.memberships m where m.organization_id = organizations.id and m.user_id = core.current_user_id()));
create policy crear on core.organizations for insert to agd_app with check (core.access_mode() in ('auth','platform'));
create policy cambiar on core.organizations for update to agd_app using (
  id = core.current_org() or core.access_mode() = 'platform');
create policy leer on core.access_grants for select to agd_app using (core.current_org() in (organization_id, grantee_org_id));
create policy crear on core.access_grants for insert to agd_app with check (organization_id = core.current_org());
create policy cambiar on core.access_grants for update to agd_app using (organization_id = core.current_org());

-- Nombre visible de una contraparte, sin RIF ni datos de contacto
create view core.organization_directory as select id, trade_name, kind from core.organizations;
alter view core.organization_directory owner to agd_security;
grant select on core.organizations, core.memberships to agd_security;
grant select on core.organization_directory to agd_app;

-- El inicio de sesión cuenta fallos y canjea invitaciones antes de que exista una organización activa
create policy leer_auth on core.login_attempts for select to agd_app using (core.access_mode() = 'auth');
create policy canjear_auth on core.invitations to agd_app using (core.access_mode() = 'auth');
-- Personal de plataforma: aprueba recuperaciones y revisa habilitaciones
create policy plataforma on core.recovery_requests to agd_app using (core.access_mode() = 'platform');
create policy plataforma on core.org_authorizations to agd_app using (core.access_mode() = 'platform');
```

`identity` es de nivel 0 y no puede consultar documentos. Por eso las rutas de enviar y revisar una empresa viven en el módulo `documents`, que comprueba el archivo y llama a `identity`.

Para revisar el comprobante RIF, enviar la solicitud crea una concesión de tipo `revision` sobre ese documento a favor de la organización `plataforma`. El modo `platform` no abre documentos por sí solo.

Las políticas separan leer de escribir. Nadie crea ni cambia una membresía fuera de su empresa, ni siquiera la propia, y una empresa no modifica la cuenta de sus miembros: solo la persona, el inicio de sesión o la plataforma.

Revocar una membresía debe cerrar sesiones de otra persona, que la clase `usuario` no deja tocar. El comando cambia al modo `auth` solo para ese paso y lo anota en la bitácora.

## Comandos

La lista completa de rutas de E1, con sus contratos, está en el [plan de ejecución](../06-plan-e0-e1.md#e1-identidad-documentos-y-bitácora).

| Comando                                            | Permiso                     | Reglas                                                                             |
| -------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------- |
| `POST /v1/auth/register`                           | Público                     | Contraseña de 12 caracteres o más, fuera de la lista local de contraseñas comunes  |
| `POST /v1/auth/login`                              | Público                     | Mismo mensaje si falla usuario o contraseña; 429 al superar el límite de fallos    |
| `POST /v1/auth/mfa/verify`                         | Sesión parcial              | Un código TOTP no se acepta dos veces                                              |
| `POST /v1/auth/logout`                             | Sesión parcial              | Revoca la sesión actual                                                            |
| `POST /v1/auth/context`                            | Sesión parcial              | Cambia organización y recinto; exige membresía activa; rota el token CSRF          |
| `GET /v1/auth/me`                                  | Sesión parcial              | Usuario, organizaciones, permisos efectivos del contexto activo                    |
| `POST /v1/auth/recovery-requests`                  | Público                     | Responde igual exista o no la cuenta                                               |
| `POST /v1/platform/recovery-requests/{id}/approve` | `identity.recovery.approve` | Genera código de un solo uso, válido 30 min; se entrega en persona                 |
| `POST /v1/organizations`                           | Sesión                      | Crea en `borrador` y da al creador el rol de administrador                         |
| `POST /v1/organizations/current/submit`            | `identity.org.manage`       | 422 si falta el comprobante RIF                                                    |
| `POST /v1/platform/organizations/{id}/review`      | `identity.org.verify`       | Resultado `verificada` u `observada`; otra persona                                 |
| `POST /v1/organizations/current/invitations`       | `identity.member.manage`    | Código visible una sola vez, válido 72 h; rol compatible con el tipo de empresa    |
| `POST /v1/memberships/{id}/revoke`                 | `identity.member.manage`    | Motivo obligatorio; 422 si es el último administrador                              |
| `POST /v1/recintos`                                | `identity.recinto.manage`   | Código único por organización                                                      |
| `POST /v1/access-grants`                           | `identity.grant.manage`     | Solo sobre registros propios; vencimiento obligatorio; máximo 30 días para soporte |

**Eventos:** `identity.organization.verified`, `identity.membership.revoked`, `identity.session.revoked`, `identity.grant.revoked`, `identity.cross_access.detected`.

## Reglas

1. El permiso efectivo es la unión de los roles activos del usuario en la organización y el recinto seleccionados.
2. No se puede asignar un rol que choque con otro del mismo usuario según `role_conflicts`; por ejemplo, conteo y aprobación de ajustes.
3. Los roles críticos exigen segundo factor. Sin él, la sesión solo permite configurarlo.
4. Cambiar de organización vacía la caché del navegador (TanStack Query y almacenamiento local).
5. El RIF se valida por formato. La validez la confirma una persona con el comprobante.
6. Las acciones automáticas se registran a nombre del usuario `sistema`, con `id` fijo `00000000-0000-7000-8000-000000000001`. Está bloqueado y nadie puede iniciar sesión con él. Nunca revisa ni aprueba.

## Pantallas

| Ruta                  | Contenido                                                                     |
| --------------------- | ----------------------------------------------------------------------------- |
| `/registro`           | Tres pasos: cuenta, empresa y comprobante                                     |
| `/conectarse`         | Acceso, segundo factor y solicitud de recuperación                            |
| `/app/configuracion`  | Perfil, contraseña, segundo factor, códigos de respaldo y sesiones abiertas   |
| `/app/organizacion`   | Datos, recintos, habilitaciones, miembros, invitaciones y concesiones activas |
| `/app/administracion` | Verificación de empresas, recuperaciones, roles y catálogos                   |

La barra superior muestra siempre la organización y el recinto activos.

## Historias

| Código  | Historia                                   | Criterio de aceptación                                                                                          |
| ------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| CU-005  | Registrar usuario                          | Con datos válidos queda `pendiente` o `activo` si trae invitación; el usuario repetido recibe un mensaje neutro |
| CU-006  | Crear organización y revisar RIF           | El revisor ve el comprobante junto a los datos; quien creó la empresa no puede verificarla                      |
| CU-007  | Invitar usuario y asignar rol              | Un código vencido o usado se rechaza; un rol ajeno al tipo de empresa no aparece                                |
| CU-008  | Iniciar y cerrar sesión con segundo factor | Un rol crítico sin segundo factor no llega a ningún panel                                                       |
| CU-009  | Cambiar sede u organización activa         | Tras el cambio no queda visible ningún dato anterior, tampoco con el botón «atrás»                              |
| CU-104  | Revocar membresía y sesión                 | La siguiente petición del usuario revocado responde 401 (Q03)                                                   |
| P-ID-01 | Recuperar cuenta sin correo                | Funciona con código de respaldo o con aprobación interna; ambas vías quedan en la bitácora                      |
| P-ID-02 | Administrar recintos y habilitaciones      | Una habilitación vencida bloquea nuevas recepciones en ese recinto                                              |
| P-ID-03 | Conceder acceso temporal                   | Al vencer, la organización invitada recibe 404 sin intervención manual                                          |
| P-ID-04 | Mantener monedas, unidades y tasas         | Una tasa necesita fecha, fuente y aprobación; no se modifica después de usarse                                  |
