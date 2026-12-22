# Arquitectura y convenciones

Este documento fija las reglas que comparten los 15 módulos. Los diseños de [`dominios/`](dominios) dan por aplicadas estas convenciones y no las repiten.

## 1. Componentes

```mermaid
flowchart LR
  N[Navegador] -->|HTTPS| P[Proxy inverso]
  P -->|/| W[apps/web<br/>Next.js: interfaz]
  P -->|/v1| A[apps/api<br/>NestJS: 15 módulos]
  W -->|/v1 en servidor| A
  A --> D[(PostgreSQL 18<br/>11 esquemas)]
  A --> F[/Archivos locales/]
  A -->|escaneo| C[ClamAV local]
  J[worker<br/>mismo código que la API] --> D
  J --> F
  J -->|una sola dirección| L[/Lago de datos/]
```

| Proceso  | Responsabilidad                                                        | No puede                                      |
| -------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| `web`    | Renderizar páginas y formularios                                       | Acceder a la base de datos o decidir permisos |
| `api`    | Validar, autorizar y ejecutar comandos dentro de una transacción       | Ejecutar tareas que duren más de 10 s         |
| `worker` | Entregar eventos, vencer evidencias, generar reportes y copiar al lago | Recibir peticiones de usuarios                |

`api` y `worker` son el mismo paquete con dos puntos de entrada. Comparten reglas de negocio y se despliegan con la misma versión.

## 2. Módulos y dependencias

Cada módulo es dueño exclusivo de la escritura en sus tablas. Otro módulo solo puede llamar a lo que exporta su archivo `index.ts`.

| Nivel | Módulo               | Esquema   | Puede llamar a                                                                                   |
| ----: | -------------------- | --------- | ------------------------------------------------------------------------------------------------ |
|     0 | `identity`           | `core`    | Ninguno                                                                                          |
|     0 | `audit-support`      | `ops`     | `identity`                                                                                       |
|     1 | `documents`          | `docs`    | Nivel 0                                                                                          |
|     1 | `local-observations` | `ops`     | Niveles 0 y 1                                                                                    |
|     2 | `marketplace`        | `market`  | Niveles 0 y 1                                                                                    |
|     2 | `lms`                | `lms`     | Niveles 0 y 1                                                                                    |
|     3 | `wms`                | `wms`     | Niveles 0 a 2                                                                                    |
|     4 | `agd-core`           | `agd`     | Niveles 0 a 3                                                                                    |
|     5 | `agd-titles`         | `agd`     | Niveles 0 a 4                                                                                    |
|     5 | `customs`            | `customs` | Niveles 0 a 4                                                                                    |
|     5 | `tax-compliance`     | `fiscal`  | Niveles 0 a 4 y `customs`                                                                        |
|     5 | `tos`                | `tos`     | Niveles 0 a 4                                                                                    |
|     6 | `erp-core`           | `erp`     | Niveles 0 a 5                                                                                    |
|     6 | `payments`           | `erp`     | Niveles 0 a 5 y `erp-core`                                                                       |
|     7 | `agd-release`        | `agd`     | Todos los anteriores, mediante `EligibilityCheck` y los comandos que exportan `wms` y `agd-core` |

La carpeta `platform/` no es un módulo. Ofrece conexión, contexto, archivos y cifrado, y es la única que inserta en la bitácora, la bandeja de salida y las claves de idempotencia. Todos los módulos la usan.

Un nivel inferior nunca llama a uno superior. Si necesita avisarle, publica un evento. La integración continua comprueba esta tabla con `dependency-cruiser`.

Las claves foráneas entre esquemas están permitidas. Protegen la integridad, pero no dan derecho a escribir en la tabla ajena. Si la tabla referida pertenece a una etapa que puede llegar después, la clave la crea la migración de la etapa que llegue en segundo lugar; en los diseños esos bloques empiezan por `-- claves cruzadas`.

### Cuándo usar transacción y cuándo evento

| Situación                                                               | Mecanismo                               | Ejemplo                                                   |
| ----------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------- |
| Si una parte falla, la otra no debe existir                             | Llamada directa en la misma transacción | Entregar mercancía: orden, existencias, custodia y puerta |
| El efecto puede llegar segundos después sin que los datos queden falsos | Evento por outbox                       | Facturar el servicio, notificar, actualizar reputación    |

## 3. Aislamiento entre organizaciones

Un filtro simple por `organization_id` no alcanza en este sistema: un contrato de depósito pertenece a la vez al depositante y al AGD, y un expediente aduanero lo usan tres o más empresas. Por eso cada tabla se registra con una **clase de acceso**:

| Clase        | Quién lee                                              | Quién escribe                                     | Ejemplo                                      |
| ------------ | ------------------------------------------------------ | ------------------------------------------------- | -------------------------------------------- |
| `catalogo`   | Todos                                                  | Personal de plataforma                            | Monedas, tipos de documento                  |
| `propia`     | La organización dueña                                  | La organización dueña                             | Asientos contables                           |
| `bilateral`  | La dueña y su contraparte                              | Solo la dueña                                     | Pedido a un prestador, existencias, facturas |
| `compartida` | La dueña y su contraparte                              | Ambas                                             | Tickets de soporte                           |
| `delegada`   | Las dos anteriores y quien tenga una concesión vigente | La dueña y quien tenga una concesión de escritura | Expediente aduanero                          |
| `publicable` | Todos si está publicada; si no, la dueña               | La dueña y moderación                             | Publicación del marketplace                  |
| `usuario`    | El usuario dueño                                       | El usuario, el inicio de sesión y el worker       | Sesiones, avisos                             |
| `interna`    | Worker y plataforma                                    | Cualquier transacción inserta; worker actualiza   | Outbox                                       |
| `auditoria`  | La organización afectada y plataforma                  | Solo inserción                                    | Bitácora                                     |

`organization_id` identifica a quien **presta u opera**. `counterparty_org_id` identifica al **cliente**. Las concesiones viven en `core.access_grants`, siempre con alcance y vencimiento, y solo valen si las otorgó **la dueña del registro**: conceder acceso a algo ajeno no abre nada. Así entran el agente aduanal, el acreedor prendario y el revisor documental.

Cada petición abre una transacción y fija su contexto con `SET LOCAL`. El rol de la aplicación no es dueño de las tablas y no puede saltarse las políticas.

Los roles se crean una sola vez por servidor, con el usuario administrador de PostgreSQL. Las migraciones las ejecuta `agd_owner`, que **no** es superusuario:

```sql
-- infra/postgres/01-roles.sql
do $$
declare r text;
begin
  foreach r in array array[
    'agd_owner login', 'agd_app nologin',           -- dueño de las tablas; privilegios de la aplicación
    'agd_security nologin bypassrls',               -- dueño de las pocas funciones que miran entre empresas
    'agd_api login', 'agd_worker login'] loop
    if not exists (select 1 from pg_roles where rolname = split_part(r, ' ', 1)) then execute 'create role ' || r; end if;
  end loop;
end $$;
grant agd_app to agd_api, agd_worker, agd_owner;
grant agd_security to agd_owner;
alter role agd_api set transaction_timeout = '30s';
alter role agd_worker set transaction_timeout = '240s';
```

```sql
create extension if not exists btree_gist;
create schema core;   create schema market; create schema agd;  create schema tos;
create schema wms;    create schema customs; create schema fiscal; create schema lms;
create schema erp;    create schema docs;   create schema ops;

grant usage on schema core, market, agd, tos, wms, customs, fiscal, lms, erp, docs, ops to agd_app, agd_security;
grant create on schema core, ops, wms, erp, lms to agd_security;   -- exigido para ser dueño de sus funciones

create function core.current_org() returns uuid language sql stable
  as $$ select nullif(current_setting('app.org_id', true), '')::uuid $$;
create function core.current_user_id() returns uuid language sql stable
  as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
-- public | auth | tenant | platform | worker
create function core.access_mode() returns text language sql stable
  as $$ select coalesce(nullif(current_setting('app.mode', true), ''), 'public') $$;

-- Solo vale la concesión que otorgó la dueña del registro (p_owner)
create function core.has_grant(p_type text, p_id uuid, p_scope text, p_owner uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (
    select 1 from core.access_grants g
    where g.grantee_org_id = core.current_org() and g.organization_id = p_owner
      and g.resource_type = p_type and g.resource_id = p_id
      and g.revoked_at is null and now() >= g.valid_from and now() < g.valid_until
      and (p_scope = 'read' or g.scope = 'write'));
end $$;

create function core.register_table(
  p_table regclass, p_class text, p_root_type text default null, p_root_col text default 'id')
returns void language plpgsql as $$
declare
  t text := p_table::text;
  own constant text := 'organization_id = core.current_org()';
  shared constant text := '(organization_id = core.current_org() or counterparty_org_id = core.current_org())';
  r text; i text; w text;
begin
  execute format('alter table %s
    add column if not exists created_at timestamptz not null default now(),
    add column if not exists created_by uuid,
    add column if not exists updated_at timestamptz not null default now(),
    add column if not exists row_version integer not null default 1', t);
  if p_class in ('propia','bilateral','compartida','delegada','publicable') then
    execute format('alter table %s add column if not exists organization_id uuid not null references core.organizations(id)', t);
    execute format('create index on %s (organization_id)', t);
  end if;
  if p_class in ('bilateral','compartida','delegada') then
    execute format('alter table %s add column if not exists counterparty_org_id uuid references core.organizations(id)', t);
    execute format('create index on %s (counterparty_org_id)', t);
  end if;
  if p_class = 'publicable' then
    execute format('alter table %s add column if not exists is_public boolean not null default false', t);
  end if;
  case p_class
    when 'catalogo'   then r := 'true'; w := 'core.access_mode() = ''platform'''; i := w;
    when 'propia'     then r := own;  w := own;  i := own;
    when 'bilateral'  then r := shared; w := own;  i := own;
    when 'compartida' then r := shared; w := shared; i := shared;
    when 'delegada'   then
      r := shared || format(' or core.has_grant(%L, %I, ''read'', organization_id)', p_root_type, p_root_col);
      w := own || format(' or core.has_grant(%L, %I, ''write'', organization_id)', p_root_type, p_root_col); i := w;
    when 'publicable' then
      r := 'is_public or ' || own || ' or core.access_mode() = ''platform''';
      w := own || ' or core.access_mode() = ''platform'''; i := w;
    when 'usuario'    then
      r := 'user_id = core.current_user_id() or core.access_mode() in (''auth'',''worker'')'; w := r; i := r;
    when 'interna'    then r := 'core.access_mode() in (''worker'',''platform'')'; w := r; i := 'true';
    when 'auditoria'  then
      r := 'organization_id = core.current_org() or core.access_mode() = ''platform'''; w := 'false'; i := 'true';
    else raise exception 'clase de acceso desconocida: %', p_class;
  end case;
  execute format('alter table %s enable row level security', t);
  execute format('alter table %s force row level security', t);
  execute format('create policy leer on %s for select to agd_app using (%s)', t, r);
  execute format('create policy crear on %s for insert to agd_app with check (%s)', t, i);
  execute format('create policy cambiar on %s for update to agd_app using (%s) with check (%s)', t, w, w);
  execute format('create policy borrar on %s for delete to agd_app using (%s)', t, w);
  execute format('grant select, insert, update, delete on %s to agd_app', t);
  execute format('grant select on %s to agd_security', t);
end $$;

-- Dice a la API de quién es un registro que la petición no puede ver. Solo sirve para anotar el intento; nunca se devuelve
create function core.owner_of(p_table regclass, p_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare o uuid;
begin
  execute format('select organization_id from %s where id = $1', p_table::text) into o using p_id;
  return o;
end $$;
alter function core.owner_of(regclass, uuid) owner to agd_security;

create function core.reject_change() returns trigger language plpgsql as $$
begin raise exception 'registro inalterable: %.%', tg_table_schema, tg_table_name using errcode = '23514'; end $$;
create function core.make_append_only(p_table regclass) returns void language plpgsql as $$
begin
  execute format('create trigger inalterable before update or delete on %s
                  for each row execute function core.reject_change()', p_table::text);
end $$;
```

**Lo que esto protege y lo que no.** Evita que un filtro olvidado en el código filtre datos. No protege si alguien controla el servidor de la API, porque el contexto lo fija la propia API. Por eso la autorización del servidor sigue siendo obligatoria.

**Escribir datos de otra organización.** Al confirmar un pedido, el cliente debe reservar capacidad que es del prestador. Para esos casos existe `withOrganization(orgId, motivo, función)`: cambia el contexto dentro de la misma transacción, lo restaura al terminar y deja constancia en la bitácora. Solo pueden usarlo los comandos de esta lista, que la integración continua comprueba:

| Comando                                                                                     | Contexto que toma                                        |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Confirmar o cancelar pedido                                                                 | Cada prestador del pedido                                |
| Invitar a cotizar; aceptar una cotización                                                   | Cada prestador invitado; el que cotizó                   |
| Responder una solicitud                                                                     | El cliente que la abrió, solo para marcarla `respondida` |
| Aceptar u observar una ejecución; abrir una disputa                                         | El prestador del subpedido                               |
| Crear o cancelar ingreso, salida o servicio como depositante; dar conformidad a un servicio | El AGD del contrato                                      |
| Otorgar un mandato                                                                          | El AGD elegido                                           |
| Abrir o completar un expediente, o proponer un vínculo, como importador o agente            | El AGD dueño del expediente                              |
| Cargar documento en un expediente u otro registro compartido                                | La dueña de ese registro                                 |
| Avisar o registrar un pago                                                                  | El emisor de la factura                                  |
| Matricular personal de la empresa                                                           | La academia                                              |
| Reservar cita de camión                                                                     | La terminal dueña de la franja                           |
| Consumidores de eventos                                                                     | La organización del evento                               |
| Trabajos programados                                                                        | Cada organización, una por una                           |
| Abrir incidente por acceso ajeno                                                            | La organización `plataforma`                             |

Antes de cambiar de contexto, el comando comprueba que la empresa es contraparte del registro. Dentro, solo escribe lo que su fila nombra, siempre en el estado inicial: un depositante crea una salida `solicitada`, nunca `autorizada`. Este es el único camino por el que una contraparte escribe; una consulta olvidada no abre otro.

Los modos `platform` y `auth` solo se activan en rutas marcadas en el código y cada uso queda en la bitácora. El modo `platform` **no** abre tablas `propia`, `bilateral` ni `delegada`: soporte y superadministración necesitan una concesión temporal, como exigen las fuentes.

**Alcance de las concesiones.** Solo abren recursos de clase `delegada`: documentos, expedientes, mandatos, títulos y disputas. No dan acceso a pedidos, inventario, salidas ni contabilidad. Si soporte necesita verlos, el cliente adjunta la información al ticket. Si hace falta que una persona externa opere, se la invita como miembro con vencimiento.

## 4. Convenciones de datos

| Tema                 | Regla                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identificador        | `uuid` versión 7. El usuario ve un código legible, único por organización y año: `EXP-2026-001245`                                                          |
| Columnas automáticas | `register_table` agrega `created_at`, `created_by`, `updated_at`, `row_version` y las columnas de organización de su clase. El SQL de los diseños las omite |
| Fechas               | `timestamptz` en UTC; la interfaz muestra `America/Caracas`. Los días sin hora usan `date`                                                                  |
| Cantidades           | `numeric(18,4)` junto con su unidad                                                                                                                         |
| Dinero               | Precio unitario `numeric(20,6)`, total `numeric(18,2)`, siempre con moneda. Redondeo de mitad hacia arriba, por línea                                       |
| Estados              | `text` con `check`. Las transiciones se validan en el servicio                                                                                              |
| Concurrencia         | La petición envía `If-Match` con `row_version`. Si otro usuario cambió el registro, responde 409                                                            |
| Borrado              | No se borran hechos de negocio. Se anulan con motivo o se compensan con un registro inverso                                                                 |
| Nombres              | Tablas y columnas en inglés, como en las fuentes. Interfaz y mensajes en español                                                                            |

## 5. Convenciones de la API

- Prefijo `/v1`. Recursos en plural y acciones como subruta: `POST /v1/agd/release-orders/{id}/authorize`.
- Los esquemas Zod de `packages/contracts` validan en ambos extremos y generan OpenAPI.
- Listados con cursor: `?cursor=&limit=`, 50 filas por defecto y 200 como máximo.
- Errores en formato `application/problem+json` (RFC 9457), con `code` estable y `traceId`.

| Código | Cuándo                                                                                             |
| -----: | -------------------------------------------------------------------------------------------------- |
|    400 | El cuerpo no cumple el esquema                                                                     |
|    401 | No hay sesión válida                                                                               |
|    403 | Hay sesión, pero falta el permiso                                                                  |
|    404 | No existe, o pertenece a otra organización. No se revela la diferencia                             |
|    409 | Versión desactualizada, estado incompatible o clave de idempotencia reutilizada con otro contenido |
|    413 | El archivo supera 25 MB                                                                            |
|    422 | El formato es válido, pero incumple una regla de negocio                                           |
|    428 | Falta `If-Match` en una actualización                                                              |
|    429 | Límite de intentos superado                                                                        |
|    503 | Dependencia interna no disponible                                                                  |

**Consultas.** Todo recurso tiene `GET` de lista y de detalle, aunque los diseños solo enumeren comandos. Exigen el permiso de lectura de su área:

| Permiso              | Recursos                                                       |
| -------------------- | -------------------------------------------------------------- |
| `market.order.read`  | Solicitudes, cotizaciones, pedidos, subpedidos y ejecuciones   |
| `agd.contract.read`  | Contratos, tarifas, servicios y cargos                         |
| `agd.custody.read`   | Ingresos, actas, custodias, discrepancias e inspecciones       |
| `agd.title.read`     | Certificados, prendas y su historia                            |
| `agd.release.read`   | Salidas, condiciones, autorizaciones, actas y pases            |
| `wms.stock.read`     | Existencias, ubicaciones, reservas y conteos                   |
| `customs.case.read`  | Expedientes, transporte, declaraciones, retenciones y vínculos |
| `fiscal.record.read` | Reglas, liquidaciones, evidencias, obligaciones y libros       |
| `erp.ledger.read`    | Facturas, pagos, asientos, compras y presupuesto               |
| `tos.operation.read` | Escalas, muelles, patio, citas y transferencias                |
| `lms.record.read`    | Matrículas, resultados y competencias                          |

**Idempotencia.** Es obligatoria (`Idempotency-Key`) en confirmar pedido, registrar comprobante, confirmar recepción, contabilizar y entregar. Se guarda el hash del contenido durante 7 días en `ops.idempotency_keys`.

## 6. Eventos internos

```mermaid
sequenceDiagram
  participant S as Servicio
  participant DB as PostgreSQL
  participant W as Worker
  participant C as Consumidor
  S->>DB: cambio de negocio + fila en outbox (misma transacción)
  W->>DB: toma pendientes con SKIP LOCKED
  W->>C: entrega
  C->>DB: efecto + fila en inbox (misma transacción)
  Note over C,DB: Si la fila ya existe, no repite el efecto
```

- Nombre: `dominio.entidad.hecho`, en pasado. La carga lleva `eventId`, `version`, `organizationId`, `occurredAt`, identificadores y una **copia de los datos de negocio que necesitan sus consumidores**: importes, moneda, cantidades y referencias. Su esquema Zod está en `packages/contracts`. No lleva datos personales.
- Un consumidor no consulta a un módulo de nivel superior para completar un evento. Si le falta un dato, se agrega a la carga con una `version` nueva.
- Entrega «al menos una vez». Reintentos a 10 s, 1 min, 10 min, 1 h y 6 h. Después pasa a `fallido` y avisa a `/app/ti`.
- El orden solo se garantiza dentro de una misma entidad (`aggregate_id`).

## 7. Estructura del código

```text
apps/
  web/app/(publico)/          portal
  web/app/app/                paneles privados por ruta
  api/src/main.ts             entrada de la API
  api/src/worker.ts           entrada del worker
  api/src/platform/           base de datos, contexto, errores, outbox, archivos
  api/src/modules/<modulo>/
    index.ts                  única superficie pública
    <modulo>.module.ts
    http/                     controladores
    application/              comandos y consultas
    domain/                   estados, reglas y cálculos sin dependencias
    infrastructure/           repositorios
  api/migrations/             NNNN_descripcion.sql
  api/test/                   integración y caso GOB-DEMO-001
packages/
  contracts/src/<modulo>/     esquemas Zod, permisos, eventos y códigos de error
  ui/                         componentes visuales
```

La carpeta `domain/` no importa NestJS ni la base de datos. Ahí viven los cálculos de tarifa, liberación y contabilidad, y por eso se prueban sin infraestructura.

## 8. Tecnología

Versiones marcadas como propuesta hasta cerrar [D3 y D4](05-pendientes-y-decisiones.md).

| Necesidad              | Elección                                        | Motivo                                                |
| ---------------------- | ----------------------------------------------- | ----------------------------------------------------- |
| Ejecución              | Node.js 24 LTS                                  | La versión 20 dejó de tener soporte en abril de 2026  |
| API                    | NestJS con adaptador Fastify                    | NestJS es requisito de las fuentes                    |
| Base de datos          | PostgreSQL 18                                   | Requisito R01; incluye `uuidv7()`                     |
| Acceso a datos         | Drizzle para consultas, SQL para migrar         | RLS, exclusiones y funciones se escriben en SQL       |
| Contratos              | Zod                                             | Ya está en el repositorio                             |
| Trabajos               | Tablas `ops` y worker propio                    | Las fuentes definen outbox, inbox y trabajos internos |
| Pruebas                | Vitest, Testcontainers y Playwright             | Reglas, PostgreSQL real y navegador                   |
| PDF y hojas de cálculo | Generación en el worker, sin servicios externos | Autonomía exigida por las fuentes                     |

No se agregan Redis, colas externas, buscador ni microservicios. PostgreSQL cubre esas funciones para la carga prevista; se reconsidera con mediciones, no por anticipado.

## 9. Seguridad

| Amenaza                                | Control                                                                               | Prueba                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Ver datos de otra empresa              | Permiso en servidor, RLS y respuesta 404                                              | Cada recurso se pide desde una empresa ajena         |
| Aprobar lo propio siendo la otra parte | La contraparte solo lee; el permiso exige ser la dueña del registro                   | Cada comando crítico se intenta desde la contraparte |
| Robo de sesión                         | Cookie `HttpOnly`, `Secure`, `SameSite=Lax`; token opaco guardado como hash           | Revocar y repetir la petición                        |
| Petición falsificada                   | Token CSRF ligado a la sesión y comprobación de `Origin`                              | Envío sin token                                      |
| Fuerza bruta                           | 5 fallos en 15 min bloquean esa cuenta desde esa IP; 20 bloquean la cuenta y 50 la IP | Sexto intento correcto es rechazado                  |
| Archivo malicioso                      | Lista de tipos, firma binaria, 25 MB, ClamAV y descarga como adjunto                  | Ejecutable renombrado como PDF                       |
| Autoaprobación                         | Quien registra no revisa; comprobado en servidor y en base de datos                   | Misma persona intenta aprobar                        |
| Manipular la bitácora                  | Solo inserción y sellos encadenados                                                   | Intento de `UPDATE`                                  |
| Salida indebida de mercancía           | Motor de liberación con bloqueos dentro de la transacción                             | Retención creada durante la entrega                  |
| Abuso de soporte                       | Concesión temporal con motivo, visible para el cliente                                | Acceso tras el vencimiento                           |

Argon2id usa 19 MiB de memoria, 2 iteraciones y 1 hilo. La sesión vence a los 30 minutos sin uso y a las 12 horas en total. El segundo factor es obligatorio para los roles marcados como críticos en la [matriz de permisos](02-roles-y-permisos.md).

ClamAV funciona sin internet, pero sus firmas deben actualizarse a mano con un paquete descargado. Es una tarea de operación semanal.

## 10. Objetivos de operación

Las fuentes no dan volúmenes. Estos son **supuestos de diseño** para dimensionar y deben confirmarse ([D11](05-pendientes-y-decisiones.md)).

| Aspecto                   | Objetivo inicial                                    |
| ------------------------- | --------------------------------------------------- |
| Usuarios simultáneos      | 200, en 50 organizaciones                           |
| Consultas                 | p95 menor de 500 ms                                 |
| Comandos                  | p95 menor de 1 s; entrega de mercancía menor de 2 s |
| Movimientos de inventario | 5.000 por día                                       |
| Documentos                | 2.000 por día, 2 MB de media: unos 1,4 TB por año   |
| Pérdida máxima de datos   | 15 minutos (RPO), también para los archivos         |
| Recuperación              | 4 horas (RTO) para operar; simulacro trimestral     |
| Disponibilidad            | 99,5 % mensual en horario operativo                 |

**Copias.** La base se protege con archivado continuo de WAL. Los archivos no están en el WAL: como nunca cambian y su nombre es su hash, se copian cada 15 minutos a una segunda ubicación. Tras un fallo, la API lee de esa copia mientras se repone la principal; copiar 1,4 TB no cabe en 4 horas. El simulacro restaura la base y compara el hash de todos los archivos que cita. Dónde estará la segunda ubicación depende de [D5](05-pendientes-y-decisiones.md).

**Operar sin red en el puerto.** Las fuentes no lo resuelven. Para el piloto se propone:

- **Salidas: sin sistema no se entrega.** Las ocho condiciones no pueden comprobarse en papel y una retención registrada durante el corte no se vería.
- **Llegadas y conteos:** se anotan en una planilla numerada. Al volver el sistema se cargan con su hora real (`started_at`, `confirmed_at`) y se adjunta la planilla. `created_at` conserva la hora de carga, así que la diferencia queda visible.

No se diseña un modo sin conexión hasta medir los cortes reales.

## 11. Alternativas descartadas

| Alternativa                           | Ventaja                            | Por qué se descarta                                                                                                                    |
| ------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Un microservicio por motor            | Despliegue y escala independientes | Entregar mercancía afecta a cuatro dominios a la vez; exigiría compensaciones distribuidas para una operación que debe ser indivisible |
| Una base de datos por motor           | Aislamiento fuerte                 | R01 exige una sola base; impediría claves foráneas y conciliación directa                                                              |
| Una base de datos por empresa cliente | Aislamiento máximo                 | Pedidos, contratos y expedientes son compartidos entre empresas                                                                        |
| Reglas en rutas de Next.js            | Un proceso menos                   | Las fuentes exigen NestJS; mezclaría interfaz con reglas críticas y el worker no podría reutilizarlas                                  |
| Instalar Odoo para el ERP             | Contabilidad ya hecha              | Las fuentes lo prohíben: Odoo solo es referencia                                                                                       |
| Sesiones con JWT                      | Sin consulta a la base             | Revocar de inmediato (Q03) obligaría a consultar una lista de todos modos                                                              |
| Saldo de inventario editable          | Consultas simples                  | Sin movimientos no hay kardex ni explicación de diferencias                                                                            |
