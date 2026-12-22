# Terminal portuaria (TOS)

**Módulo:** `tos` · **Esquema:** `tos` · **Etapa:** E6 · **Épica:** EP-10 · **Fuentes:** RE-001 pp. 28, 56, 66, 79, 91–93, 106, 115

## Propósito y límites

Planifica y registra la operación de la terminal: buques, muelles, equipos, patio y puertas. Entrega contenedores al AGD con una transferencia que ambas partes concilian.

Las conexiones con básculas, grúas y lectores quedan pendientes. BAPLIE es una referencia de diseño. El registro de contenedores refrigerados queda fuera del MVP.

Solo opera en recintos de tipo terminal con habilitación vigente.

### Mensajes con la naviera

La naviera anuncia cada escala y entrega sus listas de contenedores. La terminal las acepta en **Plan** y devuelve lo que ocurrió. El detalle está en [Mensajes electrónicos](13-mensajes.md).

1. Aceptar el aviso CALINF crea la escala. Una escala no se escribe a mano.
2. Aceptar una lista COPRAR crea la versión del plan de estiba, que otra persona aprueba.
3. No se descarga ni se carga un contenedor que no esté en la lista.
4. Al terminar la operación sale el COARRI, con los contenedores movidos y los que faltaron.
5. Cada retiro o entrega completado en la puerta emite un CODECO.
6. Para retirar un contenedor hace falta el levante de la aduana o la solicitud de un almacén autorizado.

La transferencia al AGD conserva la referencia del COARRI y del CODECO. El AGD cuenta los bultos y registra el precinto que observa. Una diferencia abre una discrepancia, y el acta firmada traspasa la custodia.

## Proceso

```mermaid
flowchart LR
  E[Escala anunciada] --> M[Plan de atraque]
  M --> T[Equipos y trabajos]
  T --> D[Descarga]
  D --> P[Posición en patio]
  P --> C[Cita de camión]
  C --> I[Gate-in del camión]
  I --> R{Restricciones}
  R -->|libre| O[Pesaje, EIR y gate-out]
  R -->|bloqueado| P
  O --> X[Transferencia al AGD]
  X --> N[Recepción y conciliación]
```

## Estados

| Entidad       | Transición                                                                       | Condición                                           |
| ------------- | -------------------------------------------------------------------------------- | --------------------------------------------------- |
| Escala        | `anunciada` → `planificada` → `atracada` → `operando` → `finalizada` → `zarpada` | Plan de atraque aprobado antes de atracar           |
| Trabajo       | `programado` → `en_curso` → `terminado`                                          | Operador con competencia vigente y equipo operativo |
| Contenedor    | `anunciado` → `a_bordo` → `en_patio` → `en_transferencia` → `entregado`          | Cada cambio tiene un evento                         |
| Cita          | `solicitada` → `confirmada` → `atendida`; o `vencida`, `cancelada`               | Cupo disponible en la franja                        |
| Transferencia | `preparada` → `en_transito` → `recibida` → `conciliada`; o `con_discrepancia`    | Salida de la terminal y recepción en el AGD         |

## Modelo de datos

```sql
create table tos.terminals (
  id uuid primary key default uuidv7(), recinto_id uuid not null unique references core.recintos(id), name text not null, teu_capacity int not null);
create table tos.berths (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), code text not null,
  length_m numeric(8,2) not null, draft_m numeric(6,2) not null, active boolean not null default true, unique (terminal_id, code));
create table tos.vessels (
  id uuid primary key default uuidv7(), imo_number char(7) unique check (imo_number ~ '^[0-9]{7}$'), name text not null, flag char(2) not null,
  length_m numeric(8,2) not null, draft_m numeric(6,2) not null);
create table tos.vessel_calls (
  id uuid primary key default uuidv7(), code text not null, terminal_id uuid not null references tos.terminals(id), vessel_id uuid not null references tos.vessels(id),
  voyage text not null, eta timestamptz not null, etd timestamptz not null, ata timestamptz, atd timestamptz,
  status text not null default 'anunciada' check (status in ('anunciada','planificada','atracada','operando','finalizada','zarpada','cancelada')),
  check (etd > eta));
create table tos.berth_plans (
  id uuid primary key default uuidv7(), vessel_call_id uuid not null references tos.vessel_calls(id), berth_id uuid not null references tos.berths(id),
  version_no int not null, period tstzrange not null, status text not null default 'propuesto' check (status in ('propuesto','aprobado','reemplazado')),
  approved_by uuid, unique (vessel_call_id, version_no),
  exclude using gist (berth_id with =, period with &&) where (status = 'aprobado'));
create table tos.equipment (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), code text not null, kind text not null
    check (kind in ('grua_muelle','grua_patio','reach_stacker','tractor','bascula')), max_load_kg numeric(18,4),
  status text not null default 'operativo' check (status in ('operativo','mantenimiento','fuera_servicio')), unique (terminal_id, code));
create table tos.equipment_inspections (
  id uuid primary key default uuidv7(), equipment_id uuid not null references tos.equipment(id), result text not null check (result in ('apto','no_apto')),
  findings text, inspected_by uuid not null, inspected_at timestamptz not null, valid_until timestamptz not null, document_id uuid references docs.documents(id));
create table tos.equipment_jobs (
  id uuid primary key default uuidv7(), vessel_call_id uuid references tos.vessel_calls(id), equipment_id uuid not null references tos.equipment(id),
  operator_id uuid not null references core.users(id), period tstzrange not null, kind text not null,
  status text not null default 'programado' check (status in ('programado','en_curso','terminado','cancelado')),
  exclude using gist (equipment_id with =, period with &&) where (status <> 'cancelado'),
  exclude using gist (operator_id with =, period with &&) where (status <> 'cancelado'));
create table tos.stowage_plans (
  id uuid primary key default uuidv7(), vessel_call_id uuid not null references tos.vessel_calls(id), version_no int not null, positions jsonb not null,
  document_id uuid references docs.documents(id), approved_by uuid, unique (vessel_call_id, version_no));

create table tos.containers (
  id uuid primary key default uuidv7(), number text not null check (number ~ '^[A-Z]{3}[UJZ][0-9]{7}$'), iso_type char(4) not null,
  teu numeric(4,2) not null, tare_kg numeric(18,4), max_gross_kg numeric(18,4), shipping_line text);
create table tos.container_visits (                  -- un paso del contenedor por la terminal
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), container_id uuid not null references tos.containers(id),
  inbound_call_id uuid references tos.vessel_calls(id), seal_number text, gross_weight_kg numeric(18,4), bl_number text,
  status text not null default 'anunciado' check (status in ('anunciado','a_bordo','en_patio','en_transferencia','entregado')),
  condition text not null default 'bueno' check (condition in ('bueno','danado')), entered_at timestamptz, left_at timestamptz);
create unique index one_open_visit on tos.container_visits (container_id) where left_at is null;
create table tos.cargo_operations (                  -- carga y descarga
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), job_id uuid references tos.equipment_jobs(id),
  kind text not null check (kind in ('descarga','carga','remocion')), performed_by uuid not null, performed_at timestamptz not null, remarks text);
create unique index one_discharge on tos.cargo_operations (visit_id, kind) where kind in ('descarga','carga');
create table tos.yard_blocks (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), code text not null,
  allowed_cargo_classes text[] not null default '{general}', unique (terminal_id, code));
create table tos.yard_slots (
  id uuid primary key default uuidv7(), block_id uuid not null references tos.yard_blocks(id), bay int not null, row_no int not null, tier int not null,
  max_teu numeric(4,2) not null, blocked_reason text, unique (block_id, bay, row_no, tier));
create table tos.yard_placements (
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), slot_id uuid not null references tos.yard_slots(id),
  period tstzrange not null, kind text not null check (kind in ('reserva','ocupacion')), placed_by uuid not null,
  exclude using gist (slot_id with =, period with &&), exclude using gist (visit_id with =, period with &&) where (kind = 'ocupacion'));

create table tos.gate_windows (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), period tstzrange not null,
  capacity int not null check (capacity >= 0), booked int not null default 0, check (booked between 0 and capacity),
  exclude using gist (terminal_id with =, period with &&));
create table tos.gate_appointments (                 -- contraparte = transportista
  id uuid primary key default uuidv7(), code text not null, window_id uuid not null references tos.gate_windows(id), visit_id uuid references tos.container_visits(id),
  purpose text not null check (purpose in ('retiro','entrega')), vehicle_plate text not null, driver_name text not null, driver_national_id text not null,
  status text not null default 'solicitada' check (status in ('solicitada','confirmada','atendida','vencida','cancelada')));
create table tos.gate_events (
  id uuid primary key default uuidv7(), terminal_id uuid not null references tos.terminals(id), appointment_id uuid references tos.gate_appointments(id),
  visit_id uuid references tos.container_visits(id), kind text not null check (kind in ('gate_in','gate_out','rechazo')), vehicle_plate text not null,
  driver_national_id text not null, seal_number text, reason text, recorded_by uuid not null, occurred_at timestamptz not null,
  check (kind <> 'rechazo' or reason is not null));
create table tos.weighings (
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), gross_kg numeric(18,4) not null, tare_kg numeric(18,4) not null,
  equipment_id uuid references tos.equipment(id), weighed_by uuid not null, weighed_at timestamptz not null, check (gross_kg >= tare_kg));
create table tos.eir_records (                       -- acta de intercambio del equipo
  id uuid primary key default uuidv7(), code text not null, visit_id uuid not null references tos.container_visits(id), gate_event_id uuid references tos.gate_events(id),
  direction text not null check (direction in ('entrada','salida')), condition text not null check (condition in ('bueno','danado')), damages jsonb not null default '[]',
  seal_number text, inspected_by uuid not null, carrier_representative text not null, document_id uuid references docs.documents(id));
create table tos.container_holds (
  id uuid primary key default uuidv7(), visit_id uuid not null references tos.container_visits(id), origin text not null
    check (origin in ('aduana','seguridad','hse','comercial')), reason text not null, document_id uuid references docs.documents(id), placed_by uuid not null,
  lifted_by uuid, lifted_at timestamptz, check (lifted_by is null or lifted_by <> placed_by));
create table tos.transfer_orders (                   -- organización = terminal; contraparte = AGD receptor
  id uuid primary key default uuidv7(), code text not null, visit_id uuid not null references tos.container_visits(id), gate_event_id uuid references tos.gate_events(id),
  carrier_org_id uuid references core.organizations(id), expected_packages numeric(18,4) not null, seal_number text not null,
  status text not null default 'preparada' check (status in ('preparada','en_transito','recibida','conciliada','con_discrepancia')),
  departed_at timestamptz, received_at timestamptz, received_packages numeric(18,4), received_seal text, inbound_order_id uuid references agd.inbound_orders(id),
  check (status not in ('recibida','conciliada','con_discrepancia') or received_packages is not null));

select core.register_table('tos.vessels', 'catalogo');
select core.register_table(t::regclass, 'propia') from unnest(array['tos.terminals','tos.berths','tos.vessel_calls','tos.berth_plans','tos.equipment',
  'tos.equipment_inspections','tos.equipment_jobs','tos.stowage_plans','tos.containers','tos.yard_blocks','tos.yard_slots','tos.yard_placements']) t;
select core.register_table('tos.gate_windows', 'publicable');
select core.register_table(t::regclass, 'bilateral') from unnest(array['tos.container_visits','tos.cargo_operations','tos.gate_appointments',
  'tos.gate_events','tos.weighings','tos.eir_records','tos.container_holds','tos.transfer_orders']) t;
```

Las restricciones `exclude` impiden, en la propia base de datos, dos buques en el mismo muelle, dos contenedores en la misma posición y un operador en dos trabajos a la vez.

## Reglas

1. El número de contenedor se valida con el dígito de control de la norma ISO 6346, en `domain/`.
2. Un buque cabe en un muelle si su eslora y su calado no superan los del muelle.
3. No se coloca un contenedor en el nivel 2 sin uno debajo, ni se retira uno que tenga otro encima. Se registra una remoción.
4. Una cita reserva turno; no autoriza la salida.
5. El gate-out comprueba cita, conductor, placa, precinto, retenciones y EIR dentro de una transacción.
6. TEU mide capacidad. Nunca se suma con bultos ni con contenedores.
7. Un precinto distinto al recibir abre una discrepancia aunque la cantidad coincida.

## Transferencia entre terminal y AGD

1. La terminal crea la orden y registra la salida.
2. El evento `tos.transfer.departed` prepara la orden de ingreso en el AGD, o la vincula si ya existe.
3. El AGD recibe y cuenta. `agd.reception.confirmed` completa la orden.
4. Si cantidad y precinto coinciden, queda `conciliada`. Si no, `con_discrepancia`, con responsable `por_determinar`.

La responsabilidad de custodia cambia con la firma del acta de recepción, no con el gate-out.

## Comandos

| Comando                                        | Permiso             | Reglas                                                      |
| ---------------------------------------------- | ------------------- | ----------------------------------------------------------- |
| `POST /v1/tos/vessel-calls`                    | `tos.call.manage`   | Cambiar ETA invalida el plan y avisa                        |
| `POST /v1/tos/vessel-calls/{id}/berth-plans`   | `tos.berth.plan`    | Versión nueva; 409 con el buque en conflicto                |
| `POST /v1/tos/berth-plans/{id}/approve`        | `tos.berth.approve` | Otra persona distinta de quien planificó                    |
| `POST /v1/tos/equipment-jobs`                  | `tos.job.manage`    | 422 `COMPETENCY_REQUIRED` o `EQUIPMENT_UNAVAILABLE`         |
| `POST /v1/tos/container-visits/{id}/discharge` | `tos.cargo.operate` | Una sola descarga por visita                                |
| `POST /v1/tos/container-visits/{id}/place`     | `tos.yard.operate`  | Posición libre, apta y con apoyo                            |
| `POST /v1/tos/gate-appointments`               | `tos.gate.book`     | Descuenta cupo de forma segura ante solicitudes simultáneas |
| `POST /v1/tos/gate/in`, `/out`                 | `tos.gate.operate`  | El rechazo también se registra, con motivo                  |
| `POST /v1/tos/container-visits/{id}/holds`     | `tos.hold.place`    | Efecto inmediato                                            |
| `POST /v1/tos/transfer-orders/{id}/depart`     | `tos.gate.operate`  | Exige gate-out                                              |

**Emite:** `tos.transfer.departed`, `tos.transfer.reconciled`, `tos.service.completed`, `tos.hold.placed`.
**Escucha:** `agd.reception.confirmed`, `lms.competency.revoked`.

## Pantallas

| Ruta              | Contenido                                                            |
| ----------------- | -------------------------------------------------------------------- |
| `/app/tos/plan`   | Agenda de escalas, diagrama de muelles, equipos y conflictos         |
| `/app/tos/patio`  | Mapa de bloques, detalle de posición, movimientos y ocupación en TEU |
| `/app/tos/gate`   | Citas del turno, verificación, pesaje, EIR y rechazos                |
| `/app/transporte` | Transportista: reservar cita, viajes, documentos y entregas          |

## Historias

| Código   | Historia                                     | Criterio de aceptación                                                      |
| -------- | -------------------------------------------- | --------------------------------------------------------------------------- |
| CU-049   | Registrar escala                             | Cambiar la ETA avisa a los planes afectados                                 |
| CU-050   | Asignar muelle y equipos                     | Dos planes aprobados no pueden solaparse                                    |
| CU-051   | Registrar carga y descarga                   | Repetir la confirmación no crea dos descargas                               |
| CU-052   | Gestionar patio                              | Dos contenedores no ocupan la misma posición ni con solicitudes simultáneas |
| CU-053   | Programar cita de camión                     | Con cupo 1, dos solicitudes simultáneas confirman una                       |
| CU-054   | Registrar entrada y salida por puerta        | Con una retención activa no hay gate-out                                    |
| CU-055   | Conciliar transferencia entre terminal y AGD | 100 enviados y 98 recibidos generan una discrepancia de 2                   |
| P-TOS-01 | Inspeccionar equipos                         | Un equipo no apto o con inspección vencida no admite trabajos               |
| P-TOS-02 | Versionar el plan de estiba                  | La versión aprobada no se modifica                                          |
| P-TOS-03 | Pesar contenedor                             | Conserva bruto, tara, equipo y operador                                     |
| P-TOS-04 | Gestionar retenciones de contenedor          | Quien retiene no levanta                                                    |
