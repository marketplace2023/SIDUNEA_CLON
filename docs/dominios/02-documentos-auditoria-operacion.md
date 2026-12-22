# Documentos, auditoría y operación interna

**Módulos:** `documents`, `audit-support`, `local-observations` · **Esquemas:** `docs`, `ops` · **Etapa:** E1; soporte en E2; observaciones en E3 · **Épicas:** EP-16 y parte de EP-17 · **Fuentes:** RE-001 pp. 40–41, 53–70, 126

## Propósito y límites

El sistema decide con evidencias, así que el documento es una pieza central y no un simple adjunto. Este dominio guarda el archivo original sin alterarlo, controla quién lo revisó y conserva la historia de cada operación.

El hash SHA-256 demuestra que el archivo no cambió desde su carga. **No** demuestra que el documento sea auténtico ni equivale a una firma legal. La interfaz debe decirlo.

## Ciclo de un documento

```mermaid
stateDiagram-v2
  [*] --> recibido: carga
  recibido --> cuarentena: archivo guardado aparte
  cuarentena --> rechazado: tipo, tamaño o virus
  cuarentena --> normalizado: controles técnicos correctos
  normalizado --> en_revision: metadatos completos
  en_revision --> observado: motivo obligatorio
  observado --> recibido: nueva versión
  en_revision --> aprobado: otra persona
  aprobado --> vencido: fecha de vigencia
  aprobado --> revocado: motivo obligatorio
  aprobado --> archivado: fin de retención activa
```

`recibido`, `cuarentena` y `normalizado` suelen transcurrir dentro de la misma petición. Un archivo no admitido o con virus no se guarda: la petición se rechaza. `rechazado` queda solo para el que esperó en cuarentena porque el antivirus no respondía.

El estado pertenece a la **versión**. Corregir un documento crea la versión siguiente y conserva la anterior.

## Modelo de datos

```sql
create table docs.document_types (                  -- 144 tipos de las fuentes
  code text primary key, engine text not null, name text not null,
  sensitivity text not null default 'interno' check (sensitivity in ('publico','interno','confidencial','restringido')),
  requires_expiry boolean not null default false, requires_issuer boolean not null default true,
  default_retention_code text);
create table docs.retention_policies (
  code text primary key, name text not null, years int not null check (years > 0), legal_basis text,
  approved_by uuid);                                -- sin aprobación jurídica no se elimina nada
create table docs.documents (
  id uuid primary key default uuidv7(), code text not null,
  type_code text not null references docs.document_types(code), title text not null,
  issuer_name text, issuer_party_id uuid references core.parties(id), external_number text,
  current_version_id uuid, retention_code text references docs.retention_policies(code), retain_until date);
create table docs.document_versions (
  id uuid primary key default uuidv7(), document_id uuid not null references docs.documents(id),
  version_no int not null, sha256 char(64) not null, mime_type text not null, size_bytes bigint not null check (size_bytes > 0),
  storage_ref text not null, original_name text not null,
  issued_on date, valid_from date, valid_until date, fields jsonb not null default '{}',
  status text not null default 'recibido' check (status in
    ('recibido','cuarentena','rechazado','normalizado','en_revision','observado','aprobado','vencido','revocado','archivado')),
  uploaded_by uuid not null references core.users(id), status_reason text,
  unique (document_id, version_no));
create index on docs.document_versions (sha256);
alter table docs.documents add foreign key (current_version_id) references docs.document_versions(id);
alter table core.organizations add constraint organizations_submitted_rif_version_fk
  foreign key (submitted_rif_version_id) references docs.document_versions(id);
create table docs.document_links (                  -- un original, muchas referencias
  id uuid primary key default uuidv7(), document_id uuid not null references docs.documents(id),
  entity_type text not null, entity_id uuid not null, purpose text not null,
  is_required boolean not null default false, unique (document_id, entity_type, entity_id, purpose));
create index on docs.document_links (entity_type, entity_id);
create table docs.evidence_reviews (
  id uuid primary key default uuidv7(), document_version_id uuid not null references docs.document_versions(id),
  document_id uuid not null references docs.documents(id), reviewer_id uuid not null references core.users(id),
  uploaded_by uuid not null, result text not null check (result in ('aprobado','observado','revocado')),
  reason text, reviewed_at timestamptz not null default now(),
  check (reviewer_id <> uploaded_by), check (result = 'aprobado' or reason is not null));

create table ops.audit_events (
  id uuid primary key default uuidv7(), organization_id uuid, user_id uuid, session_id uuid, recinto_id uuid,
  action text not null, entity_type text not null, entity_id uuid, result text not null check (result in ('ok','denegado','error')),
  reason text, changes jsonb, access_mode text not null, ip inet, trace_id text not null,
  occurred_at timestamptz not null default clock_timestamp());
create index on ops.audit_events (entity_type, entity_id, occurred_at);
create index on ops.audit_events (occurred_at);
create table ops.audit_seals (                      -- huella encadenada de un tramo de bitácora
  seq bigint primary key, from_at timestamptz not null, to_at timestamptz not null, row_count bigint not null,
  prev_digest char(64) not null, digest char(64) not null, sealed_at timestamptz not null default now(), check (to_at > from_at));
create table ops.outbox_events (
  id uuid primary key default uuidv7(), name text not null, version int not null default 1, organization_id uuid,
  aggregate_type text not null, aggregate_id uuid not null, payload jsonb not null,
  status text not null default 'pendiente' check (status in ('pendiente','entregado','fallido')),
  attempts int not null default 0, next_attempt_at timestamptz not null default now(), last_error text);
create index on ops.outbox_events (next_attempt_at) where status = 'pendiente';
create table ops.inbox_events (
  event_id uuid not null, consumer_code text not null, processed_at timestamptz not null default now(),
  primary key (event_id, consumer_code));
create table ops.internal_jobs (
  id uuid primary key default uuidv7(), kind text not null, payload jsonb not null default '{}', run_at timestamptz not null,
  status text not null default 'pendiente' check (status in ('pendiente','en_curso','hecho','fallido')),
  attempts int not null default 0, locked_until timestamptz, last_error text, unique_key text unique);
create table ops.idempotency_keys (
  organization_id uuid not null, operation text not null, key text not null, request_hash char(64) not null,
  response_status int, response_body jsonb, expires_at timestamptz not null, primary key (organization_id, operation, key));
create table ops.notifications (
  id uuid primary key default uuidv7(), user_id uuid not null references core.users(id), organization_id uuid,
  severity text not null check (severity in ('info','aviso','critico')), title text not null, body text not null,
  entity_type text, entity_id uuid, dedupe_key text, read_at timestamptz, unique (user_id, dedupe_key));
create table ops.incident_reports (
  id uuid primary key default uuidv7(), code text not null, kind text not null check (kind in ('seguridad','operativo','hse','datos')),
  severity text not null check (severity in ('baja','media','alta','critica')), summary text not null,
  status text not null default 'abierto' check (status in ('abierto','contenido','resuelto','cerrado')),
  corrective_action text, owner_id uuid references core.users(id), dedupe_key text unique);
create table ops.sla_policies (
  priority text primary key check (priority in ('P1','P2','P3','P4')), first_response_minutes int not null);
create table ops.support_tickets (
  id uuid primary key default uuidv7(), code text not null, subject text not null, category text not null,
  priority text not null references ops.sla_policies(priority),
  status text not null default 'abierto' check (status in ('abierto','asignado','en_atencion','en_espera','resuelto','cerrado')),
  requester_id uuid not null references core.users(id), assignee_id uuid references core.users(id),
  first_response_due timestamptz not null, first_response_at timestamptz, entity_type text, entity_id uuid);
create table ops.ticket_messages (
  id uuid primary key default uuidv7(), ticket_id uuid not null references ops.support_tickets(id),
  author_id uuid not null references core.users(id), body text not null, is_internal boolean not null default false);
create table ops.help_articles (
  id uuid primary key default uuidv7(), slug text not null unique, category text not null, title text not null,
  body text not null, status text not null default 'borrador' check (status in ('borrador','publicado','retirado')));
create table ops.local_observations (               -- lecturas manuales; reemplaza sensores
  id uuid primary key default uuidv7(), recinto_id uuid not null references core.recintos(id),
  entity_type text not null, entity_id uuid not null,
  metric text not null check (metric in ('temperatura','humedad','peso','nivel','condicion')),
  value numeric(18,4), unit text references core.uom(code), note text, instrument text, instrument_calibrated_until date,
  observed_at timestamptz not null, observed_by uuid not null references core.users(id),
  recorded_offline boolean not null default false, check (value is not null or note is not null));

insert into ops.sla_policies values ('P1',60),('P2',240),('P3',480),('P4',1440);

select core.register_table(t::regclass, 'catalogo') from unnest(array['docs.document_types','docs.retention_policies',
  'ops.sla_policies','ops.help_articles']) t;
select core.register_table('docs.documents', 'delegada', 'document', 'id');
select core.register_table('docs.document_versions', 'delegada', 'document', 'document_id');
select core.register_table('docs.document_links', 'delegada', 'document', 'document_id');
select core.register_table('docs.evidence_reviews', 'delegada', 'document', 'document_id');
select core.register_table('ops.audit_events', 'auditoria');
select core.register_table(t::regclass, 'interna') from unnest(array['ops.audit_seals','ops.outbox_events','ops.inbox_events','ops.internal_jobs']) t;
select core.register_table(t::regclass, 'propia') from unnest(array['ops.idempotency_keys','ops.incident_reports','ops.local_observations']) t;
select core.register_table('ops.notifications', 'usuario');
select core.register_table('ops.support_tickets', 'compartida');
select core.register_table('ops.ticket_messages', 'compartida');
select core.make_append_only(t::regclass) from unnest(array['ops.audit_events','ops.audit_seals','docs.evidence_reviews']) t;
```

### Sellado de la bitácora

```sql
create function ops.audit_digest(p_prev text, p_from timestamptz, p_to timestamptz, out n bigint, out digest text)
language sql stable set search_path = '' as $$
  select count(*), encode(sha256(convert_to(p_prev || coalesce(string_agg(jsonb_build_array(
    a.id, a.organization_id, a.recinto_id, a.user_id, a.session_id, a.action, a.entity_type, a.entity_id, a.result, a.reason,
    a.changes, a.access_mode, a.ip, a.trace_id, extract(epoch from a.occurred_at))::text, E'\n' order by a.occurred_at, a.id), ''), 'UTF8')), 'hex')
  from ops.audit_events a where a.occurred_at >= p_from and a.occurred_at < p_to $$;

-- El margen supera la duración máxima de una transacción: ninguna fila puede aparecer después en un tramo sellado
create function ops.seal_audit(p_margin interval default '5 minutes') returns bigint
language plpgsql security definer set search_path = '' as $$
declare last_seal ops.audit_seals; cut timestamptz := clock_timestamp() - p_margin; d record; start_at timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('ops.seal_audit', 0));
  select * into last_seal from ops.audit_seals order by seq desc limit 1;
  start_at := coalesce(last_seal.to_at, timestamptz '2000-01-01 00:00:00+00');
  if cut <= start_at then return null; end if;
  select * into d from ops.audit_digest(coalesce(last_seal.digest, repeat('0', 64)), start_at, cut);
  insert into ops.audit_seals (seq, from_at, to_at, row_count, prev_digest, digest)
  values (coalesce(last_seal.seq, 0) + 1, start_at, cut, d.n, coalesce(last_seal.digest, repeat('0', 64)), d.digest);
  return coalesce(last_seal.seq, 0) + 1;
end $$;

-- Devuelve los sellos que ya no coinciden con la bitácora; vacío significa íntegra
create function ops.broken_audit_seals() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.seq from ops.audit_seals s cross join lateral ops.audit_digest(s.prev_digest, s.from_at, s.to_at) d
  where d.digest <> s.digest or d.n <> s.row_count
     or s.prev_digest <> coalesce((select p.digest from ops.audit_seals p where p.seq = s.seq - 1), repeat('0', 64)) $$;

grant select, insert on ops.audit_seals to agd_security;
alter function ops.seal_audit(interval) owner to agd_security;
alter function ops.broken_audit_seals() owner to agd_security;
```

El sello se calcula en el worker y no dentro de cada comando. Encadenar fila a fila obligaría a ejecutar de uno en uno todos los comandos de una empresa.

`document_links` evita duplicar originales: el mismo BL se vincula al expediente, al contenedor y a la orden de ingreso.

## Carga de un archivo

1. La API comprueba el permiso y el límite de 25 MB antes de leer el cuerpo.
2. Escribe en `cuarentena/` y calcula el SHA-256 durante la escritura.
3. Compara la firma binaria con PDF, JPG, PNG, XML o XLSX. La extensión no cuenta.
4. Pide a ClamAV que lo examine. Si ClamAV no responde, el documento se queda en cuarentena y la API devuelve 503.
5. Mueve el archivo a `originales/{aaaa}/{mm}/{sha256}` y pasa a `normalizado`.
6. Si ese hash ya existe en la organización, avisa y ofrece vincular el existente.

La descarga pasa siempre por la API, comprueba el permiso, recalcula el hash y queda en la bitácora. Un hash distinto bloquea la descarga y abre un incidente.

## Comandos

| Comando                                    | Permiso                  | Reglas                                                                            |
| ------------------------------------------ | ------------------------ | --------------------------------------------------------------------------------- |
| `POST /v1/documents`                       | `docs.document.create`   | Archivo, tipo, emisor y vínculo. 422 si el tipo exige vigencia y falta            |
| `POST /v1/documents/{id}/versions`         | `docs.document.create`   | La versión nueva vuelve a `recibido`; la aprobada sigue vigente hasta sustituirla |
| `GET /v1/document-versions/{id}/content`   | `docs.document.read`     | Adjunto con nombre seguro; registra la descarga                                   |
| `POST /v1/document-versions/{id}/review`   | `docs.evidence.review`   | Otra persona; motivo si observa                                                   |
| `POST /v1/document-versions/{id}/revoke`   | `docs.evidence.review`   | Motivo; publica el evento que invalida decisiones dependientes                    |
| `GET /v1/audit-events`                     | `ops.audit.read`         | Filtro por entidad, usuario, acción y fechas                                      |
| `POST /v1/incidents`                       | `ops.incident.create`    | Un incidente crítico avisa a administración                                       |
| `POST /v1/support/tickets`                 | Sesión                   | Calcula el vencimiento en horas hábiles                                           |
| `POST /v1/support/tickets/{id}/messages`   | Solicitante o agente     | Las notas internas no se muestran al cliente                                      |
| `PATCH /v1/support/tickets/{id}`           | `ops.ticket.manage`      | Asignar, cambiar prioridad y cerrar con resolución                                |
| `POST`, `PATCH /v1/help-articles[/{slug}]` | `ops.help.manage`        | Modo `platform`; publicar exige título, contenido y etapa                         |
| `POST /v1/observations`                    | `ops.observation.create` | Si el instrumento tiene la calibración vencida, se guarda con advertencia         |
| `POST /v1/platform/events/{id}/retry`      | `ops.job.manage`         | Solo eventos fallidos                                                             |

**Eventos:** `docs.evidence.reviewed`, `docs.evidence.revoked`, `docs.evidence.expired`, `ops.incident.opened`, `ops.observation.recorded`.

## Reglas

1. Una evidencia sin revisión no cambia ningún estado de negocio.
2. Un trabajo nocturno vence las versiones caducadas y avisa 30, 15, 7 y 1 día antes.
3. La bitácora guarda usuario, organización, acción, resultado e identificador. Nunca contraseñas, códigos ni contenido de archivos.
4. El worker sella la bitácora cada 15 minutos. Cada sello resume un tramo e incluye la huella del anterior; una verificación diaria detecta filas cambiadas, agregadas o borradas. La última huella se imprime en el informe diario de operación, para que exista una copia fuera de la base.
5. No se elimina ningún archivo hasta que jurídico apruebe la política de retención ([J2](../05-pendientes-y-decisiones.md)).

## Pantallas

| Ruta                       | Contenido                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `/app/documentos`          | Búsqueda, carga, versiones, vínculos y vencimientos                                |
| `/app/revision-documental` | Bandeja con el visor a un lado y los campos al otro; aprobar u observar            |
| `/app/agd/auditoria`       | Línea de tiempo por operación y exportación                                        |
| `/app/soporte`             | Vista de solicitante o de agente según el rol, con el tiempo restante de respuesta |
| `/app/notificaciones`      | Avisos agrupados por severidad                                                     |
| `/app/ti`                  | Eventos fallidos, trabajos, espacio en disco, copias y verificación de bitácora    |

## Historias

| Código   | Historia                             | Criterio de aceptación                                                              |
| -------- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| CU-088   | Cargar y versionar documento         | Un ejecutable renombrado como PDF se rechaza; la versión anterior sigue consultable |
| CU-089   | Consultar evidencia autorizada       | Sin vínculo ni concesión la respuesta es 404; toda descarga queda registrada        |
| CU-090   | Consultar historial de una operación | Muestra quién, qué, cuándo y resultado, en orden, desde cualquier entidad           |
| CU-091   | Detectar intento de acceso cruzado   | Pedir 3 registros ajenos en 10 min abre un incidente; quien lo intenta solo ve 404  |
| CU-092   | Registrar incidente de seguridad     | No puede cerrarse sin acción correctiva                                             |
| CU-096   | Alertar vencimientos y bloqueos      | Cada aviso aparece una sola vez por umbral y enlaza al registro                     |
| CU-098   | Gestionar ticket de soporte          | Un P1 creado el viernes a última hora vence en la primera hora hábil siguiente      |
| P-DOC-01 | Mantener tipos documentales          | Los 144 tipos se cargan con su código original                                      |
| P-DOC-02 | Publicar artículos de ayuda          | Solo los publicados aparecen en `/ayuda`                                            |
| P-OPS-01 | Operar eventos y trabajos fallidos   | Reintentar un evento ya procesado no duplica su efecto                              |
| P-OPS-02 | Registrar observación manual         | Conserva instrumento, hora de la lectura y hora de la carga                         |
