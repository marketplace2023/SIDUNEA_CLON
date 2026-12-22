# Depósito, custodia y títulos (AGD)

**Módulos:** `agd-core` (E3) y `agd-titles` (E5) · **Esquema:** `agd` · **Épica:** EP-07 y otras no recuperadas · **Fuentes:** RE-001 pp. 27, 54, 64, 77, 88, 113

## Propósito y límites

Gobierna la relación jurídica con el depositante: contrato, recepción, responsabilidad de custodia, cargos y títulos. El WMS responde «dónde está»; este dominio responde «a nombre de quién, bajo qué contrato y quién responde».

La decisión de entregar mercancía tiene su propio diseño: [Liberación](08-liberacion.md).

## Proceso

```mermaid
flowchart TD
  P[Subpedido confirmado] --> K[Contrato de depósito]
  K -->|vigente| O[Orden de ingreso<br/>con lo esperado]
  O -->|autorizada| L[Llegada y verificación en puerta]
  L --> C[Conteo ciego en WMS]
  C --> A[Acta de recepción]
  A --> D{¿Diferencias?}
  D -->|sí| X[Discrepancias con responsable]
  D -->|no| U[Custodia activa]
  X --> U
  U --> S[Inspecciones y servicios]
  U --> T[Certificado, si hay aprobación jurídica]
  U --> F[Cargos por día y maniobra]
  U --> R[Solicitud de salida]
```

## Estados

| Entidad          | Transición                                             | Quién                                       | Condición                                                    |
| ---------------- | ------------------------------------------------------ | ------------------------------------------- | ------------------------------------------------------------ |
| Contrato         | `borrador` → `en_revision`                             | Comercial AGD                               | Tarifas, plazo, mercancía y valor declarado completos        |
| Contrato         | `en_revision` → `vigente`                              | Gerente o Jurídico AGD                      | Documento firmado aprobado; no es quien lo redactó           |
| Contrato         | `vigente` o `vencido` → `reemplazado`                  | Sistema                                     | Se aprueba la versión que lo renueva                         |
| Contrato         | `vigente` → `vencido`                                  | Sistema                                     | Llega la fecha; impide entradas, no salidas                  |
| Contrato         | `vigente` o `vencido` → `terminado`                    | Comercial AGD                               | Sin mercancía en custodia                                    |
| Orden de ingreso | `borrador` → `autorizada`                              | Jefe de operaciones                         | Contrato vigente, recinto habilitado y capacidad suficiente  |
| Orden de ingreso | `autorizada` → `en_recepcion` → `recibida`             | Recepción                                   | Abre y confirma la recepción en WMS                          |
| Orden de ingreso | `recibida` → `cerrada`                                 | Jefe de operaciones                         | Todas las discrepancias tienen responsable o resolución      |
| Custodia         | `sin_ingreso` → `en_custodia`                          | Sistema, al confirmar                       | Cantidad recibida mayor que cero                             |
| Custodia         | `en_custodia` ↔ `en_proceso`                           | Operaciones                                 | Servicio o inspección en curso                               |
| Custodia         | `en_custodia` → `disponible`                           | Sistema                                     | Tiene una autorización de salida vigente                     |
| Custodia         | `en_custodia` o `disponible` → `liberado`              | Sistema, al entregar                        | Saldo igual a cero                                           |
| Servicio         | `solicitada` → `programada` → `ejecutada` → `conforme` | Operaciones; la conformidad, el depositante | Solo lo conforme genera cargo; `cancelada` antes de ejecutar |
| Certificado      | `borrador` → `en_revision_juridica` → `emitido`        | Oficial, luego jurídico                     | Dictamen legal registrado para ese recinto                   |
| Certificado      | `emitido` → `cancelado` o `anulado`                    | Jurídico                                    | Sin prenda vigente; motivo obligatorio                       |

**Renovar un contrato** crea la versión siguiente con `previous_id` y el mismo subpedido. Al aprobarla, en una sola transacción la anterior pasa a `reemplazado`, las custodias abiertas pasan al contrato nuevo y `custody_events` lo registra. Los cargos ya calculados no cambian.

`disponible` en custodia significa «con salida autorizada». No se confunde con `disponible` en WMS, que significa «apto para reservar». La interfaz los nombra «Salida autorizada» y «Apto para reservar».

## Modelo de datos

```sql
create table agd.agd_sites (
  id uuid primary key default uuidv7(), recinto_id uuid not null unique references core.recintos(id),
  capacity_units numeric(18,4) not null check (capacity_units > 0), capacity_uom text not null references core.uom(code),
  allowed_cargo_classes text[] not null default '{general}',
  release_validity_hours int not null default 24 check (release_validity_hours between 1 and 168), titles_legal_document_id uuid references docs.documents(id));
create table agd.deposit_contracts (                 -- organization_id = AGD; contraparte = depositante
  id uuid primary key default uuidv7(), code text not null, site_id uuid references agd.agd_sites(id),
  seller_order_id uuid, version_no int not null default 1,
  previous_id uuid references agd.deposit_contracts(id),
  goods_description text not null, cargo_class text not null default 'general', declared_value numeric(18,2) check (declared_value >= 0),
  currency text not null references core.currencies(code), starts_on date, ends_on date,
  day_count_rule text not null default 'calendario_entrada_incluida'
    check (day_count_rule in ('calendario_entrada_incluida','periodos_24h')),
  blocks_release_on_debt boolean not null default false,
  insurance_document_id uuid references docs.documents(id), signed_document_id uuid references docs.documents(id),
  status text not null default 'borrador' check (status in ('borrador','en_revision','vigente','reemplazado','vencido','terminado','anulado')),
  drafted_by uuid not null, approved_by uuid, check (ends_on > starts_on), check (approved_by is null or approved_by <> drafted_by),
  check (status in ('borrador','anulado') or num_nulls(site_id, declared_value, starts_on, ends_on) = 0),
  unique nulls distinct (seller_order_id, version_no));
create unique index one_live_contract on agd.deposit_contracts (seller_order_id) where status = 'vigente';
create table agd.contract_rates (                    -- copia congelada de lo contratado
  id uuid primary key default uuidv7(), contract_id uuid not null references agd.deposit_contracts(id),
  concept text not null, charge_basis text not null check (charge_basis in ('unidad','unidad_dia','servicio','peso')),
  unit_price numeric(20,6) not null check (unit_price >= 0), unique (contract_id, concept));
create table agd.inbound_orders (
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  expected_at timestamptz not null, origin text not null, carrier_org_id uuid references core.organizations(id),
  vehicle_plate text, driver_name text, driver_national_id text, transport_document text,
  status text not null default 'borrador' check (status in ('borrador','autorizada','en_recepcion','recibida','cerrada','cancelada')),
  authorized_by uuid, arrived_at timestamptz);
create table agd.inbound_lines (
  id uuid primary key default uuidv7(), inbound_order_id uuid not null references agd.inbound_orders(id), line_no int not null,
  bl_reference text, description text not null, uom_code text not null references core.uom(code),
  expected_qty numeric(18,4) not null check (expected_qty > 0), cargo_class text not null default 'general',
  unique (inbound_order_id, line_no));
create table agd.reception_acts (
  id uuid primary key default uuidv7(), code text not null, inbound_order_id uuid not null unique references agd.inbound_orders(id),
  receipt_id uuid not null unique references wms.receipts(id), received_by uuid not null, carrier_representative text not null,
  remarks text, document_id uuid references docs.documents(id), signed_at timestamptz not null);
create table agd.custody_records (                   -- una por línea recibida
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  inbound_line_id uuid not null unique references agd.inbound_lines(id), lot_id uuid not null unique references wms.lots(id),
  received_qty numeric(18,4) not null check (received_qty >= 0), released_qty numeric(18,4) not null default 0,
  adjusted_qty numeric(18,4) not null default 0, uom_code text not null references core.uom(code),
  status text not null default 'en_custodia' check (status in ('sin_ingreso','en_custodia','en_proceso','disponible','liberado')),
  custodian_id uuid not null references core.users(id), started_at timestamptz not null, ended_at timestamptz,
  check (released_qty >= 0), check (received_qty + adjusted_qty - released_qty >= 0));
create table agd.custody_events (
  id uuid primary key default uuidv7(), custody_id uuid not null references agd.custody_records(id), kind text not null,
  detail jsonb not null default '{}', performed_by uuid not null, occurred_at timestamptz not null default clock_timestamp());
create table agd.discrepancies (
  id uuid primary key default uuidv7(), code text not null, inbound_line_id uuid references agd.inbound_lines(id),
  custody_id uuid references agd.custody_records(id), kind text not null check (kind in ('faltante','sobrante','dano','identidad','peso')),
  expected_qty numeric(18,4), found_qty numeric(18,4), description text not null,
  responsible text check (responsible in ('transportista','terminal','depositante','agd','por_determinar')),
  status text not null default 'abierta' check (status in ('abierta','en_analisis','resuelta')),
  resolution text, resolved_by uuid, check (status <> 'resuelta' or resolution is not null));
create table agd.inspections (
  id uuid primary key default uuidv7(), custody_id uuid not null references agd.custody_records(id),
  kind text not null check (kind in ('ingreso','periodica','solicitada','salida')), result text not null check (result in ('conforme','observada')),
  findings text, document_id uuid references docs.documents(id), inspected_by uuid not null, inspected_at timestamptz not null);
create table agd.service_orders (                    -- maniobras, reempaque, inspección solicitada
  id uuid primary key default uuidv7(), code text not null, contract_id uuid not null references agd.deposit_contracts(id),
  custody_id uuid references agd.custody_records(id), concept text not null, quantity numeric(18,4) not null check (quantity > 0),
  status text not null default 'solicitada' check (status in ('solicitada','programada','ejecutada','conforme','cancelada')),
  executed_by uuid, accepted_by uuid, executed_at timestamptz);
create table agd.custody_charges (
  id uuid primary key default uuidv7(), contract_id uuid not null references agd.deposit_contracts(id),
  custody_id uuid references agd.custody_records(id), service_order_id uuid references agd.service_orders(id),
  source_id uuid not null,                           -- hecho que lo origina: custodia, recepción, línea de salida u orden de servicio
  concept text not null, charge_basis text not null, period daterange, quantity numeric(18,4) not null, days int,
  unit_price numeric(20,6) not null, currency text not null references core.currencies(code), amount numeric(18,2) not null,
  calculation jsonb not null, status text not null default 'calculado' check (status in ('calculado','aprobado','facturado','anulado')),
  exclude using gist (custody_id with =, concept with =, period with &&) where (status <> 'anulado' and period is not null));
create unique index one_charge_per_fact on agd.custody_charges (contract_id, custody_id, concept, source_id, period)
  nulls not distinct where (status <> 'anulado');

create table agd.deposit_certificates (
  id uuid primary key default uuidv7(), folio text not null, custody_id uuid not null references agd.custody_records(id),
  quantity numeric(18,4) not null check (quantity > 0), declared_value numeric(18,2) not null, holder_org_id uuid not null references core.organizations(id),
  status text not null default 'borrador' check (status in ('borrador','en_revision_juridica','emitido','cancelado','anulado')),
  valid_until date, prepared_by uuid not null, approved_by uuid, legal_document_id uuid references docs.documents(id), document_id uuid references docs.documents(id),
  check (status <> 'emitido' or (legal_document_id is not null and approved_by is not null)),
  check (approved_by is null or approved_by <> prepared_by));
create table agd.pledges (                           -- bono de prenda o garantía
  id uuid primary key default uuidv7(), certificate_id uuid not null references agd.deposit_certificates(id),
  creditor_org_id uuid not null references core.organizations(id), secured_amount numeric(18,2) not null check (secured_amount > 0),
  currency text not null references core.currencies(code), quantity numeric(18,4) not null check (quantity > 0), due_on date not null,
  status text not null default 'borrador' check (status in ('borrador','vigente','liberada','ejecucion_solicitada')),
  release_document_id uuid references docs.documents(id), check (status <> 'liberada' or release_document_id is not null));
create table agd.title_events (
  id uuid primary key default uuidv7(), certificate_id uuid not null references agd.deposit_certificates(id),
  kind text not null check (kind in ('emision','endoso','prenda','liberacion','cancelacion','anulacion')),
  from_org_id uuid, to_org_id uuid, document_id uuid references docs.documents(id), performed_by uuid not null,
  occurred_at timestamptz not null default clock_timestamp());

select core.register_table('agd.agd_sites', 'propia');
select core.register_table(t::regclass, 'bilateral') from unnest(array['agd.deposit_contracts','agd.contract_rates','agd.inbound_orders',
  'agd.inbound_lines','agd.reception_acts','agd.custody_records','agd.custody_events','agd.discrepancies','agd.inspections',
  'agd.service_orders','agd.custody_charges']) t;
select core.register_table('agd.deposit_certificates', 'delegada', 'certificate', 'id');
select core.register_table('agd.pledges', 'delegada', 'certificate', 'certificate_id');
select core.register_table('agd.title_events', 'delegada', 'certificate', 'certificate_id');
select core.make_append_only(t::regclass) from unnest(array['agd.custody_events','agd.title_events']) t;
```

```sql
-- claves cruzadas: las crea la migración de la etapa que llegue después
alter table agd.deposit_contracts add foreign key (seller_order_id) references market.seller_orders(id);
```

## Confirmar una recepción

Es una sola transacción de `agd-core`:

1. Bloquea la orden de ingreso y comprueba que está `en_recepcion`.
2. Llama a `wms.confirmReceipt`: crea lotes, HU y movimientos por lo **contado**.
3. Crea una custodia por línea con cantidad mayor que cero.
4. Crea una discrepancia por línea y clase: `faltante` o `sobrante` por la diferencia, y `dano` por lo averiado.
5. Crea el acta y emite `agd.reception.confirmed`.

El acta en PDF se genera después, en el worker. La firma manuscrita se escanea y se adjunta.

## Cálculo de cargos

- `unidad_dia`: unidades × días cobrables × precio. La regla de días del contrato decide qué días se cobran. Se calcula por tramos: las unidades que salen dejan de contar desde el día siguiente.
- `unidad`: por evento de entrada, salida o maniobra.
- Cada cargo cita en `source_id` el hecho que lo origina. La base rechaza un segundo cargo por el mismo hecho, concepto y período, también si dos cálculos coinciden.
- `calculation` guarda cada tramo para que el cliente pueda comprobarlo.

| Regla de días                 | Entra el día 1 a las 18:00 y sale el día 3 a las 09:00 |
| ----------------------------- | ------------------------------------------------------ |
| `calendario_entrada_incluida` | 3 días: cuentan la entrada y la salida                 |
| `periodos_24h`                | 2 días: 39 horas, redondeadas a períodos completos     |

En el caso: 98 × 3 × 0,80 = 235,20 de almacenaje, más 98 × 1,50 = 147,00 de maniobra. Total: 382,20. El caso usa `calendario_entrada_incluida`. La regla habitual está pendiente de confirmar ([D12](../05-pendientes-y-decisiones.md)).

## Títulos

Las fuentes exigen validación jurídica y prohíben que el sistema emita títulos por sí mismo. La base de datos impide el estado `emitido` sin dictamen y sin una segunda persona. Además:

- La cantidad certificada no supera el saldo en custodia menos lo ya certificado.
- Una prenda vigente bloquea la condición jurídica de la liberación hasta que el acreedor documente su extinción.
- Al crear una prenda, el acreedor recibe una concesión de lectura sobre ese certificado, y sobre nada más.

## Comandos

| Comando                                                 | Permiso                   | Reglas                                                                 |
| ------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------- |
| `POST /v1/agd/sites`                                    | `agd.site.manage`         | Capacidad mayor o igual a lo ocupado                                   |
| `POST /v1/agd/contracts`                                | `agd.contract.draft`      | Desde un subpedido copia tarifas y condiciones                         |
| `POST /v1/agd/contracts/{id}/submit`, `/terminate`      | `agd.contract.draft`      | Enviar exige datos completos; terminar, que no quede mercancía         |
| `POST /v1/agd/contracts/{id}/renew`                     | `agd.contract.draft`      | Crea la versión siguiente en borrador                                  |
| `POST /v1/agd/contracts/{id}/approve`                   | `agd.contract.approve`    | Firma revisada; otra persona                                           |
| `POST /v1/agd/inbound-orders`                           | `agd.inbound.create`      | El depositante crea el borrador; el AGD lo completa                    |
| `POST /v1/agd/inbound-orders/{id}/authorize`            | `agd.inbound.authorize`   | 422 `CAPACITY_EXCEEDED`, `CONTRACT_NOT_ACTIVE` o `SITE_NOT_AUTHORIZED` |
| `POST /v1/agd/inbound-orders/{id}/arrive`               | `agd.gate.operate`        | Comprueba vehículo y conductor; abre la recepción                      |
| `POST /v1/agd/inbound-orders/{id}/confirm`              | `agd.reception.confirm`   | Idempotente; exige conteo y, si hay diferencia, reconteo               |
| `POST /v1/agd/inbound-orders/{id}/close`                | `agd.inbound.authorize`   | 422 si una discrepancia no tiene responsable                           |
| `POST /v1/agd/discrepancies/{id}/resolve`               | `agd.discrepancy.resolve` | Resolución y evidencia                                                 |
| `POST /v1/agd/inspections`                              | `agd.inspection.create`   | Si resulta observada, propone cuarentena                               |
| `POST /v1/agd/service-orders`                           | `agd.service.request`     | Concepto con tarifa en el contrato                                     |
| `POST /v1/agd/service-orders/{id}/schedule`, `/execute` | `agd.inbound.authorize`   | Fecha y persona; al ejecutar, cantidad real                            |
| `POST /v1/agd/service-orders/{id}/accept`               | `agd.service.request`     | Persona del depositante, distinta de quien ejecutó                     |
| `POST /v1/agd/charges/calculate`                        | `agd.charge.manage`       | Repetir el mismo período no duplica cargos                             |
| `POST /v1/agd/charges/{id}/approve`                     | `agd.charge.manage`       | Solo cargos `calculado`; después ya puede facturarse                   |
| `POST /v1/agd/certificates`, `/v1/agd/pledges`          | `agd.title.prepare`       | En borrador; cantidad menor o igual al saldo sin certificar            |
| `POST /v1/agd/certificates/{id}/issue`                  | `agd.title.approve`       | Solo con dictamen vigente                                              |
| `POST /v1/agd/pledges/{id}/release`                     | `agd.title.approve`       | Documento del acreedor revisado                                        |

**Emite:** `agd.contract.activated`, `agd.reception.confirmed`, `agd.discrepancy.opened`, `agd.charge.approved`, `agd.service.completed`, `agd.pledge.released`.
**Escucha:** `market.order.confirmed` (crea el borrador de contrato, que Comercial completa), `tos.transfer.departed` (prepara el ingreso), `wms.adjustment.approved` (actualiza `adjusted_qty`).

## Pantallas

| Ruta                   | Contenido                                                                    |
| ---------------------- | ---------------------------------------------------------------------------- |
| `/app/agd/gerencia`    | Ocupación, recepciones, discrepancias, ingresos y riesgos                    |
| `/app/agd/operaciones` | Calendario de ingresos, capacidad prevista y servicios                       |
| `/app/agd/recepcion`   | Llegadas del día, verificación, acta y diferencias                           |
| `/app/agd/custodia`    | Custodias, inspecciones, incidencias y lecturas manuales                     |
| `/app/agd/comercial`   | Contratos, vencimientos y tarifas                                            |
| `/app/agd/titulos`     | Borradores, folios, prendas e historial, con aviso de validez jurídica       |
| `/app/agd/hse`         | Inspecciones, incidentes HSE, lecturas manuales y compras solicitadas        |
| `/app/logistica`       | Operador logístico: sus depósitos, pedidos y salidas en una sola vista       |
| `/app/garantias`       | Vista del acreedor: solo sus certificados                                    |
| `/app/depositos`       | Contratos, ingresos, mercancía, cargos y solicitud de salida del depositante |

## Historias

| Código   | Historia                          | Criterio de aceptación                                                                                                 |
| -------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| CU-031   | Configurar capacidad y tarifas    | Autorizar un ingreso que exceda la capacidad se rechaza                                                                |
| CU-032   | Gestionar contrato de depósito    | Cambiar la tarifa de la lista no altera el contrato vigente                                                            |
| P-AGD-01 | Autorizar orden de ingreso        | Sin habilitación vigente del recinto no puede autorizarse                                                              |
| P-AGD-02 | Registrar llegada                 | Un conductor distinto del anunciado exige confirmación y motivo                                                        |
| P-AGD-03 | Confirmar recepción y acta        | Con 100 esperados, 98 contados y 2 dañados crea 98 existencias, una discrepancia de faltante por 2 y una de daño por 2 |
| P-AGD-04 | Gestionar discrepancias           | La orden no se cierra con discrepancias sin responsable                                                                |
| P-AGD-05 | Inspeccionar mercancía            | Una inspección observada conserva fotografías y autor                                                                  |
| P-AGD-06 | Ejecutar servicio adicional       | Solo se cobra tras la conformidad                                                                                      |
| P-AGD-07 | Calcular cargos                   | 98 unidades durante 3 días producen 382,20; repetir el cálculo no duplica                                              |
| P-AGD-08 | Preparar certificado de depósito  | Sin dictamen solo puede quedar en borrador                                                                             |
| P-AGD-09 | Registrar y liberar prenda        | Con prenda vigente la salida queda bloqueada                                                                           |
| P-AGD-10 | Consultar garantías como acreedor | No ve otros depósitos del mismo cliente                                                                                |
