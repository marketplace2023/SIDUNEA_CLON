# Liberación y entrega

**Módulo:** `agd-release` · **Esquema:** `agd` · **Etapa:** E4 · **Épica:** no recuperada; INF-067 · **Fuentes:** RE-001 pp. 38, 54 (documentos 015 a 017), 125; GOB p. 13

> **Actualizado en el bloque 5.** La condición C usa el pase de salida en lugar del levante, y la F se calcula sin justificación manual. La salida física pasa por CINI, Resguardo y puerta. Manda el [motor aduanero](06a-motor-aduanero.md) donde haya diferencias.

## Propósito y límites

Decide si una cantidad concreta de mercancía puede salir, y ejecuta la salida. Es la operación de mayor riesgo del sistema: un error entrega bienes ajenos o retenidos. La meta de las fuentes es **cero liberaciones críticas erróneas**.

Autorizar aquí es una decisión interna del AGD. No equivale a un levante aduanero.

## Las ocho condiciones

`E = A ∧ P ∧ C ∧ J ∧ F ∧ S ∧ V ∧ R` (lámina SID-INF-055).

| Letra | Definición de la fuente                            | Quién responde           | Comprobación                                                                                             |
| ----- | -------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------- |
| A     | Identidad del actor, habilitado y vigente          | `identity` y `customs`   | Solicitante, depositante y receptor identificados y con membresía vigente; mandato vigente si hay agente |
| P     | Permiso o licencia aplicable y vigente             | `customs`                | Permisos exigidos a **la mercancía**, conformes y sin vencer                                             |
| C     | Condición aduanera: régimen y operación permitidos | `customs`                | Levante revisado que cubre la cantidad pendiente                                                         |
| J     | Situación jurídica sin prohibiciones ni sanciones  | `customs` y `agd-titles` | Sin retenciones activas ni prendas sobre esa cantidad                                                    |
| F     | Obligaciones tributarias y documentales            | `tax-compliance`         | Evidencias fiscales conformes y cobertura completa                                                       |
| S     | Existencia y reserva                               | `wms`                    | Cantidad disponible, fuera de cuarentena y reservada para esta orden                                     |
| V     | Evidencias completas, vigentes y válidas           | `customs` y `documents`  | Todos los documentos críticos de salida conformes                                                        |
| R     | Revisión interna por rol autorizado                | `agd-release`            | Aprobación vigente de una persona distinta del solicitante                                               |

| Resultado     | Significado                                           | Efecto                                                                                    |
| ------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `cumple`      | Comprobado ahora                                      | Continúa                                                                                  |
| `no_cumple`   | Comprobado y falso                                    | Orden `bloqueada`, con motivo y responsable                                               |
| `desconocido` | Falta el dato o el módulo no respondió                | Orden `pendiente`; si ya estaba autorizada, `bloqueada`. **Nunca** se trata como cumplido |
| `no_aplica`   | Declaración o justificación revisada por otra persona | Continúa; la justificación aparece en el acta                                             |

A, J, S y R no admiten `no_aplica`. C solo lo admite si la custodia está declarada `no_sujeta`. P, F y V admiten además una justificación para esa orden, por ejemplo porque el régimen no genera tributos.

**Una justificación cubre un dato que falta, nunca uno adverso.** Sustituye a `desconocido`. Si la condición da `no_cumple`, la justificación no cuenta. Para un documento concreto del expediente se usa la [exención del requisito](06-aduana.md#cómo-se-arma-la-lista-de-requisitos).

**Deuda comercial.** No es una de las ocho condiciones. Si el contrato activa `blocks_release_on_debt`, desde E5 `agd-release` consulta el saldo vencido a `payments` al autorizar y al entregar. Con deuda responde 422 `COMMERCIAL_DEBT`, sin cambiar las condiciones, y lo muestra aparte. Hasta E5 la opción no puede activarse ([D7](../05-pendientes-y-decisiones.md)).

La condición S se comprueba de dos formas. Antes de autorizar, basta con que haya cantidad libre suficiente. Desde la autorización, la cantidad debe estar **reservada para esta orden**.

## Estados de la orden

```mermaid
stateDiagram-v2
  [*] --> solicitada
  solicitada --> pendiente: falta información
  solicitada --> bloqueada: alguna condición falsa
  solicitada --> elegible: siete condiciones sin R
  pendiente --> elegible
  pendiente --> bloqueada
  bloqueada --> elegible
  bloqueada --> pendiente
  elegible --> pendiente
  elegible --> bloqueada
  elegible --> autorizada: R, otra persona
  autorizada --> preparada: picking, empaque y peso
  autorizada --> bloqueada: deja de cumplir
  preparada --> bloqueada: deja de cumplir
  autorizada --> vencida: pasa el plazo
  preparada --> vencida: pasa el plazo
  vencida --> elegible: nueva evaluación
  preparada --> entregada: revalidación final
  entregada --> revertida: no cruzó la puerta
  entregada --> [*]
```

Cualquier estado anterior a `entregada` puede pasar a `anulada`, con motivo.

### Vencer, bloquear y reanudar

La autorización vale 24 horas por defecto y se configura por recinto (`release_validity_hours`).

1. Al salir de `autorizada` o `preparada` hacia `bloqueada`, `vencida` o `anulada`, la misma transacción revoca la autorización y anota el motivo. Así siempre puede crearse una nueva.
2. Las reservas y lo preparado **se conservan 72 horas**, contadas desde que la autorización dejó de valer. `anulada` los devuelve de inmediato.
3. Si en ese plazo la orden vuelve a ser `elegible` y se autoriza de nuevo, renueva sus reservas. Lo ya preparado pasa directamente a `preparada`, sin repetir el picking.
4. Pasadas las 72 horas, el worker libera las reservas y pide devolver lo preparado a su ubicación. La orden conserva su estado, pero debe reservar y prepararse otra vez.
5. Una cuarentena libera de inmediato la unidad afectada. La orden debe prepararse de nuevo o anularse.

### Si la mercancía no llega a salir

Entre el acta y la puerta el camión sigue en el recinto. Por eso la puerta vuelve a comprobar:

1. Bloquea orden, expedientes y custodias en el mismo orden que la entrega.
2. Comprueba placa, conductor y bultos, y que no haya ninguna **retención activa** sobre el expediente o la custodia.
3. Si algo falla, el pase queda `retenido`, responde 409 y avisa a operaciones y jurídico. El camión no sale.

El operador de puerta confirma la salida del vehículo que tiene delante con un pase vigente. La confirmación usa la misma exclusión por expediente y custodia que una retención. Si se confirma primero la retención, el pase queda retenido. Si se confirma primero el cruce, la retención queda registrada como posterior y la salida se conserva. El piloto debe ensayar también la discrepancia entre confirmación y cruce observado: el operador detiene el flujo, registra un incidente y el supervisor concilia con evidencia antes de reanudar.

Resuelta la causa, se repite la salida. Si la mercancía debe quedarse, se **revierte la entrega**: lo autoriza una persona distinta de quien entregó, con motivo, y solo antes de cruzar la puerta. En una transacción: `wms.returnDispatch` registra movimientos `devolucion` y deja las unidades en cuarentena para inspección, la custodia recupera su saldo, se revierte el consumo del levante, el pase queda `anulado` y la orden `revertida`. El acta no se borra: `delivery_reversals` la anula y ambas se conservan. Volver a salir exige una orden nueva.

## Modelo de datos

```sql
create table agd.release_orders (                    -- organization_id = AGD; contraparte = depositante
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  receiver_name text not null, receiver_national_id text not null, receiver_document_id uuid references docs.documents(id),
  carrier_org_id uuid references core.organizations(id), vehicle_plate text, driver_name text, driver_national_id text,
  requested_by uuid not null, requested_at timestamptz not null default now(), scheduled_for timestamptz,
  status text not null default 'solicitada' check (status in
    ('solicitada','pendiente','bloqueada','elegible','autorizada','preparada','entregada','vencida','anulada','revertida')),
  status_reason text);
create table agd.release_lines (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id),
  custody_id uuid not null references agd.custody_records(id), quantity numeric(18,4) not null check (quantity > 0),
  uom_code text not null references core.uom(code), delivered_qty numeric(18,4), unique (release_order_id, custody_id),
  check (delivered_qty is null or delivered_qty = quantity));
create table agd.eligibility_checks (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id), round int not null,
  trigger text not null check (trigger in ('solicitud','manual','evento','autorizacion','entrega')),
  condition char(1) not null check (condition in ('A','P','C','J','F','S','V','R')),
  result text not null check (result in ('cumple','no_cumple','desconocido','no_aplica')),
  code text not null, message text not null, refs jsonb not null default '[]', responsible_role text,
  checked_at timestamptz not null default clock_timestamp(), unique (release_order_id, round, condition),
  check (result <> 'no_aplica' or condition not in ('A','J','S','R')));
create table agd.release_waivers (                   -- justificación de "no aplica"
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id),
  condition char(1) not null check (condition in ('P','F','V')), justification text not null,
  document_id uuid not null references docs.documents(id), requested_by uuid not null, approved_by uuid,
  check (approved_by is null or approved_by <> requested_by), unique (release_order_id, condition));
create table agd.release_authorizations (
  id uuid primary key default uuidv7(), release_order_id uuid not null references agd.release_orders(id),
  check_round int not null, authorized_by uuid not null, requested_by uuid not null, valid_until timestamptz not null,
  revoked_at timestamptz, revoked_reason text, check (authorized_by <> requested_by));
create unique index one_live_authorization on agd.release_authorizations (release_order_id) where revoked_at is null;
create table agd.delivery_acts (
  id uuid primary key default uuidv7(), code text not null, release_order_id uuid not null unique references agd.release_orders(id),
  authorization_id uuid not null references agd.release_authorizations(id), final_round int not null,
  delivered_by uuid not null, received_by_name text not null, received_by_national_id text not null,
  seal_number text, delivered_at timestamptz not null);       -- el PDF se vincula después con docs.document_links
create table agd.gate_passes (
  id uuid primary key default uuidv7(), code text not null, release_order_id uuid not null unique references agd.release_orders(id),
  vehicle_plate text not null, driver_national_id text not null, packages int not null, issued_at timestamptz not null,
  status text not null default 'emitido' check (status in ('emitido','retenido','salido','anulado')),
  exited_at timestamptz, checked_by uuid, observations text, check ((status = 'salido') = (exited_at is not null)));
create table agd.delivery_reversals (                -- la mercancía no llegó a cruzar la puerta
  id uuid primary key default uuidv7(), delivery_act_id uuid not null unique references agd.delivery_acts(id),
  delivered_by uuid not null, reversed_by uuid not null, reason text not null,
  document_id uuid references docs.documents(id), reversed_at timestamptz not null default clock_timestamp(), check (reversed_by <> delivered_by));
alter table customs.clearance_usages add foreign key (release_line_id) references agd.release_lines(id);

select core.register_table(t::regclass, 'bilateral') from unnest(array['agd.release_orders','agd.release_lines','agd.eligibility_checks',
  'agd.release_waivers','agd.release_authorizations','agd.delivery_acts','agd.gate_passes','agd.delivery_reversals']) t;
select core.make_append_only(t::regclass) from unnest(array['agd.eligibility_checks','agd.delivery_acts','agd.delivery_reversals']) t;
```

Cada evaluación guarda una **ronda** completa. Meses después puede demostrarse qué se sabía al autorizar y qué se comprobó al entregar.

## Contrato `EligibilityCheck`

Cada módulo registra su comprobación. `agd-release` no conoce sus tablas. Para ejecutar la salida usa además los comandos que exportan `wms` (`reserve`, `releaseReservations`, `dispatch`, `returnDispatch`), `customs` (`consumeClearance`, `revertClearance`) y `agd-core` (`releaseCustody`, `restoreCustody`); no escribe en tablas ajenas.

```text
EligibilityCheck {
  condition: 'A'|'P'|'C'|'J'|'F'|'S'|'V'
  evaluate(contexto de transacción, { releaseOrderId, contractId, requesterId, receiver, lines: [{ custodyId, lotId, quantity }] }, modo: 'consulta'|'bloqueo')
    → { result, code, message, refs[], responsibleRole }
}
```

- `agd-release` entrega a cada módulo los identificadores que conoce. Así `wms` recibe lotes y no necesita saber de custodias.
- En modo `bloqueo`, el módulo toma bloqueos sobre las filas de las que depende su respuesta.
- Si dos módulos responden la misma condición, gana el peor: `no_cumple`, `desconocido`, `no_aplica`, `cumple`.
- Un error o una espera superior a 2 s produce `desconocido`.

## Entregar: una sola transacción

El riesgo es que alguien registre una retención entre la autorización y la salida. El orden de bloqueos lo evita:

1. Bloquear la orden. Comprobar `preparada` y autorización sin vencer.
2. Obtener los expedientes desde el vínculo vigente de cada custodia y bloquearlos, ordenados por `id`.
3. Bloquear las custodias y los certificados, ordenados por `id`. **Registrar una retención bloquea el mismo expediente o la misma custodia**, así que ocurre antes o después de la entrega, nunca en medio. Volver a leer los vínculos: si cambiaron, responder 409 `CONCURRENT_UPDATE`.
4. Bloquear las HU reservadas, ordenadas por `id`.
5. Ejecutar las ocho condiciones en modo `bloqueo` y guardar la ronda final.
6. Si alguna falla: guardar la ronda, pasar a `bloqueada`, revocar la autorización y responder 409. También si el resultado es `desconocido`. No sale nada.
7. Si todas cumplen: `wms.dispatch` registra la salida y consume las reservas, `agd-core.releaseCustody` aumenta `released_qty`, `customs.consumeClearance` anota el consumo del levante, y `agd-release` crea acta y pase de puerta y emite `agd.release.delivered`.

Todos los comandos que tocan varios de estos recursos usan el mismo orden: orden → expediente → custodia → HU.

La entrega es completa por orden. Una salida parcial requiere otra orden; así cada acta coincide con una autorización.

**Vigilancia por eventos.** Estos hechos reevalúan las órdenes abiertas afectadas: `customs.hold.placed`, `customs.hold.lifted`, `customs.evidence.reviewed`, `docs.evidence.expired`, `docs.evidence.revoked`, `fiscal.evidence.reviewed`, `customs.case.observed`, `wms.stock.quarantined` y `agd.pledge.released`. Por su parte, `wms.outbound.ready` pasa la orden de `autorizada` a `preparada`. Es una ayuda para avisar pronto. La seguridad depende de la revalidación final, no del evento.

## Comandos

| Comando                                      | Permiso                 | Reglas                                                                        |
| -------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| `POST /v1/agd/release-orders`                | `agd.release.request`   | Cantidad menor o igual al saldo en custodia; evalúa de inmediato              |
| `POST /v1/agd/release-orders/{id}/evaluate`  | `agd.release.read`      | Nueva ronda en modo consulta                                                  |
| `POST /v1/agd/release-orders/{id}/waivers`   | `agd.release.request`   | Pide una justificación para P, F o V; documento obligatorio                   |
| `POST /v1/agd/release-waivers/{id}/approve`  | `agd.release.waive`     | Otra persona; solo si la condición está en `desconocido`                      |
| `POST /v1/agd/release-orders/{id}/authorize` | `agd.release.authorize` | Segundo factor en los últimos 15 min; reevalúa y reserva                      |
| `POST /v1/agd/release-orders/{id}/prepare`   | `agd.dispatch.execute`  | Confirma peso, vehículo y bultos tras verificar las reservas por escaneo      |
| `POST /v1/agd/release-orders/{id}/deliver`   | `agd.dispatch.execute`  | Idempotente; transacción descrita arriba                                      |
| `POST /v1/agd/gate-passes/{id}/exit`         | `agd.gate.operate`      | Placa, conductor, bultos y sin retención activa; si no, 409 y pase `retenido` |
| `POST /v1/agd/release-orders/{id}/revert`    | `agd.release.authorize` | Antes de cruzar la puerta; otra persona distinta de quien entregó             |
| `POST /v1/agd/release-orders/{id}/cancel`    | `agd.release.request`   | Libera reservas; lo preparado vuelve a su ubicación                           |

**Emite:** `agd.release.blocked`, `agd.release.authorized`, `agd.release.delivered`, `agd.release.reverted`, `agd.gate.exited`.

## Pantallas

| Ruta                | Contenido                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `/app/depositos`    | Solicitar salida y ver qué falta, en lenguaje claro y con responsable                    |
| `/app/agd/juridico` | Órdenes bloqueadas, retenciones, prendas y justificaciones por aprobar                   |
| `/app/agd/despacho` | Panel de ocho condiciones, preparación y entrega                                         |
| `/app/agd/gate`     | Pantalla simple: leer el pase, comparar placa, conductor y bultos, y registrar la salida |

Las condiciones se muestran con icono y texto, no solo con color.

## Pruebas obligatorias

| Caso                                                             | Resultado                                                                    |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 256 combinaciones de condiciones verdadero/falso                 | Solo una permite salir                                                       |
| Cada condición en `desconocido` con las demás cumplidas          | `pendiente`                                                                  |
| Retención registrada durante la entrega                          | La entrega espera y termina bloqueada, o la retención llega después del acta |
| Dos entregas simultáneas de la misma orden                       | Un acta y una salida                                                         |
| Dos órdenes por 60 sobre un saldo de 98                          | La segunda no consigue reserva                                               |
| Levante por 60 y salida por 61                                   | C no cumple                                                                  |
| Custodia entregada con un levante y vinculada después a otro HBL | El primer levante sigue consumido                                            |
| Retención registrada con el camión en el patio                   | La puerta no lo deja salir                                                   |
| Revertir una entrega                                             | 60 vuelven a custodia, en cuarentena; el kardex cuadra                       |
| Revertir después de cruzar la puerta                             | 409 `INVALID_STATE`                                                          |
| Justificación aprobada y condición en `no_cumple`                | Sigue bloqueada                                                              |
| Autorización vencida con la orden preparada                      | `vencida`; una autorización nueva no choca con la anterior                   |
| Depositante que intenta autorizar su propia salida               | 403 `NOT_RECORD_OWNER`                                                       |
| Levante del expediente X y custodia del expediente Y             | C no cumple                                                                  |
| Custodia sin vínculo aduanero vigente                            | `pendiente`                                                                  |
| Retención sobre una custodia sin expediente                      | J no cumple                                                                  |
| Pago de tributos registrado, permiso sanitario vencido           | P no cumple; el pago no habilita                                             |
| Autorización vencida hace un minuto                              | 409                                                                          |
| La misma persona solicita y autoriza                             | 422 `SAME_PERSON`, y la base de datos también lo impide                      |

## Historias

| Código   | Historia                              | Criterio de aceptación                                                  |
| -------- | ------------------------------------- | ----------------------------------------------------------------------- |
| P-REL-01 | Solicitar una salida                  | El cliente ve las condiciones pendientes y a quién corresponde cada una |
| P-REL-02 | Evaluar las ocho condiciones          | Cada resultado conserva fecha, motivo y referencias                     |
| P-REL-03 | Justificar una condición no aplicable | Exige documento y segunda persona; A, S y R no lo permiten              |
| P-REL-04 | Autorizar                             | Reserva existencias y fija vencimiento                                  |
| P-REL-05 | Preparar la salida                    | Empaque y peso coinciden con la orden                                   |
| P-REL-06 | Revalidar y entregar                  | Con una retención nueva no sale nada y queda el motivo                  |
| P-REL-07 | Controlar la puerta                   | Un vehículo distinto no sale                                            |
| P-REL-08 | Reevaluar por eventos                 | Al vencer una evidencia, la orden se bloquea y avisa a los interesados  |
