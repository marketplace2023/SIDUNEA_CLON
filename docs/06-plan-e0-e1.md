# Plan de ejecución: etapas E0 y E1

Este documento es para quien programa. Indica qué archivos crear, qué debe hacer cada uno y cómo comprobarlo. Si algo obliga a decidir, es un defecto del plan: se corrige aquí antes de escribir código.

**Leer antes:** [arquitectura](01-arquitectura-y-convenciones.md), [identidad](dominios/01-identidad.md), [documentos y operación](dominios/02-documentos-auditoria-operacion.md) y [roles](02-roles-y-permisos.md).

## Reglas de trabajo

1. Las fases se hacen en orden. Cada una termina con `pnpm verify` y su comprobación de salida. El comando incorpora tareas a medida que sus paquetes y scripts entran al monorepo.
2. Las tablas delimitan el alcance y las ubicaciones. Una fase también actualiza `pnpm-lock.yaml` si cambia dependencias, junto con las pruebas, fixtures y exportaciones correspondientes a los archivos que enumera. Si hace falta cambiar el comportamiento de otra fase, se corrige primero el plan.
3. No se agregan dependencias fuera de la tabla siguiente.
4. El SQL se copia de los diseños sin cambios. Desde que existe una migración, manda la migración: se corrige con otra nueva y se actualiza el diseño.
5. En `apps/api` y `packages/contracts`, los imports relativos llevan extensión `.js`, porque NestJS 12 solo funciona con módulos ES.

En E0 y E1 se implementa en el orden de las fases. Una historia de E1 queda aceptada cuando están disponibles su API, su pantalla si corresponde y la prueba del recorrido. Al final están las fases que cubren cada historia.

## Dependencias

Las versiones se comprobaron juntas en un prototipo con Node 24.

| Paquete del repositorio | Producción                                                                                                                                                                                                                                                                                                                                 | Desarrollo                                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`              | `@nestjs/common`, `@nestjs/core` y `@nestjs/platform-fastify` ^12.7; `fastify` ^5.12; `@fastify/cookie` ^11.1; `@fastify/multipart` ^10.1; `drizzle-orm` ^0.45; `pg` ^8.23; `zod` ^4.6; `@node-rs/argon2` ^2.2; `otpauth` ^9.6; `file-type` ^22.3; `nestjs-pino` ^5.3; `pino` ^10.4; `pino-http` ^11; `reflect-metadata` ^0.2; `rxjs` ^7.8 | `@nestjs/cli` ^12; `@nestjs/testing` ^12.7; `vitest` ^5.1; `unplugin-swc` ^2; `@swc/core` ^1.16; `@testcontainers/postgresql` ^12.2; `dependency-cruiser` ^18.9; `typescript` ~5.9.3; `@types/node` ^24; `@types/pg` ^8.23 |
| `packages/contracts`    | `zod` ^4.6                                                                                                                                                                                                                                                                                                                                 | `typescript` ~5.9.3, `vitest` ^5.1                                                                                                                                                                                         |
| `apps/web`              | `react-hook-form` ^7, `@hookform/resolvers` ^5, `qrcode.react` ^4                                                                                                                                                                                                                                                                          | `@playwright/test` ^1.66                                                                                                                                                                                                   |

`nestjs-zod` no se usa: su versión 5.6 no admite NestJS 12. La validación son 15 líneas propias. ClamAV se consulta con su protocolo de red directamente, sin biblioteca.

`apps/api` usa `@repo/eslint-config` con `workspace:*` y la misma versión de ESLint que `apps/web`. `packages/contracts` usa `@repo/typescript-config` con `workspace:*`. Ambos declaran esas dependencias en sus propios manifiestos. `apps/api` declara `@repo/contracts` con `workspace:*` desde la fase 0.3.

---

# E0. Base técnica

## Fase 0.1. Entorno

La sesión de trabajo debe partir de `node --version` en `v24.x` y `pnpm --version` en `10.33.4`. En Windows, activar Node 24 con el gestor de versiones instalado, abrir una terminal nueva y repetir ambas comprobaciones. Docker Compose debe responder desde esa misma terminal. `pnpm install` actualiza el lockfile después de editar los manifiestos.

| Archivo                                                                     | Contenido                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.nvmrc`                                                                    | `24`                                                                                                                                                                                                                                                           |
| `package.json`                                                              | `engines.node`: `>=24 <25`. Scripts nuevos en la tabla siguiente                                                                                                                                                                                               |
| `pnpm-workspace.yaml`                                                       | Agregar `@swc/core` y `esbuild` a `onlyBuiltDependencies`                                                                                                                                                                                                      |
| `turbo.json`                                                                | En 0.1 mantiene las tareas actuales. En 0.2 agrega `test` (`dependsOn: ["^build"]`, `cache: false`), en 0.5 agrega `check-deps` y en 0.6 agrega `test:e2e` sin caché. Cada tarea que usa el entorno declara solo sus variables.                                |
| `.gitignore`                                                                | Agregar `.env`, `.env.api`, `.env.worker`, `var/`, `playwright-report/`, `test-results/` y `road_map/*.pdf` (D15).                                                                                                                                             |
| `.env.example`, `apps/api/.env.api.example`, `apps/api/.env.worker.example` | Variables de desarrollo separadas por proceso. Los dos archivos de API y worker se usan desde 0.3.                                                                                                                                                             |
| `infra/compose.yaml`                                                        | `postgres:18` en el puerto 5432, volumen en `/var/lib/postgresql` (en la versión 18 ya no es `/data`), administrador `postgres`, base `agd`; y `clamav/clamav:stable` en el 3310. Ambos con `healthcheck` y publicados solo en `127.0.0.1`                     |
| `infra/postgres/01-roles.sql`                                               | Primer bloque SQL de [arquitectura §3](01-arquitectura-y-convenciones.md#3-aislamiento-entre-organizaciones). Se monta en `/docker-entrypoint-initdb.d/`                                                                                                       |
| `infra/postgres/02-dev.sh`                                                  | Solo desarrollo: asigna contraseñas a `agd_owner`, `agd_api` y `agd_worker` desde variables del contenedor, y ejecuta `alter database agd owner to agd_owner`                                                                                                  |
| `apps/web/package.json`, `apps/docs/package.json`                           | `@types/node` a `^24`                                                                                                                                                                                                                                          |
| `README.md`                                                                 | Requisitos y arranque según la fase. En 0.1, copiar el ejemplo raíz a `.env`, instalar, ejecutar `pnpm db:up` y abrir web/docs con `pnpm dev`. Agregar los dos entornos locales al introducir API y worker en 0.3, y migración y semilla cuando entren en 0.4. |

| Script       | Comando                                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `db:up`      | `docker compose --env-file .env -f infra/compose.yaml up -d --wait`                                                                |
| `db:down`    | `docker compose --env-file .env -f infra/compose.yaml down`                                                                        |
| `verify`     | En 0.1, `turbo run lint check-types build && pnpm format:check`. En 0.2 suma `test` a la llamada Turbo y en 0.5 suma `check-deps`. |
| `test`       | Desde 0.2, `turbo run test`.                                                                                                       |
| `db:migrate` | Desde 0.4, `pnpm --filter api db:migrate`.                                                                                         |
| `db:seed`    | Desde 0.4, `pnpm --filter api db:seed`.                                                                                            |

| Variable                                                                             | Ejemplo de desarrollo                                                         | Uso                                                                                              |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                                                                       | `postgres://agd_api:dev@127.0.0.1:5432/agd`                                   | API                                                                                              |
| `DATABASE_WORKER_URL`                                                                | `postgres://agd_worker:dev@127.0.0.1:5432/agd`                                | Worker                                                                                           |
| `DATABASE_OWNER_URL`                                                                 | `postgres://agd_owner:dev@127.0.0.1:5432/agd`                                 | Solo migraciones y semilla                                                                       |
| `POSTGRES_PASSWORD`, `AGD_OWNER_PASSWORD`, `AGD_API_PASSWORD`, `AGD_WORKER_PASSWORD` | `dev` para cada variable                                                      | Inicialización de Compose y sus roles locales                                                    |
| `TEST_ADMIN_URL`                                                                     | Opcional. Lo define CI para una instancia desechable exclusiva de las pruebas | Tarea `test` desde 0.4, en `passThroughEnv`. Con valor ausente, Testcontainers crea la instancia |
| `WEB_ORIGIN`                                                                         | `http://localhost:3000`                                                       | Comprobación de `Origin`                                                                         |
| `API_URL`                                                                            | `http://127.0.0.1:4000`                                                       | Destino de `/v1` desde Next.js                                                                   |
| `PORT`                                                                               | `4000`                                                                        | Puerto de la API, en `127.0.0.1`                                                                 |
| `COOKIE_SECURE`                                                                      | `false`                                                                       | `true` fuera de desarrollo                                                                       |
| `TRUST_PROXY_HOPS`                                                                   | `1`                                                                           | Cuántos proxys anteceden a la API para leer la IP                                                |
| `MFA_ENCRYPTION_KEY`                                                                 | 32 bytes en base64                                                            | Cifrado de los secretos del segundo factor                                                       |
| `FILES_DIR`                                                                          | `./var/files`                                                                 | Raíz de archivos                                                                                 |
| `CLAMAV_HOST`, `CLAMAV_PORT`                                                         | `127.0.0.1`, `3310`                                                           | Antivirus                                                                                        |
| `LOG_LEVEL`                                                                          | `info`                                                                        | Registro                                                                                         |

Compose fija `POSTGRES_USER=postgres` y `POSTGRES_DB=agd`. El chequeo de PostgreSQL usa `pg_isready` para esa base. El de ClamAV exige la respuesta `PONG` del servicio `clamd` en el 3310. `.env` en la raíz contiene las contraseñas de inicialización y `DATABASE_OWNER_URL`. La API y el worker tienen sus propios archivos locales ignorados, `apps/api/.env.api` y `apps/api/.env.worker`, con sus respectivos ejemplos versionados. La API usa `DATABASE_URL`, `WEB_ORIGIN`, `PORT`, `COOKIE_SECURE`, `TRUST_PROXY_HOPS`, `MFA_ENCRYPTION_KEY`, archivos, ClamAV y registro. El worker usa `DATABASE_WORKER_URL`, archivos, ClamAV y registro. `TEST_ADMIN_URL` se inyecta solo en las pruebas. `API_URL` pertenece al entorno de Next. Para `FILES_DIR`, ambos procesos de desarrollo usan `../../var/files` relativo a `apps/api`. Las credenciales de ejemplo se usan en el entorno local.

Agregar en `.gitattributes` `infra/postgres/*.sh text eol=lf`. Configurar para PostgreSQL un intervalo de 5 s, espera de 5 s y 12 reintentos. Para ClamAV, 90 s de arranque, intervalo de 10 s, espera de 5 s y hasta 30 reintentos para la primera carga de firmas.

**Comprobación.** `pnpm db:up` termina sin error. `docker compose --env-file .env -f infra/compose.yaml ps` muestra ambos servicios como `healthy`. `pnpm verify` se ejecuta con las aplicaciones y paquetes que ya existen.

## Fase 0.2. Contratos

`packages/contracts` es ESM y se compila con `tsc` a `dist/`. Su `package.json` exporta `"./*": { "types": "./dist/*.d.ts", "default": "./dist/*.js" }`. El `tsconfig.json` extiende `@repo/typescript-config/base.json` con `rootDir: "src"` y `outDir: "dist"`.

El `tsconfig.json` de compilación incluye `src/**/*.ts`. `test/` queda fuera de `dist/` y se ejecuta con Vitest. Los scripts del paquete son `build: tsc -p tsconfig.json`, `check-types: tsc -p tsconfig.json --noEmit` y `test: vitest run`.

| Archivo                 | Exporta                                                                                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/common/ids.ts`     | `uuidSchema`; `rowVersionSchema` (entero ≥ 1)                                                                                                                                                      |
| `src/common/money.ts`   | `moneySchema`: `{ amount: string, currency: string }`. El importe viaja como texto con punto decimal; nunca como `number`                                                                          |
| `src/common/page.ts`    | `pageQuerySchema`: `cursor?` y `limit` (1 a 200, 50 por defecto); `pageOf(item)`: `{ items, nextCursor: string \| null }`                                                                          |
| `src/common/problem.ts` | `problemSchema`: `type`, `title`, `status`, `code`, `detail?`, `traceId`, `errors?: { path, message }[]`, `documentId?: UUID` exclusivo del rechazo confirmado de cuarentena al usuario autorizado |
| `src/common/errors.ts`  | `errorCodes`: objeto constante con los códigos de [Errores](#errores)                                                                                                                              |
| `src/system/health.ts`  | `healthSchema`: `{ status: 'ok' \| 'degraded', database: boolean, antivirus: boolean }`                                                                                                            |
| `test/common.test.ts`   | Rechaza `limit=201`, un importe numérico y un UUID mal formado                                                                                                                                     |

**Comprobación.** `pnpm --filter @repo/contracts build` genera declaraciones y JavaScript en `dist/`. `pnpm verify` ejecuta sus pruebas y compila las dos aplicaciones existentes.

## Fase 0.3. API

| Archivo en `apps/api`                                 | Qué hace                                                                                                                                                                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `package.json`                                        | `"type": "module"`. Scripts `build` (`nest build`), `dev`, `dev:worker`, `start`, `start:worker`, `check-types`, `lint` y `test`. En fases siguientes agrega `db:migrate` y `db:seed` (0.4), `check-deps` (0.5) y `cli` (1.1). |
| `tsconfig.json`                                       | `module` y `moduleResolution` `NodeNext`, `target` `ES2023`, `strict`, `noUncheckedIndexedAccess`, `experimentalDecorators`, `emitDecoratorMetadata`                                                                           |
| `nest-cli.json`                                       | `sourceRoot: "src"`, `deleteOutDir: true`                                                                                                                                                                                      |
| `eslint.config.js`                                    | Configuración base de `@repo/eslint-config`                                                                                                                                                                                    |
| `src/platform/config.ts`                              | Valida `process.env` con Zod al arrancar y sale con código 1 si falta algo. Es el único archivo que lee `process.env`                                                                                                          |
| `src/platform/files/clamav.ts`                        | `ping()` desde 0.3 para comprobar el antivirus. En 1.4 agrega `scan(stream)` y reutiliza la conexión y los límites de tiempo.                                                                                                  |
| `src/platform/db/database.ts`                         | Clase `Database`, descrita abajo                                                                                                                                                                                               |
| `src/platform/http/app-error.ts`                      | `class AppError extends Error { status, code, detail?, errors? }`                                                                                                                                                              |
| `src/platform/http/problem.filter.ts`                 | Convierte `AppError`, errores de Nest y errores de PostgreSQL en `problem+json`. Un error desconocido responde 500 `INTERNAL` sin detalle y se registra completo                                                               |
| `src/platform/http/zod.pipe.ts`                       | `new ZodPipe(schema)`. Si falla, 400 `VALIDATION` con la lista de campos                                                                                                                                                       |
| `src/platform/platform.module.ts`                     | Módulo global que ofrece lo anterior                                                                                                                                                                                           |
| `src/modules/audit-support/http/health.controller.ts` | `GET /v1/health`. 200 si responde la base; `degraded` si falla solo el antivirus; 503 si falla la base                                                                                                                         |
| `src/app.module.ts`, `src/worker.module.ts`           | Reúnen los módulos. El worker no incluye controladores                                                                                                                                                                         |
| `src/create-app.ts`                                   | Crea Nest con Fastify: cuerpo JSON de 1 MB, `genReqId` con UUID, `trustProxy` según configuración, cookies, multipart (1 archivo, 25 MB), filtro global y cierre ordenado                                                      |
| `src/main.ts`, `src/worker.ts`                        | Puntos de entrada. El worker usa `NestFactory.createApplicationContext`                                                                                                                                                        |
| `vitest.config.ts`                                    | Complemento `unplugin-swc` para los metadatos de decoradores; `hookTimeout` 60 s. La fase 0.4 agrega `globalSetup: 'test/setup/global.ts'`                                                                                     |
| `test/platform/{config,problem,zod-pipe}.test.ts`     | Sin base de datos: falta una variable y el arranque falla; cada SQLSTATE de la tabla siguiente da su código; un cuerpo inválido devuelve la lista de campos                                                                    |

`tsconfig.json` compila `src/**/*.ts` con `rootDir: "src"` y `outDir: "dist"`. `start` ejecuta `node dist/main.js` y `start:worker`, `node dist/worker.js`. `dev` ejecuta `nest start --watch --env-file .env.api`. `dev:worker` ejecuta `nest start --watch --path tsconfig.worker.json --entryFile worker --env-file .env.worker`. `tsconfig.worker.json` extiende el de la API y cambia `outDir` a `dist-worker/`, que se añade a `.gitignore` para evitar que ambos procesos escriban o borren la misma salida. `dev` y `dev:worker` son tareas persistentes de Turbo. Añadir `api#dev` con `with: ["api#dev:worker"]`, de modo que `pnpm dev` arranque ambos procesos. CI y producción inyectan el entorno directamente. `config.ts` valida por separado las variables de la API, el worker y las tareas de administración.

La ruta de salud usa `SELECT 1` con tiempo límite de dos segundos y `clamav.ping()` con el mismo límite. Con PostgreSQL disponible, devuelve `healthSchema` con 200, incluso si solo falla ClamAV. Con PostgreSQL no disponible devuelve 503 `DEPENDENCY_UNAVAILABLE` en `application/problem+json`. Antes de E1 es pública, y queda anotada como `@Public()` al activar la auditoría de rutas en E1.

**Traducción de errores de PostgreSQL**

| SQLSTATE                         | Respuesta                                                                               |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| `23505` único, `23P01` exclusión | 409 `CONFLICT`, salvo que el comando lo traduzca a un código propio                     |
| `23514` restricción              | 422 `RULE_VIOLATION` con el nombre de la restricción en el registro, no en la respuesta |
| `40001`, `40P01`                 | Repite la transacción hasta 2 veces, tras 50 y 200 ms. Después, 409 `CONCURRENT_UPDATE` |
| `42501` RLS                      | 404 `NOT_FOUND`                                                                         |
| Otro                             | 500 `INTERNAL`                                                                          |

**`Database`**

```text
type AccessMode = 'public' | 'auth' | 'tenant' | 'platform' | 'worker'
type DbContext  = { mode: AccessMode; orgId?: string; userId?: string }

run(ctx, work)                          abre transacción, fija contexto con set_config(..., true) y ejecuta work
tx()                                    transacción actual, guardada en AsyncLocalStorage; sin ella, lanza NO_TRANSACTION
withOrganization(orgId, reason, work)   modo 'tenant' con esa organización; al terminar restaura el contexto, también si falla
withMode(mode, reason, work)            igual, cambiando solo el modo
```

- `run` dentro de otro `run` lanza `NESTED_TRANSACTION`. Así nadie confirma a medias por accidente.
- Los dos `with…` usan un `savepoint`: si `work` falla, se deshace solo esa parte y el contexto vuelve.
- `reason` se toma de `src/platform/db/context-switches.ts`, un objeto constante con la lista de [arquitectura §3](01-arquitectura-y-convenciones.md#3-aislamiento-entre-organizaciones) más los motivos de E1: `login`, `registro`, `invitacion`, `recuperacion`, `revocar_sesiones`, `crear_organizacion`, `verificar_empresa`, `incidente_acceso_ajeno`, `aviso_interno` y `trabajo_programado`. Un motivo que no esté en la lista no compila.

**Comprobación.** Con los servicios de 0.1 levantados, `pnpm dev` arranca web, docs, API y worker. `GET /v1/health` devuelve 200 y las pruebas de configuración y validación pasan en `pnpm verify`.

## Fase 0.4. Migraciones y pruebas de aislamiento

| Archivo en `apps/api`               | Qué hace                                                                                                                                                                                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/0001_base.sql`          | Segundo bloque SQL de arquitectura §3                                                                                                                                                                                                                                       |
| `migrations/0002_identidad.sql`     | Los dos bloques SQL de [identidad](dominios/01-identidad.md#modelo-de-datos), en orden                                                                                                                                                                                      |
| `src/platform/db/migrate.ts`        | Conecta con `DATABASE_OWNER_URL`, toma `pg_advisory_lock`, crea `public.schema_migrations(name primary key, sha256, applied_at)`, aplica en orden cada archivo nuevo en su transacción y falla si cambió el hash de uno aplicado                                            |
| `seeds/*.csv`                       | Copias de los cuatro archivos de [`anexos/`](anexos)                                                                                                                                                                                                                        |
| `src/platform/db/seed.ts`           | Carga idempotente (`on conflict do update`) ejecutada como `agd_owner` con `set local role agd_app` y modo `platform`                                                                                                                                                       |
| `test/setup/global.ts`              | Si existe `TEST_ADMIN_URL`, usa la instancia desechable exclusiva del trabajo de CI. Si no, arranca `postgres:18` con Testcontainers. Ejecuta `01-roles.sql`, crea una plantilla con identificador de ejecución, migra y siembra.                                           |
| `test/setup/database.ts`            | `createTestDatabase()` clona la plantilla con un nombre único por archivo de prueba. Cierra las conexiones de la prueba y borra solo esa base en el cierre.                                                                                                                 |
| `test/platform/health.test.ts`      | `GET /v1/health` responde 200 con la base activa y 503 sin ella                                                                                                                                                                                                             |
| `test/platform/migrate.test.ts`     | Migrar dos veces no cambia nada; modificar un archivo aplicado falla                                                                                                                                                                                                        |
| `test/platform/rls.test.ts`         | Casos de la lista siguiente                                                                                                                                                                                                                                                 |
| `test/platform/tenant-http.test.ts` | Arranca el montaje de prueba con `createApp` y registra solo allí `GET /__test/recintos`. Envía 60 peticiones con `app.inject`, 30 por contexto, y comprueba las 60 respuestas. El contexto lo fija una guarda del montaje leyendo dos identidades sintéticas de la prueba. |

**Semilla:** organización `plataforma` (RIF `J-00000000-0`, estado `verificada`), 35 roles, 117 permisos con sus asignaciones, 29 conflictos de roles (ordenados por `uuid`, como exige la tabla), unidades `UND`, `PAL`, `CAJ`, `KG`, `TON` (1000 kg), `M3`, `DIA` y monedas `VES`, `USD` y `UM`. También crea el usuario `sistema`, bloqueado y con un hash de contraseña imposible. Los 144 tipos documentales se cargan desde la fase 1.1.

Casos de `rls.test.ts`:

1. 60 lecturas simultáneas de dos organizaciones sobre `core.recintos`: cada una recibe solo lo suyo.
2. Sin contexto, la consulta devuelve cero filas.
3. Insertar con `organization_id` ajeno falla.
4. Toda tabla de los 11 esquemas tiene `relrowsecurity` y `relforcerowsecurity`.
5. `agd_api` no puede ejecutar `set role agd_security`.
6. Si `withOrganization` falla, el contexto anterior se conserva.
7. Una persona no puede crearse una membresía en otra empresa ni mover la suya.
8. Una empresa no puede cambiar la contraseña ni el estado de sus miembros.

El verificador SQL de los diseños cubre comprobaciones relacionadas de aislamiento. Las 60 lecturas simultáneas de `core.recintos` en el pool de la API y la comprobación de restauración de contexto de `Database` se ejecutan en esta fase con `rls.test.ts`. `tenant-http.test.ts` aplica el mismo criterio desde HTTP. La ruta y las identidades del montaje no forman parte de la API de aplicación.

La prueba crea dos empresas con dos recintos distintos por empresa. El controlador del montaje llama a `Database.run` con el pool real de `agd_api` y consulta `core.recintos` bajo RLS. Cada una de las 60 respuestas debe traer exactamente el conjunto de dos identificadores de su empresa. El controlador de prueba aplica el mismo camino de consulta para ambos contextos.

Scripts del paquete desde 0.4. `db:migrate` ejecuta `pnpm run build && node --env-file-if-exists=../../.env dist/platform/db/migrate.js`. `db:seed` ejecuta lo mismo con `dist/platform/db/seed.js`. Ambos reciben `DATABASE_OWNER_URL` del archivo raíz en local y del entorno del trabajo en CI. La plantilla de Vitest y las bases que clona pertenecen a `agd_owner`.

**Comprobación.** `pnpm db:migrate`, `pnpm db:seed` y `pnpm verify` pasan dos veces con la misma base de desarrollo. Las pruebas siguen usando sus bases temporales independientes.

## Fase 0.5. Límites e integración continua

| Archivo                                 | Qué hace                                                                                                                                                                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/package.json`                 | Script `check-deps`: `depcruise src --config .dependency-cruiser.cjs`                                                                                                                                                                                                  |
| `apps/api/.dependency-cruiser.cjs`      | Reglas: un módulo solo importa `index.ts` de otro; una regla por nivel según la tabla de [módulos](01-arquitectura-y-convenciones.md#2-módulos-y-dependencias); `domain/` no importa `@nestjs/*`, `drizzle-orm` ni `pg`; `platform/` no importa `modules/`; sin ciclos |
| `apps/api/test/platform/limits.test.ts` | Ejecuta la herramienta sobre `test/fixtures/limits/`. Cada carpeta (`module-internal`, `wrong-level`, `domain-infra`, `platform-to-module`, `cycle`) prueba una regla distinta.                                                                                        |
| `.github/workflows/ci.yml`              | En cada `push` y `pull_request`: Node 24, pnpm 10.33.4, `pnpm install --frozen-lockfile`, servicios `postgres:18` con `TEST_ADMIN_URL` y `clamav/clamav:stable`, `pnpm verify`                                                                                         |

El repositorio todavía no tiene un remoto. Si no es GitHub, `ci.yml` se reemplaza por su equivalente con los mismos pasos.

**Comprobación.** `pnpm install --frozen-lockfile` y `pnpm verify` pasan localmente. Las pruebas de límites comprueban el rechazo de cada importación prohibida de las fixtures. El primer resultado remoto se registra después de conectar el repositorio.

## Fase 0.6. Conexión con la interfaz

| Archivo en `apps/web`                             | Cambio                                                                                                                                                                                                                        |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                                    | Agregar `@repo/contracts`, las dependencias de la tabla y el script `test:e2e`                                                                                                                                                |
| `next.config.ts`                                  | `rewrites`: `/v1/:path*` hacia `${API_URL}/v1/:path*`. En producción lo hace el proxy inverso                                                                                                                                 |
| `lib/api/client.ts`                               | `api(path, { method, body, schema, idempotencyKey, ifMatch })`: envía la cookie y `X-CSRF-Token`, valida la respuesta con Zod y lanza `ApiError` con el `problem+json`                                                        |
| `lib/api/query-client.ts`                         | Consultas: sin reintento en 4xx, hasta 2 en 5xx. Comandos: sin reintento. Desde E1, un 401 en una página privada lleva a `/conectarse?volver=…` con una ruta local validada. Login y rutas públicas muestran su propio error. |
| `components/providers.tsx`                        | Usar `query-client.ts`                                                                                                                                                                                                        |
| `components/system-status.tsx`                    | Consultar `/v1/health` con `healthSchema`                                                                                                                                                                                     |
| `app/api/status/`, `lib/schemas/system-status.ts` | Eliminar; los sustituye la API                                                                                                                                                                                                |
| `playwright.config.ts`                            | Ejecuta contra servicios exclusivos de prueba. Arranca API y web, espera el 200 de salud y prueba Chromium a 360 × 800 y 1280 × 800.                                                                                          |
| `e2e/health.spec.ts`                              | La portada muestra «Conectado» cuando la API responde                                                                                                                                                                         |

`turbo.json` recibe la tarea `test:e2e`, sin caché. `ci.yml` añade un trabajo que hace la instalación congelada e instala Chromium con `pnpm --filter web exec playwright install --with-deps chromium`. Genera el `.env` de Compose con credenciales de esa ejecución y usa `pnpm db:up` para inicializar la base `agd`, su propiedad y los roles mediante los scripts de 0.1. Luego ejecuta `pnpm db:migrate`, `pnpm db:seed` y `pnpm --filter web test:e2e`. Playwright pasa `API_URL` a Next y `DATABASE_URL` de esa ejecución al servidor de prueba, fija `baseURL` a la URL de Next y usa `reuseExistingServer: false` en CI. En local, la fase 0.6 se cierra con `pnpm verify` y `pnpm --filter web test:e2e`, tras arrancar, migrar y sembrar la base de pruebas.

El rewrite de Next solo se registra en desarrollo o para su servidor aislado de E2E. Toma `API_URL` del entorno del proceso, con `http://127.0.0.1:4000` de valor local. Producción enruta `/v1` desde el proxy inverso.

**Salida de E0:** los cuatro puntos de [etapas](03-etapas.md#e0-base-técnica).

---

# E1. Identidad, documentos y bitácora

## Contratos comunes de E1

### Contexto de la petición

`src/platform/http/request-context.ts` define lo que reciben todos los comandos como primer parámetro:

```text
Ctx = { userId, sessionId, orgId | null, recintoId | null, permissions: Set<string>,
        mfaVerifiedAt | null, accessMode, ip, traceId }
```

### Orden de los controles

Cada ruta pasa por estas guardas globales, en este orden. Una ruta sin decorador de acceso impide arrancar la API; lo comprueba `src/platform/http/route-audit.ts` al iniciar.

| Guarda          | Archivo en `src/platform/http/guards/` | Rechazo                                                                                                           |
| --------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Origen          | `origin.guard.ts`                      | Métodos distintos de GET y HEAD con `Origin` ausente o diferente de `WEB_ORIGIN`: 403 `BAD_ORIGIN`                |
| Sesión          | `session.guard.ts`                     | Sin sesión, vencida, revocada, usuario bloqueado o sin membresía activa en su organización: 401 `UNAUTHENTICATED` |
| CSRF            | `csrf.guard.ts`                        | Con sesión y método de escritura, `sha256(X-CSRF-Token)` distinto de `csrf_hash`: 403 `BAD_CSRF`                  |
| Cuenta completa | `session-ready.guard.ts`               | Contraseña temporal: 403 `PASSWORD_CHANGE_REQUIRED`. Rol con segundo factor sin verificar: 403 `MFA_REQUIRED`     |
| Permiso         | `permission.guard.ts`                  | 403 `FORBIDDEN`                                                                                                   |

Decoradores en `src/platform/http/access.ts`: `@AllowSuspended()`, `@Public()`, `@SessionOnly()`, `@PartialSession()` (omite «cuenta completa»), `@Requires('permiso')`, `@PlatformMode('permiso')` y `@RecentMfa()` (verificado hace menos de 15 minutos; si no, 403 `MFA_STALE`).

`@PlatformMode` exige que la organización activa sea de tipo `plataforma` y fija `accessMode: 'platform'` en `Ctx`. Las guardas y decoradores validan o preparan contexto. El ejecutor abre la única transacción del comando. Para consultas, el controlador usa `Database.run(ctx, work)` a través de su servicio. La transacción de lectura en modo `auth` de la guarda se cierra antes de invocar al controlador.

Para saber quién llama, la guarda de sesión lee `core.sessions`, `core.users` y `core.memberships` en modo `auth`, en una transacción propia, y calcula los permisos en cada petición. Por eso una revocación surte efecto en la siguiente. `last_seen_at` se actualiza como máximo una vez por minuto.

Las guardas se instalan en 1.2 con `access.ts`, `request-context.ts`, `route-audit.ts` y los archivos de la tabla. `platform/http/session-reader.ts` define el puerto y el token de inyección `SESSION_READER`. `IdentityModule` implementa y exporta ese puerto, y `app.module.ts` conecta las guardas con el proveedor. Así `platform/` no importa `modules/`. Las rutas públicas solo aplican la guarda de origen cuando el método escribe. Antes de E1, 0.4 usa el montaje de prueba descrito en su fase para verificar el flujo HTTP con contexto.

### Comprobar el lado

Ver un registro y tener el permiso no basta: la empresa activa debe ser la parte que corresponde ([regla](02-roles-y-permisos.md#cómo-se-decide-un-acceso)). `src/platform/http/acts-on.ts` exporta `assertActsOn(ctx, permission, row)`. Todo comando que cambia un registro existente la llama justo después de leerlo y bloquearlo:

| `acts_on` del permiso | Se admite si…                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `propia`              | `row.organization_id` es la empresa activa                                                       |
| `revision`            | Lo anterior, o hay una concesión vigente de tipo `revision`, de escritura, otorgada por la dueña |
| `plataforma`          | El modo de acceso es `platform`                                                                  |
| `participante`        | Siempre; RLS ya limitó qué registros se ven                                                      |

Si no se admite, responde 403 `NOT_RECORD_OWNER`. El valor se lee de `packages/contracts/src/identity/permissions.ts`, que se genera desde `seeds/permisos.csv`; una prueba compara ambos.

### Ejecutar un comando

`src/platform/command-runner.ts`:

```text
run(ctx, { action, entityType, entityId?, idempotencyKey?, requestHash? }, work) → resultado
```

1. Abre la transacción con el contexto.
2. Si hay clave de idempotencia, inserta en `ops.idempotency_keys` con `on conflict do nothing`. Si ya existía: mismo hash y con respuesta, la devuelve; mismo hash sin respuesta, 409 `IN_PROGRESS`; otro hash, 409 `IDEMPOTENCY_MISMATCH`.
3. Ejecuta `work`. Este puede llamar a `emit(evento)`, que inserta en `ops.outbox_events`.
4. Inserta la fila de bitácora con resultado `ok` y confirma.
5. Si `work` falla, deshace todo y escribe en otra transacción la fila con resultado `denegado` (4xx) o `error` (5xx).

**Rechazo confirmado.** Algunos rechazos deben dejar rastro de negocio: una salida que pasa a `bloqueada`, un archivo que queda en `cuarentena`. Para ellos, `work` devuelve `committedRejection(status, code, detail)` en lugar de lanzar un error. El ejecutor confirma los cambios, escribe la bitácora con resultado `denegado` y responde con ese código. Con clave de idempotencia, guarda esa respuesta.

`changes` guarda solo los campos modificados. `src/platform/audit/redact.ts` elimina siempre `password`, `token`, `code`, `secret` y sus variantes.

### Concurrencia

Los `PATCH` y las decisiones de negocio sobre un registro revisable reciben `If-Match: "<row_version>"`. Detalles y mutaciones exitosas de esos registros devuelven `ETag` con la versión, y los elementos de listas devuelven `rowVersion`. Sin la cabecera, 428 `IF_MATCH_REQUIRED`. El `update` filtra por la clave primaria y `row_version`, suma 1 y fija `updated_at`. Si no cambia filas pero el registro es visible, 409 `STALE_VERSION`. Si no es visible, 404.

En E1 se aplica a `PATCH` de empresa, recinto, tipo documental e incidente y a las subrutas `submit`, `review`, `revoke`, `suspend`, `reactivate` y `approve` cuando el recurso es empresa, habilitación, membresía, concesión, versión documental o tasa. Las acciones de cuenta, sesión, canje de invitaciones o recuperación, avisos y reintentos de TI usan bloqueo, transición de estado o actualización condicional propia. La revisión que cambia empresa y evidencia versiona ambas filas y exige la versión de empresa en la cabecera y la versión de la evidencia revisada en el cuerpo.

### Errores

| Código                     | HTTP | Código                   | HTTP |
| -------------------------- | ---: | ------------------------ | ---: |
| `VALIDATION`               |  400 | `STALE_VERSION`          |  409 |
| `UNAUTHENTICATED`          |  401 | `IDEMPOTENCY_MISMATCH`   |  409 |
| `INVALID_CREDENTIALS`      |  401 | `IN_PROGRESS`            |  409 |
| `BAD_ORIGIN`               |  403 | `INVALID_STATE`          |  409 |
| `BAD_CSRF`                 |  403 | `RULE_VIOLATION`         |  422 |
| `FORBIDDEN`                |  403 | `SAME_PERSON`            |  422 |
| `MFA_REQUIRED`             |  403 | `ROLE_CONFLICT`          |  422 |
| `MFA_STALE`                |  403 | `ROLE_NOT_ALLOWED`       |  422 |
| `PASSWORD_CHANGE_REQUIRED` |  403 | `LAST_ADMIN`             |  422 |
| `NOT_FOUND`                |  404 | `INVALID_CODE`           |  422 |
| `CONFLICT`                 |  409 | `WEAK_PASSWORD`          |  422 |
| `CONCURRENT_UPDATE`        |  409 | `RIF_REQUIRED`           |  422 |
| `FILE_TOO_LARGE`           |  413 | `VALIDITY_REQUIRED`      |  422 |
| `UNSUPPORTED_FILE`         |  422 | `FILE_INFECTED`          |  422 |
| `IF_MATCH_REQUIRED`        |  428 | `INTEGRITY_FAILED`       |  500 |
| `TOO_MANY_ATTEMPTS`        |  429 | `ANTIVIRUS_UNAVAILABLE`  |  503 |
| `NOT_RECORD_OWNER`         |  403 | `ORGANIZATION_SUSPENDED` |  403 |
| `DEPENDENCY_UNAVAILABLE`   |  503 | `INTERNAL`               |  500 |

### Contratos HTTP y eventos por fase

Cada ruta enumera método, path, modo, permiso, esquema de parámetros, query y cuerpo, esquema por respuesta y códigos de error. Los contratos de cuenta viven en `packages/contracts/src/identity/auth.ts`, los de 1.3 en `identity/{organizations,members,recintos,catalogs}.ts`, los de 1.4 en `documents/{documents,document-versions,document-types}.ts`, y los de 1.5 en `identity/{grants,recovery}.ts` y `ops/{audit,notifications,incidents,jobs}.ts`. Los esquemas excluyen tokens de sesión, hashes, rutas de almacenamiento y campos internos. Los códigos de alta y canje que se muestran una sola vez tienen una respuesta propia.

Los listados usan `pageOf` y cursor opaco. Para recursos con fecha de creación ordenan por `(createdAt DESC, id DESC)`. Los catálogos sin fecha ordenan por su clave primaria. Para bitácora se usa `(occurredAt DESC, id DESC)` y para sellos `seq DESC`. Los detalles versionados incluyen `rowVersion`; 204 no lleva cuerpo. Las descargas se declaran como binario, y los errores como `problemSchema`.

En `packages/contracts/src/events/` se publica el esquema Zod de cada evento emitido en la fase. Incluye versión `1`, los campos comunes de arquitectura y solo las referencias necesarias. `identity.cross_access.detected` lleva `sessionId`, `entityType` y `entityId` para el consumidor de incidentes. Los eventos de empresa contienen `organizationId` y, cuando hay revisión del RIF, `rifVersionId`. Los de evidencia contienen `documentId` y `documentVersionId`, además del nuevo estado o la fecha de expiración si aplica. Cada productor y consumidor declara la versión aceptada.

Antes de implementar un grupo de rutas de E1 se completa la tabla de schemas que le corresponde con campos requeridos, nulabilidad y status. La misma metadata alimenta la salida OpenAPI de `apps/api/src/platform/http/openapi.ts` mediante los JSON Schema de Zod. Una comprobación por fase compara el inventario de la documentación abierta de API con las rutas habilitadas. Esta es una tarea de contrato explícita de cada grupo, incluida la primera ruta pública de salud en 0.3.

## Fase 1.1. Bitácora, eventos y semilla

| Archivo en `apps/api`                                        | Qué hace                                                                                                                                                      |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/0003_documentos_operacion.sql`                   | Los dos bloques SQL de [documentos y operación](dominios/02-documentos-auditoria-operacion.md#modelo-de-datos)                                                |
| `src/platform/audit/{audit-writer,redact}.ts`                | Inserta en la bitácora; oculta campos sensibles                                                                                                               |
| `src/platform/events/{outbox,dispatcher,registry}.ts`        | `emit`, entrega y registro de consumidores                                                                                                                    |
| `src/platform/jobs/{scheduler,runner}.ts`                    | Trabajos programados                                                                                                                                          |
| `src/platform/{command-runner,crypto}.ts`                    | Lo descrito arriba. `crypto`: `randomToken()` (32 bytes, base64url), `sha256`, `encrypt`/`decrypt` con AES-256-GCM en formato `iv(12) + etiqueta(16) + datos` |
| `src/platform/db/tables/*.ts`                                | Tablas Drizzle de `core`, `docs` y `ops`, un archivo por esquema                                                                                              |
| `src/platform/db/seed.ts`                                    | Agrega los tipos documentales, que dependen de la migración 0003                                                                                              |
| `src/cli.ts`                                                 | `create-platform-admin --login <x> --name <y>`: crea el usuario con contraseña temporal aleatoria, que muestra una vez, y el rol `superadmin`                 |
| `test/platform/{command-runner,outbox,schema-drift}.test.ts` | Casos de la lista siguiente                                                                                                                                   |

**Entrega de eventos.** Cada segundo, el worker toma hasta 50 filas vencidas con `for update skip locked`, en modo `worker`. Para cada consumidor abre una transacción aparte: inserta en `ops.inbox_events` y, si la fila ya existía, no hace nada; si no, ejecuta el consumidor con `withOrganization`. Los reintentos siguen [arquitectura §6](01-arquitectura-y-convenciones.md#6-eventos-internos). Una fila queda `entregado` cuando terminan todos sus consumidores. Se entrega solo si no hay otra anterior `pendiente` o `fallido` con el mismo `aggregate_id`: un fallo detiene ese registro hasta que `/app/ti` lo reintente, y no afecta a los demás.

**Trabajos programados.** Cada minuto, el planificador inserta las filas que tocan en `ops.internal_jobs` con `unique_key = '<tipo>:<hora prevista UTC>'`. Dos workers no duplican un trabajo. `locked_until` es de 5 minutos; un trabajo vencido vuelve a la cola hasta 5 veces.

| Trabajo                | Horario (Caracas) | Efecto                                                                                        |
| ---------------------- | ----------------- | --------------------------------------------------------------------------------------------- |
| `ops.seal-audit`       | Cada 15 min       | `select ops.seal_audit()`                                                                     |
| `ops.verify-audit`     | 02:00             | Si `ops.broken_audit_seals()` devuelve filas, abre un incidente `datos` crítico en plataforma |
| `docs.expire-versions` | 00:10             | Fase 1.5                                                                                      |
| `identity.cleanup`     | 03:00             | Borra sesiones e intentos de más de 30 días; vence solicitudes de recuperación                |

Casos de prueba:

1. Un comando que falla no deja datos ni eventos, pero sí bitácora.
2. Dos peticiones simultáneas con la misma clave ejecutan una vez.
3. Reentregar un evento no repite su efecto.
4. Con dos eventos del mismo registro, el segundo espera al primero, también si este falla.
5. Las columnas de las tablas Drizzle coinciden con `information_schema`.
6. Sembrar dos veces deja las mismas filas, también con los tipos documentales.
7. `audit-seals.test.ts` crea y sella un tramo en una base aislada. Una alteración controlada de una fila del tramo se detecta al verificar los sellos.

**Comprobación.** `pnpm verify` pasa con la tercera migración y un consumidor de prueba. El administrador inicial de plataforma se crea mediante el CLI en una base sintética y recibe solo la contraseña temporal de esa ejecución.

## Fase 1.2. Cuentas y sesiones

Archivos en `apps/api/src/modules/identity/`:

```text
index.ts                       IdentityApi: lo que usan otros módulos
identity.module.ts
http/auth.controller.ts        rutas de esta fase
application/{register,login,verify-mfa,setup-mfa,logout,switch-context,get-me,change-password,list-sessions}.ts
domain/{password-policy,login-policy,effective-permissions,session-policy}.ts
infrastructure/{user,session,mfa,login-attempt}.repository.ts
```

Además: `packages/contracts/src/identity/{auth,permissions}.ts`, `apps/api/assets/common-passwords.txt` y `apps/api/test/identity/{auth,session,mfa}.test.ts`. Los archivos de `domain/` tienen su prueba al lado, con sufijo `.test.ts`.

| Ruta                            | Acceso         | Petición                                           | Respuesta                                                                           |
| ------------------------------- | -------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `POST /v1/auth/register`        | Público        | `login`, `fullName`, `password`, `invitationCode?` | 202 `{ status: 'recibido' }`, siempre igual                                         |
| `POST /v1/auth/login`           | Público        | `login`, `password`                                | 200 `{ next: 'app' \| 'mfa_verify' \| 'mfa_setup' \| 'change_password' }` y cookies |
| `POST /v1/auth/mfa/setup`       | Sesión parcial | `password`                                         | 200 `{ otpauthUri, secret }`                                                        |
| `POST /v1/auth/mfa/confirm`     | Sesión parcial | `code`                                             | 200 `{ recoveryCodes: string[10] }`, visibles una vez                               |
| `POST /v1/auth/mfa/verify`      | Sesión parcial | `code` o `recoveryCode`                            | 204                                                                                 |
| `POST /v1/auth/password`        | Sesión parcial | `currentPassword`, `newPassword`                   | 204; revoca las demás sesiones                                                      |
| `POST /v1/auth/context`         | Sesión parcial | `organizationId`, `recintoId?`                     | 200 igual que `me`; renueva el token CSRF                                           |
| `GET /v1/auth/me`               | Sesión parcial | —                                                  | `user`, `active`, `memberships[]`, `permissions[]`, `homePath`, `next`              |
| `GET /v1/auth/sessions`         | Sesión         | —                                                  | Lista propia: `id`, `createdAt`, `lastSeenAt`, `ip`, `userAgent`, `current`         |
| `DELETE /v1/auth/sessions/{id}` | Sesión         | —                                                  | 204                                                                                 |
| `POST /v1/auth/logout`          | Sesión parcial | —                                                  | 204; borra cookies                                                                  |

**Reglas exactas**

- **Usuario:** 3 a 60 caracteres, `^[a-z0-9._-]+$`, en minúsculas.
- **Contraseña:** normalizada con NFKC, de 12 a 128 caracteres, sin contener el usuario y fuera de la lista común. La lista es `xato-net-10-million-passwords-100000.txt` de SecLists (licencia MIT, commit `c205c36a`), filtrada a 12 caracteres o más: 488 entradas.
- **Registro:** sin invitación, el usuario queda `pendiente` y lo activa plataforma. Con código válido queda `activo`, con su membresía. Si el usuario existe, responde 202 igual y no cambia nada. Un código inválido responde 422 `INVALID_CODE`, porque no revela cuentas.
- **Inicio de sesión:** cuenta fallos de los últimos 15 minutos. Límite: 5 por usuario e IP, 20 por usuario y 50 por IP. Al superarlo, 429 sin comprobar la contraseña. Si el usuario no existe, verifica contra un hash fijo para que tarde lo mismo. Un usuario pendiente o bloqueado recibe `INVALID_CREDENTIALS`.
- **Cookies:** `agd_session` (`HttpOnly`) y `agd_csrf` (legible por la interfaz), ambas `SameSite=Lax`, `Path=/` y `Secure` según configuración. En la base se guarda solo el SHA-256.
- **Vigencia:** 30 minutos desde `last_seen_at` y 12 horas desde la creación. Al verificar el segundo factor se cambia el token de sesión.
- **Siguiente paso:** en login y `me` se evalúan, en este orden, contraseña temporal, inscripción de segundo factor obligatorio sin factor confirmado, segundo factor obligatorio sin verificar para la sesión y entrada a la aplicación. Cambiar una contraseña temporal valida el siguiente paso y conserva el estado del segundo factor.
- **Segundo factor:** TOTP SHA-1, 6 dígitos, 30 segundos, ventana de ±1. Se rechaza un paso menor o igual a `last_used_step`. Emisor: `AGD`. Cinco fallos en 15 minutos revocan la sesión.
- **Estado de segundo factor:** la configuración crea o reemplaza el único factor pendiente de la cuenta. La confirmación bloquea el pendiente, valida el código y marca `confirmed_at` en esa transacción. Un factor confirmado se conserva hasta que se complete una recuperación autorizada. La verificación y el canje de respaldo bloquean la sesión y el registro que consumen. El contador y el inicio de ventana quedan en la sesión. Una verificación válida reinicia el contador, y el quinto fallo en una ventana de 15 minutos revoca esa sesión.
- **Códigos de respaldo:** 10, formato `XXXXX-XXXXX` en base32 sin `I`, `L`, `O` ni `U`. Cada uno sirve una vez.
- **Organización inicial:** la última usada; si no hay, la primera membresía activa; si no hay ninguna, `null`.

**Pruebas obligatorias:** credenciales erróneas y usuario inexistente dan la misma respuesta; el sexto intento correcto se rechaza; un código TOTP no sirve dos veces; sesión vencida por inactividad y por duración; CSRF ausente; `Origin` ajeno; un rol crítico sin segundo factor no accede a ninguna ruta `@Requires`; cambiar de contexto invalida el token CSRF anterior.

**Comprobación.** `pnpm verify` incluye las pruebas de sesión, cambio de contraseña temporal, configuración y consumo único de segundo factor y respaldo.

## Fase 1.3. Organizaciones, personal y recintos

Archivos nuevos en `identity/`: `http/{organizations,members,recintos,catalogs}.controller.ts`; `application/` con un archivo por comando de la tabla; `domain/{organization-status,role-assignment}.ts`; `infrastructure/{organization,membership,invitation,recinto,catalog}.repository.ts`. Contratos en `packages/contracts/src/identity/{organizations,members,recintos,catalogs}.ts`. Pruebas en `test/identity/{organizations,members,recintos}.test.ts`.

| Ruta                                                           | Acceso                                           | Reglas                                                                                                                                                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/organizations`                                       | Solo sesión                                      | `legalName`, `tradeName`, `taxId`, `kind` (no `plataforma`). Crea en `borrador`, agrega al creador como `org_admin` y cambia su contexto. RIF repetido: 409                                                 |
| `GET`, `PATCH /v1/organizations/current`                       | Solo sesión; `identity.org.manage`               | Con la empresa verificada, cambiar RIF o razón social la devuelve a `borrador`                                                                                                                              |
| `GET /v1/organizations/current/members`                        | `identity.member.read`                           | Miembros, rol, recinto, estado y si tienen segundo factor                                                                                                                                                   |
| `GET /v1/roles`                                                | `identity.member.read`                           | Solo roles compatibles con el tipo de la empresa activa                                                                                                                                                     |
| `POST /v1/organizations/current/invitations`                   | `identity.member.manage`                         | `login`, `roleCode`, `recintoId?`, `membershipValidUntil?` (para personal externo). Devuelve el código una vez; vence en 72 h. Un rol de alcance `recinto` exige `recintoId`; si no, 422 `ROLE_NOT_ALLOWED` |
| `GET`, `DELETE …/invitations[/{id}]`                           | `identity.member.manage`                         | Lista pendientes; revoca                                                                                                                                                                                    |
| `POST /v1/invitations/accept`                                  | Solo sesión                                      | `code`. Para un usuario que ya existe. El código debe ser de su `login`                                                                                                                                     |
| `POST /v1/memberships/{id}/revoke`                             | `identity.member.manage`                         | `reason` obligatorio. 422 `LAST_ADMIN`. Revoca las sesiones de esa persona cuya organización activa sea esta                                                                                                |
| `GET`, `POST`, `PATCH /v1/recintos[/{id}]`                     | Solo sesión para leer; `identity.recinto.manage` | `code`, `name`, `address`, `kind`. No se borra: `active = false`                                                                                                                                            |
| `GET /v1/catalogs/{uom\|currencies\|holidays\|exchange-rates}` | Solo sesión                                      | Solo lectura                                                                                                                                                                                                |
| `POST /v1/catalogs/exchange-rates`                             | `@PlatformMode('identity.catalog.manage')`       | `fromCurrency`, `toCurrency`, `rate` decimal como texto, `validOn`, `source`, `documentId?`. Pendiente hasta `POST /v1/catalogs/exchange-rates/{id}/approve` por otra persona.                              |
| `GET /v1/platform/users?status=pendiente`                      | `@PlatformMode('identity.org.verify')`           | Usuarios por activar                                                                                                                                                                                        |
| `POST /v1/platform/users/{id}/{activate\|block}`               | `@PlatformMode('identity.org.verify')`           | Motivo al bloquear; revoca todas sus sesiones                                                                                                                                                               |

- **Conflicto de roles:** se comprueba al crear la invitación y al aceptarla, contra los roles activos de esa persona en esa empresa.
- **`LAST_ADMIN`:** la comprobación bloquea las membresías `org_admin` de la empresa con `for update`, ordenadas por `id`.
- **Interfaz para otros módulos** (`identity/index.ts`): `getOrganization`, `submitOrganization`, `reviewOrganization`, `createGrant`, `revokeGrantsBySource`, `listMembersWithPermission`, `setAuthorizationReview` y `nextCode`. Todas exigen una transacción abierta.
- **`nextCode(kind)`:** `insert … on conflict do update set last_value = last_value + 1 returning`. Formato `KIND-AAAA-NNNNNN`, con el año de Caracas.

**Comprobación.** `pnpm verify` comprueba que dos revocaciones simultáneas no dejan a la empresa sin administrador, que una invitación vencida, usada o ajena se rechaza y que tras revocar la siguiente petición de esa sesión responde 401. Para el alcance de rutas, aplicar la matriz de [aceptación](#fase-17-aceptación-de-e1).

## Fase 1.4. Archivos y documentos

Archivos: `src/platform/files/{file-store,signature,clamav}.ts`; módulo `documents/` con `http/{documents,document-versions,document-types}.controller.ts`, un archivo por comando en `application/`, `domain/{version-status,document-rules}.ts` e `infrastructure/document.repository.ts`. Contratos en `packages/contracts/src/documents/*.ts`. Pruebas en `test/documents/{upload,review,access}.test.ts`, con archivos en `test/fixtures/files/`.

| Ruta                                     | Acceso                              | Reglas                                                                                               |
| ---------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `POST /v1/documents`                     | `docs.document.create`              | `multipart`: primero la parte `metadata` (JSON), después `file`. Idempotente                         |
| `POST /v1/documents/{id}/versions`       | `docs.document.create`              | Igual. 409 `INVALID_STATE` si hay una versión en revisión                                            |
| `GET /v1/documents`                      | `docs.document.read`                | Filtros: texto en título y número, tipo, estado, vencimiento, entidad vinculada                      |
| `GET /v1/documents/{id}`                 | `docs.document.read`                | Documento, versiones, revisiones y vínculos                                                          |
| `POST /v1/documents/{id}/links`          | `docs.document.create`              | `entityType`, `entityId`, `purpose`. En E1, `entityType` admite `organization` y `org_authorization` |
| `GET /v1/document-versions/{id}/content` | `docs.document.read`                | `Content-Disposition: attachment`, `nosniff` y CSP `sandbox`. Con `?inline=1`, solo PDF e imágenes   |
| `POST /v1/document-versions/{id}/review` | `docs.evidence.review`              | `result`: `aprobado` u `observado`; motivo si observa. 422 `SAME_PERSON`                             |
| `POST /v1/document-versions/{id}/revoke` | `docs.evidence.review`              | Motivo. Emite `docs.evidence.revoked`                                                                |
| `GET /v1/document-types`                 | Solo sesión                         | Filtro por motor                                                                                     |
| `PATCH /v1/document-types/{code}`        | `@PlatformMode('docs.type.manage')` | Sensibilidad, vigencia y emisor obligatorios                                                         |

`metadata`: `typeCode`, `title`, `issuerName?`, `externalNumber?`, `issuedOn?`, `validFrom?`, `validUntil?`, `fields` (objeto) y `link?`.

**Estados en la carga.** Se valida primero `metadata`, incluyendo vigencia y emisor según el tipo. Si falta un dato obligatorio, la carga se rechaza antes de persistirla. El archivo se recibe en temporal, se identifica por contenido y se examina. Se persiste en `cuarentena` solo si el antivirus no está disponible tras validar los restantes requisitos. La versión se guarda con este resultado:

| Resultado                                 | Estado guardado                              | Respuesta                                       |
| ----------------------------------------- | -------------------------------------------- | ----------------------------------------------- |
| Controles correctos y metadatos completos | `en_revision`                                | 201                                             |
| Faltan vigencia o emisor exigidos         | Ninguno. Se limpia el temporal si ya existía | 422 `VALIDITY_REQUIRED`                         |
| Tipo no admitido                          | Ninguno                                      | 422 `UNSUPPORTED_FILE`                          |
| Virus                                     | Ninguno; bitácora e incidente `seguridad`    | 422 `FILE_INFECTED`                             |
| ClamAV no responde en 8 s                 | `cuarentena`, archivo en `cuarentena/`       | 503 `ANTIVIRUS_UNAVAILABLE` con el `documentId` |

El trabajo `docs.rescan-quarantine`, cada 5 minutos, vuelve a validar los metadatos registrados, comprueba la integridad del archivo y repite el examen. Pasa a `en_revision` si todos los controles se cumplen, `rechazado` ante un resultado terminal inválido o conserva `cuarentena` si el escáner sigue sin responder. Este trabajo se suma a la tabla de la fase 1.1.

**Archivo duplicado.** Si el SHA-256 ya existe en la empresa, la respuesta incluye `duplicateOf: documentId`. No impide la carga.

**Aprobar una versión** la convierte en `current_version_id`. La anterior conserva su estado.

El archivo se recibe, se comprueba y se examina **antes** de abrir la transacción, para no retener una conexión. Se escribe primero como temporal en el volumen de destino y se mueve a una ruta opaca e inmutable en ese mismo volumen antes del commit de la fila. Solo se puede descargar una versión persistida y habilitada. Ante un rollback confirmado, se limpia el archivo recién promovido. Si el cliente pierde la conexión sin saber si se confirmó, la limpieza comprueba primero si existe la referencia. Un trabajo diario retira temporales y archivos huérfanos de más de 24 horas, después de confirmar que no tienen referencia. Si una versión persistida pierde su archivo o falla el hash, se bloquea la descarga y se registra un incidente. Las pruebas cortan el flujo antes y después de promover el archivo.

Las dos cargas exigen `Idempotency-Key`. La huella incluye acción y recurso, el JSON validado y serializado de forma estable y el SHA-256 del archivo. Se elimina la entrada expirada para esa clave bajo aislamiento de la organización y se aplica la retención de siete días al nuevo resultado. Un reintento válido devuelve el estado y cuerpo previos, incluido el 503 confirmado de cuarentena. Solo el intento que crea la versión promueve su archivo. Los demás limpian su temporal.

**Protocolo con ClamAV:** orden `zINSTREAM\0`, bloques de 64 KB con su longitud en 4 bytes y bloque final de longitud cero. La respuesta `stream: OK` es limpia; `FOUND` es infectada; cualquier otra cuenta como fallo.

**Pruebas obligatorias:** ejecutable renombrado como PDF; archivo de 25 MB + 1 byte; cadena de prueba EICAR; antivirus apagado; archivo alterado en disco (500 `INTEGRITY_FAILED` e incidente); autor que intenta aprobar; descarga desde otra empresa (404); descarga con concesión vigente y vencida; una concesión otorgada por quien no es la dueña no abre el documento; la contraparte de un documento lo lee, pero recibe 403 `NOT_RECORD_OWNER` al revisarlo.

**Comprobación.** `pnpm verify` incluye las pruebas de carga, interrupción, reintento, examen posterior y descarga autorizada.

## Fase 1.5. Verificación de empresas, concesiones y recuperación

| Archivo                                                                                                                   | Contenido                                  |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `modules/documents/http/organization-review.controller.ts`                                                                | Enviar y revisar empresas y habilitaciones |
| `modules/documents/application/{submit,review}-organization.ts`, `{create,review}-authorization.ts`, `expire-versions.ts` | Un comando por archivo                     |
| `modules/identity/http/{grants,recovery}.controller.ts` y `application/` correspondiente                                  | Concesiones y recuperación                 |
| `modules/audit-support/consumers/{notify,cross-access}.ts`                                                                | Avisos y detección de accesos ajenos       |
| `modules/audit-support/http/{audit,notifications,incidents,jobs}.controller.ts`                                           | Rutas de operación                         |
| `test/flows/{verify-organization,grants,recovery,cross-access,expiry}.test.ts`                                            | Pruebas                                    |

| Ruta                                                                                                   | Acceso                                                        | Reglas                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/organizations/current/submit`                                                                | `identity.org.manage`                                         | `rifVersionId`, desde `borrador` u `observada`. También desde `en_revision` si venció la concesión. Fija esa versión en revisión, vinculada a la empresa con propósito `rif`, y concede revisión de escritura por 30 días a plataforma. Si la evidencia no cumple, 422 `RIF_REQUIRED`. |
| `GET /v1/platform/organizations?status=`                                                               | `@PlatformMode('identity.org.verify')`                        | Cola de revisión                                                                                                                                                                                                                                                                       |
| `POST /v1/platform/organizations/{id}/review`                                                          | `@PlatformMode('identity.org.verify')`                        | `result` (`verificada` u `observada`), `rifVersionId`, `evidenceRowVersion`, `reason` obligatorio si observa. Revisor distinto de quien envió y de quien cargó la evidencia. Concesión vigente y revisión de la versión fijada al enviar.                                              |
| `POST /v1/platform/organizations/{id}/suspend`                                                         | `@PlatformMode('identity.org.verify')`                        | Motivo. Con la empresa suspendida, los comandos responden 403 `ORGANIZATION_SUSPENDED`, salvo las rutas marcadas `@AllowSuspended()`. En E1 son las de sesión y cuenta, avisos e incidentes; cada etapa marca las suyas según [identidad](dominios/01-identidad.md#estados)            |
| `POST /v1/platform/organizations/{id}/reactivate`                                                      | `@PlatformMode('identity.org.verify')`                        | Motivo. Vuelve a `verificada`                                                                                                                                                                                                                                                          |
| `GET`, `POST /v1/org-authorizations`                                                                   | Solo sesión; `identity.recinto.manage`                        | Recinto, clase, número, emisor, vigencia y documento. Al crearla concede revisión a plataforma                                                                                                                                                                                         |
| `POST /v1/platform/org-authorizations/{id}/review`                                                     | `@PlatformMode('identity.authorization.review')`              | `vigente` o `revocada`                                                                                                                                                                                                                                                                 |
| `GET`, `POST /v1/access-grants`                                                                        | `identity.grant.manage`                                       | En E1, `resourceType` solo admite `document`. El documento debe ser de la empresa activa; si no, 404. `soporte`: solo lectura y 30 días como máximo. Otros: 365 días                                                                                                                   |
| `POST /v1/access-grants/{id}/revoke`                                                                   | `identity.grant.manage`                                       | Inmediata                                                                                                                                                                                                                                                                              |
| `POST /v1/auth/recovery-requests`                                                                      | Público                                                       | `login`, `reason`. 202 siempre. Máximo 3 por IP y hora                                                                                                                                                                                                                                 |
| `GET /v1/platform/recovery-requests`                                                                   | `@PlatformMode('identity.recovery.approve')`                  | Pendientes                                                                                                                                                                                                                                                                             |
| `POST /v1/platform/recovery-requests/{id}/approve` o `POST /v1/platform/recovery-requests/{id}/reject` | `@PlatformMode('identity.recovery.approve')` y `@RecentMfa()` | Aprobar devuelve un código de un solo uso, válido 30 minutos, y guarda la decisión `resetMfa`. Rechazar exige motivo.                                                                                                                                                                  |
| `POST /v1/auth/recovery/complete`                                                                      | Público                                                       | `login`, `code`, `newPassword`. Consume el código, cambia contraseña y revoca todas las sesiones en una transacción. Si la solicitud aprobada exige `resetMfa`, retira el factor y sus códigos de respaldo en ese mismo canje.                                                         |
| `GET /v1/audit-events`                                                                                 | `ops.audit.read`                                              | Filtros por entidad, persona, acción y fechas. `?format=csv` exporta hasta 10.000 filas                                                                                                                                                                                                |
| `GET /v1/notifications`, `POST …/{id}/read`                                                            | Solo sesión                                                   | Propias                                                                                                                                                                                                                                                                                |
| `GET`, `POST /v1/incidents`                                                                            | `ops.incident.create`                                         | Crear y listar los de la empresa                                                                                                                                                                                                                                                       |
| `PATCH /v1/incidents/{id}`                                                                             | `ops.incident.manage`                                         | Cerrar exige `correctiveAction`                                                                                                                                                                                                                                                        |
| `GET /v1/platform/events?status=fallido`, `POST /v1/platform/events/{id}/retry`                        | `@PlatformMode('ops.job.manage')`                             | Listar fallidos y reintentar. Mismo contrato para `GET /v1/platform/jobs` y `POST /v1/platform/jobs/{id}/retry`.                                                                                                                                                                       |

**Revisión de RIF y habilitaciones.** La recepción del envío bloquea la empresa, su evidencia y cualquier concesión previa, comprueba que la versión pertenece al documento vinculado y fija `submitted_rif_version_id`. Si se reenvía por caducidad, revoca la concesión anterior y genera una nueva en la misma transacción. El revisor bloquea y verifica de nuevo empresa, versión y concesión. La decisión sobre la versión, el cambio de estado y la revocación de la concesión se confirman juntos. Cada solicitud de habilitación registra una versión de evidencia, concede acceso temporal a su documento y cierra la concesión al decidir.

La renovación crea una solicitud con `replacesId`, una versión de respaldo nueva y una fecha de inicio posterior al vencimiento anterior. El recinto y la clase se conservan. La base permite un reemplazo activo por habilitación y preserva la solicitud vencida con su evidencia. Si caduca el acceso temporal durante una revisión pendiente, `POST /v1/org-authorizations/{id}/submit` con `If-Match` renueva la concesión sobre la misma versión.

`GET /v1/platform/audit-seals` requiere modo plataforma y `ops.audit.read`. Devuelve los tramos por secuencia descendente. El resultado por tramo se calcula con la verificación de la bitácora al consultar. En la fase 1.5 se comprueban el reenvío de RIF tras caducidad de la concesión, una revisión con versión antigua y el canje concurrente de un código de recuperación. `pnpm verify` debe incluir esos casos.

**Acceso ajeno (CU-091).** `src/platform/http/not-found.ts` aplica la detección después de una búsqueda autorizada sin resultado. Usa un mapa propio de clases empresariales: `recinto` → `core.recintos`, `org_authorization` → `core.org_authorizations`, `document` → `docs.documents`, `document_version` → `docs.document_versions` e `incident` → `ops.incident_reports`. Fuera de esas clases aplica el rechazo normal de la ruta. Si se confirma un registro de otra empresa, registra `acceso_ajeno` en la bitácora de la organización afectada y encola `identity.cross_access.detected`. Al usuario siempre le devuelve el mismo 404.

El consumidor agrega los eventos internos por sesión en una ventana de 10 minutos con el modo `worker`. Consulta los eventos de detección, sin acceder a la bitácora de otras organizaciones. Al alcanzar tres, registra un incidente `seguridad` de severidad `alta` en plataforma con clave única `acceso-ajeno:<sessionId>`. Las notificaciones a otras personas se escriben en modo `worker`, para destinatarios resueltos por `IdentityApi`, dentro de la transacción del consumidor.

**Vencimientos.** `docs.expire-versions` recorre las empresas con `withOrganization`. Pasa a `vencido` las versiones aprobadas con `valid_until` anterior a hoy y emite `docs.evidence.expired`. Avisa a 30, 15, 7 y 1 día, con `dedupe_key = 'vence:<versión>:<días>'`. También vence las habilitaciones.

**Avisos en E1**

| Hecho                                     | A quién                                                        |
| ----------------------------------------- | -------------------------------------------------------------- |
| Empresa enviada, recuperación pedida      | Personal de plataforma con el permiso de revisión              |
| Empresa verificada u observada            | Miembros con `identity.org.manage`                             |
| Documento observado, vencido o por vencer | Quien lo cargó y miembros con `docs.evidence.review`           |
| Incidente crítico                         | Miembros con `ops.incident.manage` de la empresa del incidente |

## Fase 1.6. Interfaz

Se agregan a `packages/ui` con `pnpm dlx shadcn@4.24.1 add` y `-c packages/ui`: `input`, `label`, `select`, `textarea`, `checkbox`, `dialog`, `alert-dialog`, `table`, `badge`, `alert`, `tabs`, `dropdown-menu`, `sheet`, `sidebar`, `skeleton`, `sonner` y `field`. Se revisan los archivos y dependencias resultantes contra el `components.json` compartido y se registra el lockfile.

| Archivo en `apps/web`                                  | Contenido                                                                                                |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `proxy.ts`                                             | Para `/app/:path*`: sin cookie `agd_session`, redirige a `/conectarse`. Es solo comodidad; decide la API |
| `app/(publico)/layout.tsx`, `page.tsx`                 | Portada mínima con acceso y registro. Reemplaza a `app/page.tsx`                                         |
| `app/(publico)/registro/page.tsx`                      | Tres pasos: cuenta, empresa y comprobante                                                                |
| `app/(publico)/conectarse/page.tsx`                    | Contraseña, segundo factor, configuración con QR, cambio obligatorio y recuperación                      |
| `app/app/layout.tsx`                                   | Menú según permisos, selector de empresa y recinto, avisos                                               |
| `app/app/overview/page.tsx`                            | Redirige a `homePath`; sin membresías ofrece crear o unirse a una empresa                                |
| `app/app/configuracion/page.tsx`                       | Contraseña, segundo factor, códigos y sesiones                                                           |
| `app/app/organizacion/page.tsx`                        | Pestañas: datos, recintos, habilitaciones, miembros, invitaciones y concesiones                          |
| `app/app/documentos/page.tsx`, `[id]/page.tsx`         | Lista, carga con progreso, versiones y descarga                                                          |
| `app/app/revision-documental/page.tsx`                 | Bandeja con visor y datos                                                                                |
| `app/app/notificaciones/page.tsx`                      | Avisos                                                                                                   |
| `app/app/administracion/page.tsx`                      | Pestañas: empresas, habilitaciones, usuarios, recuperaciones y catálogos                                 |
| `app/app/ti/page.tsx`                                  | Eventos, trabajos, estado del sistema, bitácora y sellos                                                 |
| `app/app/agd/auditoria/page.tsx`                       | Línea de tiempo con filtros                                                                              |
| `components/shell/*`, `components/forms/*`             | Estructura común y formularios con `react-hook-form` y los esquemas de `@repo/contracts`                 |
| `lib/api/{auth,organizations,documents,operations}.ts` | Una función y un `queryKey` por ruta                                                                     |

**Reglas de interfaz**

- Todo `queryKey` empieza por `[orgId, recintoId]`. Al cambiar de empresa se ejecuta `queryClient.clear()` y se navega a su `homePath` con recarga completa, para que «atrás» no muestre datos anteriores.
- Los permisos ocultan botones; nunca sustituyen a la API.
- Cada pantalla tiene cuatro estados: carga, vacío con la acción siguiente, error con `traceId` y sin permiso.
- Un 409 `STALE_VERSION` ofrece recargar y conserva lo escrito.
- Los errores de campo se asocian con `aria-describedby`. El estado nunca se indica solo con color.
- Si la portada de rol (`homePath` del catálogo) aún no existe en E1, la API devuelve `/app/organizacion` para la membresía activa. Sin membresías devuelve `/app/overview`. La pantalla de overview solo redirige cuando el destino es distinto. En la fase 1.6 se elimina `apps/web/app/page.tsx` al añadir la portada al grupo `(publico)`.

**Comprobación.** `pnpm verify` pasa y el recorrido de interfaz llega a destinos disponibles para cuentas de plataforma, administradores de empresa, miembros con rol de etapas futuras y cuentas sin membresía.

## Fase 1.7. Aceptación de E1

`apps/web/e2e/`:

| Archivo                 | Recorrido                                                                                                                                                                                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `alta-empresa.spec.ts`  | Registrar la cuenta pendiente. Plataforma inicia sesión con el administrador de prueba y la activa. El solicitante entra, completa el segundo factor cuando se solicita, crea su empresa y envía el RIF. Otro usuario de plataforma observa y, tras el reenvío, verifica. |
| `equipo.spec.ts`        | Invitar, aceptar, revocar; la pestaña abierta de la persona revocada vuelve a `/conectarse` en su siguiente acción                                                                                                                                                        |
| `documentos.spec.ts`    | Cargar, observar, nueva versión, aprobar, descargar                                                                                                                                                                                                                       |
| `aislamiento.spec.ts`   | Dos empresas: abrir la dirección de un documento ajeno muestra «no encontrado»; cambiar de empresa y pulsar «atrás» no muestra datos anteriores                                                                                                                           |
| `accesibilidad.spec.ts` | Recorrer el registro y la revisión solo con teclado, a 360 px                                                                                                                                                                                                             |

`apps/api/test/security/cross-tenant.test.ts` clasifica las rutas registradas con identificadores de recursos. Una ruta nueva exige registrar su clase y su fixture. Para recursos empresariales prueba con otra empresa y un usuario con el permiso de ruta: 404 en detalle y mutación sin acceso, exclusión en listados y descarga inaccesible. Para recursos personales prueba contra otro usuario. Para plataforma prueba 403 antes de la búsqueda si falta el modo o el permiso, y 404 de recurso inexistente con el contexto autorizado. En documentos prueba lectura concedida, revocación y que un permiso de solo lectura no habilita revisión. La detección de cambios en un tramo sellado de bitácora se comprueba en `audit-seals.test.ts` de 1.1.

**Comprobación.** Pasan `pnpm verify` y `pnpm --filter web test:e2e` en el entorno de pruebas. El cierre funcional incorpora la revisión de la matriz por los responsables de área (D14). Se registra fecha, responsables, versión de los CSV aprobados y los ajustes pedidos en [pendientes y decisiones](05-pendientes-y-decisiones.md#decisiones).

**Salida de E1:** los seis puntos de [etapas](03-etapas.md#e1-identidad-documentos-y-bitácora).

## Historias cubiertas

| Historia | Fase      | Historia | Fase      | Historia | Fase      | Historia | Fase      |
| -------- | --------- | -------- | --------- | -------- | --------- | -------- | --------- |
| CU-005   | 1.2       | CU-009   | 1.2 y 1.6 | CU-090   | 1.5       | P-ID-02  | 1.3 y 1.5 |
| CU-006   | 1.3 y 1.5 | CU-104   | 1.3       | CU-091   | 1.5       | P-ID-03  | 1.5       |
| CU-007   | 1.3       | CU-088   | 1.4       | CU-092   | 1.5       | P-ID-04  | 1.3       |
| CU-008   | 1.2       | CU-089   | 1.4       | P-ID-01  | 1.2 y 1.5 | P-DOC-01 | 1.1 y 1.4 |
|          |           |          |           | P-OPS-01 | 1.5       |          |           |

Quedan para E2: soporte (CU-098) y artículos de ayuda (P-DOC-02). Para E3: observaciones manuales (P-OPS-02). Para E4: alertas de bloqueo (CU-096).
