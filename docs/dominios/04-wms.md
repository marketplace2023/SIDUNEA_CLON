# Almacén (WMS)

**Módulo:** `wms` · **Esquema:** `wms` · **Etapa:** E3; preparación y despacho en E4 · **Épica:** CU-056 a CU-063, sin títulos en los PDF · **Fuentes:** RE-001 pp. 55, 65, 78, 89–90, 105

## Propósito y límites

Es la única fuente de verdad sobre **qué hay, cuánto y dónde**. No sabe quién debe dinero ni si la aduana autorizó una salida: ejecuta órdenes que otros módulos ya validaron.

La existencia física no implica propiedad del AGD. Toda unidad tiene un dueño, que es la contraparte del registro.

## Idea central

La pieza básica es la **unidad de manejo** (HU): un pallet, bulto o caja con etiqueta única (LPN) que contiene un solo lote. Un pallet mixto es una HU padre con varias HU hijas.

Nadie edita un saldo. Cada cambio es un **movimiento** inalterable, y la base de datos comprueba al confirmar la transacción que la cantidad de la HU coincide con la suma de sus movimientos.

```mermaid
stateDiagram-v2
  [*] --> recepcion: conteo confirmado
  recepcion --> disponible: ubicación confirmada
  recepcion --> cuarentena: daño o duda
  disponible --> cuarentena: hallazgo
  cuarentena --> disponible: revisión aprobada por otra persona
  disponible --> preparado: picking confirmado
  preparado --> disponible: salida cancelada
  preparado --> despachado: entrega
  cuarentena --> baja: ajuste autorizado
  disponible --> baja: ajuste autorizado
```

La disponibilidad comercial es: HU en `disponible`, menos lo reservado.

## Modelo de datos

```sql
create table wms.warehouses (
  id uuid primary key default uuidv7(), recinto_id uuid not null references core.recintos(id),
  code text not null, name text not null, unique (recinto_id, code));
create table wms.zones (
  id uuid primary key default uuidv7(), warehouse_id uuid not null references wms.warehouses(id), code text not null,
  kind text not null check (kind in ('recepcion','almacenaje','cuarentena','preparacion','despacho')),
  allowed_cargo_classes text[] not null default '{general}', unique (warehouse_id, code));
create table wms.locations (
  id uuid primary key default uuidv7(), zone_id uuid not null references wms.zones(id), code text not null,
  max_handling_units int not null check (max_handling_units > 0), max_weight_kg numeric(18,4),
  blocked_reason text, unique (zone_id, code));
create table wms.items (                             -- organization_id = AGD; contraparte = dueño
  id uuid primary key default uuidv7(), sku text not null, name text not null, uom_code text not null references core.uom(code),
  cargo_class text not null default 'general' check (cargo_class in ('general','peligrosa','refrigerada','sobredimensionada')),
  tracks_expiry boolean not null default false);
create table wms.receipts (                          -- ejecución física de una orden de ingreso
  id uuid primary key default uuidv7(), code text not null, warehouse_id uuid not null references wms.warehouses(id),
  source_type text not null, source_id uuid not null, status text not null default 'abierta'
    check (status in ('abierta','contada','confirmada','anulada')),
  confirmed_by uuid, started_at timestamptz, confirmed_at timestamptz, unique (source_type, source_id, code));
create table wms.receipt_lines (
  id uuid primary key default uuidv7(), receipt_id uuid not null references wms.receipts(id), line_no int not null,
  source_line_id uuid not null, item_id uuid not null references wms.items(id),
  expected_qty numeric(18,4) not null check (expected_qty >= 0),
  first_qty numeric(18,4) check (first_qty >= 0), first_damaged numeric(18,4) check (first_damaged between 0 and first_qty), first_by uuid,
  second_qty numeric(18,4) check (second_qty >= 0), second_damaged numeric(18,4) check (second_damaged between 0 and second_qty), second_by uuid,
  counted_qty numeric(18,4) generated always as (coalesce(second_qty, first_qty)) stored,        -- vale el segundo conteo
  damaged_qty numeric(18,4) generated always as (coalesce(second_damaged, first_damaged, 0)) stored,
  check (second_by is null or second_by <> first_by), check ((first_qty is null) = (first_by is null)),
  check ((second_qty is null) = (second_by is null)), check (second_qty is null or first_qty is not null), unique (receipt_id, line_no));
create table wms.lots (
  id uuid primary key default uuidv7(), item_id uuid not null references wms.items(id), code text not null,
  receipt_line_id uuid not null references wms.receipt_lines(id), external_ref text, received_at timestamptz not null, expires_on date);
create table wms.handling_units (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  lpn text not null, lot_id uuid not null references wms.lots(id), parent_id uuid references wms.handling_units(id),
  quantity numeric(18,4) not null default 0 check (quantity >= 0),
  reserved numeric(18,4) not null default 0, gross_weight_kg numeric(18,4),
  stock_status text not null default 'recepcion' check (stock_status in
    ('recepcion','disponible','cuarentena','preparado','despachado','baja')),
  location_id uuid references wms.locations(id), unique (organization_id, lpn),
  check (reserved between 0 and quantity),
  check (reserved = 0 or stock_status in ('disponible','preparado')),
  check (stock_status not in ('despachado','baja') or (quantity = 0 and location_id is null)));
create index on wms.handling_units (lot_id, stock_status);
create index on wms.handling_units (location_id) where location_id is not null;
create table wms.stock_moves (                       -- kardex
  id uuid primary key default uuidv7(), handling_unit_id uuid not null references wms.handling_units(id),
  lot_id uuid not null references wms.lots(id), kind text not null check (kind in
    ('entrada','ubicacion','cambio_estado','preparacion','salida','devolucion','ajuste','division','union')),
  delta numeric(18,4) not null, from_location_id uuid references wms.locations(id), to_location_id uuid references wms.locations(id),
  from_status text, to_status text, source_type text not null, source_id uuid not null, reason text,
  performed_by uuid not null, performed_at timestamptz not null default clock_timestamp(),
  check ((kind in ('entrada','devolucion') and delta > 0) or (kind = 'salida' and delta < 0)
      or (kind in ('ubicacion','cambio_estado','preparacion') and delta = 0) or kind in ('ajuste','division','union')));
create index on wms.stock_moves (handling_unit_id);
create index on wms.stock_moves (lot_id, performed_at);
create table wms.reservations (
  id uuid primary key default uuidv7(), handling_unit_id uuid not null references wms.handling_units(id),
  quantity numeric(18,4) not null check (quantity > 0), source_type text not null, source_id uuid not null,
  status text not null default 'activa' check (status in ('activa','consumida','liberada')), expires_at timestamptz not null);
create table wms.quarantine_cases (
  id uuid primary key default uuidv7(), code text not null, handling_unit_id uuid not null references wms.handling_units(id),
  reason text not null, opened_by uuid not null, resolution text check (resolution in ('liberada','baja','devuelta')),
  resolved_by uuid, resolved_at timestamptz, document_id uuid references docs.documents(id),
  check (resolved_by is null or resolved_by <> opened_by));
create unique index one_open_quarantine on wms.quarantine_cases (handling_unit_id) where resolved_at is null;
create table wms.count_sessions (
  id uuid primary key default uuidv7(), code text not null, warehouse_id uuid not null references wms.warehouses(id),
  kind text not null check (kind in ('ciclico','general','dirigido')), status text not null default 'abierta'
    check (status in ('abierta','en_reconteo','conciliada','cerrada')), scope jsonb not null);
create table wms.count_lines (
  id uuid primary key default uuidv7(), session_id uuid not null references wms.count_sessions(id),
  location_id uuid not null references wms.locations(id), handling_unit_id uuid references wms.handling_units(id),
  system_qty numeric(18,4) not null, first_qty numeric(18,4), first_by uuid, second_qty numeric(18,4), second_by uuid,
  check (second_by is null or second_by <> first_by));
create table wms.adjustments (
  id uuid primary key default uuidv7(), code text not null, handling_unit_id uuid not null references wms.handling_units(id),
  delta numeric(18,4) not null check (delta <> 0), cause text not null check (cause in ('merma','dano','caducidad','error_conteo','hallazgo')),
  count_line_id uuid references wms.count_lines(id), requested_by uuid not null, approved_by uuid,
  status text not null default 'solicitado' check (status in ('solicitado','aprobado','rechazado')),
  document_id uuid references docs.documents(id), check (approved_by is null or approved_by <> requested_by));
create table wms.outbound_orders (
  id uuid primary key default uuidv7(), code text not null, warehouse_id uuid not null references wms.warehouses(id),
  source_type text not null, source_id uuid not null, strategy text not null default 'fifo' check (strategy in ('fifo','fefo','dirigida')),
  status text not null default 'abierta' check (status in ('abierta','en_picking','empacada','pesada','despachada','cancelada')),
  unique (source_type, source_id));
create table wms.pick_tasks (
  id uuid primary key default uuidv7(), outbound_order_id uuid not null references wms.outbound_orders(id),
  reservation_id uuid not null unique references wms.reservations(id), picked_qty numeric(18,4), picked_by uuid, picked_at timestamptz);
create table wms.packing_lists (
  id uuid primary key default uuidv7(), outbound_order_id uuid not null references wms.outbound_orders(id), code text not null,
  packages int not null check (packages > 0), gross_weight_kg numeric(18,4), seal_number text, packed_by uuid not null);
create table wms.weighings (
  id uuid primary key default uuidv7(), outbound_order_id uuid not null references wms.outbound_orders(id),
  gross_kg numeric(18,4) not null, tare_kg numeric(18,4) not null, net_kg numeric(18,4) generated always as (gross_kg - tare_kg) stored,
  instrument text not null, weighed_by uuid not null, check (gross_kg >= tare_kg));

create function wms.check_hu_balance() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_qty numeric; v_sum numeric;
begin
  v_id := case when tg_table_name = 'handling_units' then new.id
               else (to_jsonb(new) ->> 'handling_unit_id')::uuid end;
  select quantity into v_qty from wms.handling_units where id = v_id;
  select coalesce(sum(delta), 0) into v_sum from wms.stock_moves where handling_unit_id = v_id;
  if v_qty is distinct from v_sum then
    raise exception 'HU %: cantidad % distinta del kardex %', v_id, v_qty, v_sum using errcode = '23514';
  end if;
  return null;
end $$;
alter function wms.check_hu_balance() owner to agd_security;
create constraint trigger hu_balance after insert or update of quantity on wms.handling_units
  deferrable initially deferred for each row execute function wms.check_hu_balance();
create constraint trigger move_balance after insert on wms.stock_moves
  deferrable initially deferred for each row execute function wms.check_hu_balance();

select core.register_table(t::regclass, 'propia') from unnest(array['wms.warehouses','wms.zones','wms.locations',
  'wms.count_sessions']) t;
select core.register_table(t::regclass, 'bilateral') from unnest(array['wms.items','wms.receipts','wms.receipt_lines','wms.lots',
  'wms.handling_units','wms.stock_moves','wms.reservations','wms.quarantine_cases','wms.count_lines','wms.adjustments',
  'wms.outbound_orders','wms.pick_tasks','wms.packing_lists','wms.weighings']) t;
select core.make_append_only('wms.stock_moves');
```

## Procesos

### Recepción

1. El AGD abre la recepción a partir de una orden de ingreso autorizada. WMS recibe las líneas y cantidades esperadas.
2. El operario cuenta **sin ver** lo esperado. Anota cantidad, daños y fotografías.
3. Si hay diferencia o daños, otra persona recuenta. Vale el segundo conteo; si no coincide con el primero, ambos figuran en el acta.
4. El AGD confirma. En una sola transacción nacen lotes, HU, movimientos de entrada, custodia y acta.
5. Solo se crean existencias por lo contado. El faltante queda como discrepancia en el AGD.
6. Lo dañado entra directamente en `cuarentena`.

### Reserva y preparación

1. Se seleccionan HU `disponible` del lote pedido, ordenadas por vencimiento (FEFO) o ingreso (FIFO).
2. Se bloquean con `SELECT … FOR UPDATE` por orden de `id`, para evitar interbloqueos.
3. Se crean reservas para la orden de salida. Cuándo caducan lo decide [liberación](08-liberacion.md#vencer-bloquear-y-reanudar); el almacén solo ejecuta `releaseReservations`.
4. El operario verifica cada reserva de la salida leyendo el LPN o SSCC-18 en **Operación WMS → Picking**. La confirmación registra quién escaneó, cuándo y qué etiqueta usó. La tarea indica la cantidad que se debe separar cuando la reserva cubre una parte de la unidad.
5. Despacho confirma peso, vehículo y bultos cuando todas las reservas activas están verificadas. Repetir un escaneo conserva una sola confirmación. Una reserva liberada deja de contar para preparar la orden.

### Conteo y ajuste

1. Se congela la cantidad del sistema al abrir la sesión.
2. Una diferencia obliga a reconteo por otra persona.
3. Si persiste, se solicita un ajuste con causa y evidencia. Lo solicita el supervisor y lo aprueba gerencia u operaciones.

En **Operación WMS**, el conteo cíclico guarda una foto de cantidades y ubicaciones por almacén, zona o ubicación. Los operarios trabajan a ciegas y una discrepancia requiere reconteo de otra persona. Cerrar la sesión conserva el resultado y señala las unidades que cambiaron durante el conteo. El ajuste se solicita desde una diferencia confirmada y vigente, con un acta aprobada. La aprobación independiente actualiza la unidad, la custodia y el kardex en una transacción.

La cuarentena manual se abre desde la unidad, con el motivo y una ubicación de cuarentena opcional. Las reservas afectadas pierden la asignación y el motor vuelve a comprobar las órdenes. Otra persona puede reincorporar la unidad al almacén con un acta de cuarentena aprobada y una ubicación válida.

## Comandos

| Comando                                           | Permiso                  | Reglas                                                     |
| ------------------------------------------------- | ------------------------ | ---------------------------------------------------------- |
| `POST /v1/wms/warehouses`, `/zones`, `/locations` | `wms.layout.manage`      | No se reduce la capacidad por debajo de lo ocupado         |
| `POST /v1/wms/receipts/{id}/count`                | `wms.receipt.count`      | La respuesta no incluye la cantidad esperada               |
| `POST /v1/wms/handling-units/{id}/putaway`        | `wms.stock.move`         | 422 si la zona no admite la clase o excede unidades o peso |
| `POST /v1/wms/handling-units/{id}/split`          | `wms.stock.move`         | La suma de las partes es igual al original                 |
| `POST /v1/wms/handling-units/{id}/sscc`           | `wms.stock.move`         | Asocia un SSCC-18 externo, validado y único por AGD        |
| `POST /v1/wms/handling-units/{id}/quarantine`     | `wms.quarantine.open`    | Libera sus reservas y avisa a las órdenes afectadas        |
| `POST /v1/wms/quarantine-cases/{id}/resolve`      | `wms.quarantine.resolve` | Otra persona y evidencia obligatoria                       |
| `POST /v1/wms/count-sessions`                     | `wms.count.manage`       | Alcance por zona, dueño o selección                        |
| `POST /v1/wms/count-lines/{id}/register`          | `wms.count.execute`      | La segunda cuenta exige otra persona                       |
| `POST /v1/wms/adjustments`                        | `wms.adjustment.request` | Causa y evidencia; no cambia existencias                   |
| `POST /v1/wms/adjustments/{id}/approve`           | `wms.adjustment.approve` | 409 si la HU cambió desde la solicitud                     |
| `GET /v1/agd/picking-orders`                      | `wms.outbound.execute`   | Salidas autorizadas del recinto y progreso                 |
| `GET /v1/agd/release-orders/{id}/picking`         | `wms.outbound.execute`   | Ubicación, lote, etiqueta y cantidad reservada por unidad  |
| `POST /v1/agd/release-orders/{id}/picking`        | `wms.outbound.execute`   | Confirma una unidad mediante LPN o SSCC-18                 |
| `GET /v1/wms/kardex`                              | `wms.stock.read`         | Por dueño, lote, HU y fechas, con saldo acumulado          |

En **Operación de almacén**, el kardex se filtra por depositante, código de lote, LPN y fechas de Caracas. Cada fila muestra el saldo de la unidad después del movimiento, incluyendo los movimientos anteriores al intervalo consultado. El cursor conserva el orden por fecha e identificador.

La división mantiene la unidad original y crea otra con un LPN nuevo. Exige que la unidad esté disponible o en recepción y sin reservas. Conserva el lote, registra las dos variaciones en kardex y verifica la capacidad de la ubicación. Si la unidad tenía peso registrado, se ingresan los pesos medidos de ambas partes.

Las unidades admiten un SSCC-18 ya asignado por un proveedor. El sistema verifica el dígito de control, acepta lecturas con el identificador de aplicación `(00)` y permite buscar por SSCC. La etiqueta de recepción usa GS1-128 para el SSCC y conserva el LPN como referencia interna.

Las operaciones `openReceipt`, `confirmReceipt`, `reserve`, `releaseReservations`, `dispatch` y `returnDispatch` no son rutas HTTP. Las llama `agd-core` o `agd-release` dentro de su transacción.

**Eventos:** `wms.outbound.ready` (empacada y pesada), `wms.stock.quarantined`, `wms.adjustment.approved`, `wms.reservation.expired`, `wms.count.closed`.

## Reglas

1. La suma del kardex es igual a la cantidad de cada HU. Lo garantiza la base de datos.
2. Una HU ocupa como máximo una ubicación.
3. La cuarentena impide reservar, preparar y despachar.
4. Las clases de carga peligrosa, refrigerada y sobredimensionada existen en el catálogo, pero la recepción las rechaza durante el MVP.
5. Una habilitación de recinto vencida impide nuevas entradas, no las salidas.

## Documentos X12

El depositante puede enviar sus órdenes como archivo 943 (ingreso) o 940 (salida). El almacén responde con 944, 945, 856 y 846. Ver [Mensajes electrónicos](13-mensajes.md).

## Pantallas

| Ruta                  | Contenido                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| `/app/wms/supervisor` | Mapa de ocupación, cuarentenas, conteos, ajustes por aprobar y tareas atrasadas                      |
| `/app/wms/operacion`  | Interfaz para móvil: contar, ubicar, mover y preparar; botones grandes y lectura por cámara o lector |
| `/app/depositos`      | El dueño consulta existencias, estado y movimientos de su mercancía                                  |

Etiquetas: código de barras Code 128 con el LPN y texto legible. Se imprimen en PDF desde el navegador.

## Historias

Propuestas a partir de los títulos WMS-INF022 a 034. Se contrastarán con CU-056 a CU-063 al recibir la tesis.

| Código   | Historia                         | Criterio de aceptación                                                   |
| -------- | -------------------------------- | ------------------------------------------------------------------------ |
| P-WMS-01 | Configurar almacén y ubicaciones | El mapa refleja zonas, capacidad y bloqueos                              |
| P-WMS-02 | Contar una recepción a ciegas    | La cantidad esperada no aparece en pantalla ni en la respuesta de la API |
| P-WMS-03 | Etiquetar unidades               | Dos HU no comparten LPN dentro del AGD                                   |
| P-WMS-04 | Ubicar y mover                   | Superar la capacidad se rechaza aunque dos operarios actúen a la vez     |
| P-WMS-05 | Gestionar cuarentena             | Quien la abre no puede liberarla                                         |
| P-WMS-06 | Consultar kardex                 | El saldo final coincide con la suma de movimientos                       |
| P-WMS-07 | Reservar existencias             | Dos reservas simultáneas no toman la misma cantidad                      |
| P-WMS-08 | Hacer conteo y reconteo          | Una diferencia no se cierra con un solo conteo                           |
| P-WMS-09 | Aprobar ajuste                   | Solicitante y aprobador son distintos; crea un movimiento con causa      |
| P-WMS-10 | Preparar, empacar y pesar        | La lista de empaque coincide con lo preparado                            |
| P-WMS-11 | Reponer o reubicar               | El traslado conserva el saldo total                                      |
| P-WMS-12 | Conciliar almacén y custodia     | Cada noche compara con el AGD; una diferencia abre una incidencia        |
