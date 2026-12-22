# Aduana documental (SIDUNEA interno)

**Módulo:** `customs` · **Esquema:** `customs` · **Etapa:** E4 · **Épica:** EP-12 · **Fuentes:** RE-001 pp. 59, 69, 82, 98–99, 109, 120–136; RE-002 pp. 37–41; GOB p. 3

> **Actualizado.** El manifiesto, la DAI, la DUA, el cálculo de tributos, los canales, el pago y el pase de salida se describen en [Motor aduanero interno](06a-motor-aduanero.md). Ese documento manda donde haya diferencias.

## Propósito y límites

Reúne en un expediente los documentos, estados y revisiones aduaneras de una operación, para que el AGD sepa si puede entregar la mercancía.

**No es SIDUNEA.** No se conecta con ningún organismo. Las declaraciones que registra son control interno, sin validez oficial. El canal lo asigna la matriz de riesgo interna. El levante manual se eliminó: lo reemplaza el pase de salida interno. Todo dato oficial se transcribe desde un documento aportado y lo revisa otra persona. Las pantallas de declaración y tributos muestran de forma fija «Control interno, sin validez oficial».

## Participantes

| Actor                   | Relación con el expediente                                               |
| ----------------------- | ------------------------------------------------------------------------ |
| AGD                     | Dueño del registro (`organization_id`)                                   |
| Importador o exportador | Contraparte (`counterparty_org_id`)                                      |
| Agente aduanal          | Accede por concesión, que nace de un **mandato** aprobado y vence con él |
| Coordinador aduanero    | Empleado del AGD; revisa y valida                                        |
| Revisor documental      | Persona distinta de quien carga                                          |

**Documentos del expediente.** Al cargarse, toman la organización y la contraparte del expediente, aunque los suba el agente. El agente recibe una concesión sobre cada documento que carga o que se vincula al expediente. Así los tres participantes ven lo mismo y nadie ve otros expedientes.

## Estados del expediente

| Transición                   | Quién                 | Condición                                                                      |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------ |
| `no_iniciado` → `en_tramite` | Agente o AGD          | Mandato vigente y régimen seleccionado; crea la lista de requisitos            |
| `en_tramite` → `observado`   | Coordinador           | Documento observado, discrepancia abierta o retención activa                   |
| `observado` → `en_tramite`   | Coordinador           | Todas las observaciones resueltas                                              |
| `en_tramite` → `aprobado`    | Coordinador           | Requisitos críticos aprobados y evidencia de levante revisada                  |
| `aprobado` → `observado`     | Sistema o coordinador | Evidencia vencida o revocada, o retención nueva. Reevalúa las salidas abiertas |
| `aprobado` → `cerrado`       | Coordinador           | Mercancía entregada y conciliada                                               |

**El estado del expediente informa; no decide una salida.** Deciden las condiciones de cada custodia. Un expediente puede estar `observado` por 2 bultos faltantes y aun así entregar los 60 de otro HBL cuyo levante está conforme.

`aprobado` significa «revisión interna conforme». En pantalla se lee así para no sugerir una decisión oficial.

## Las siete fases

| Fase                      | Registro interno                            | Módulo oficial de referencia |
| ------------------------- | ------------------------------------------- | ---------------------------- |
| 1. Pre-arribo             | Manifiesto, MBL, HBL y aviso                | MODCAR, MODBRK               |
| 2. Arribo                 | Recepción, localización y discrepancias     | Interno: TOS, AGD y WMS      |
| 3. Declaración            | Borrador referencial y acuse aportado       | MODBRK                       |
| 4. Selectividad           | Canal interno por matriz de riesgo          | MODSEL                       |
| 5. Reconocimiento y pago  | Actas, permisos, liquidación y comprobantes | MODCBR                       |
| 6. Liberación y egreso    | Evidencia de levante y salida               | Interno                      |
| 7. Tránsito y exportación | Régimen, garantías y plazos                 | MODTRB                       |

## Modelo de datos

```sql
create table customs.catalog_versions (              -- arancel, países, regímenes, recaudos
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), catalog text not null,
  version_no int not null, source text not null, valid_from date not null, valid_until date, approved_by uuid, entries jsonb not null,
  unique (organization_id, catalog, version_no));
create table customs.regime_rule_versions (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  regime_code text not null, name text not null, version_no int not null,
  direction text not null check (direction in ('importacion','exportacion','transito','suspensivo')), legal_source text not null,
  valid_from date not null, valid_until date, status text not null default 'borrador' check (status in ('borrador','vigente','reemplazada')),
  drafted_by uuid not null, approved_by uuid, unique (organization_id, regime_code, version_no),
  check (approved_by <> drafted_by), check (status = 'borrador' or approved_by is not null));
create table customs.regime_requirements (
  id uuid primary key default uuidv7(), regime_rule_id uuid not null references customs.regime_rule_versions(id),
  document_type_code text not null references docs.document_types(code), is_critical boolean not null,
  needed_for text not null check (needed_for in ('declaracion','liberacion','cierre')), condition jsonb,
  unique (regime_rule_id, document_type_code, needed_for));
create table customs.permit_requirements (           -- requisitos por mercancía
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id),
  code text not null, version_no int not null, tariff_prefix text not null,
  regime_code text, document_type_code text not null references docs.document_types(code), legal_source text not null,
  valid_from date not null, valid_until date, approved_by uuid, unique (organization_id, code, version_no));

create table customs.mandates (                      -- organization_id = AGD; contraparte = importador
  id uuid primary key default uuidv7(),
  agent_org_id uuid not null references core.organizations(id), agent_license text not null, powers text[] not null,
  document_id uuid not null references docs.documents(id), valid_from date not null, valid_until date not null,
  status text not null default 'pendiente' check (status in ('pendiente','vigente','vencido','revocado')), reviewed_by uuid);

create table customs.customs_cases (
  id uuid primary key default uuidv7(), organization_id uuid not null references core.organizations(id), code text not null,
  recinto_id uuid not null references core.recintos(id), agent_org_id uuid references core.organizations(id),
  mandate_id uuid references customs.mandates(id), regime_rule_id uuid references customs.regime_rule_versions(id),
  contract_id uuid references agd.deposit_contracts(id), phase smallint not null default 1 check (phase between 1 and 7),
  status text not null default 'no_iniciado' check (status in ('no_iniciado','en_tramite','observado','aprobado','cerrado')),
  closed_at timestamptz, unique (organization_id, code));
create table customs.case_requirements (             -- lista concreta del expediente
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  document_type_code text not null references docs.document_types(code), origin text not null check (origin in ('regimen','permiso','manual')),
  is_critical boolean not null, needed_for text not null, document_id uuid references docs.documents(id),
  status text not null default 'pendiente' check (status in ('pendiente','cargado','conforme','observado','vencido','no_aplica')),
  waiver_reason text, waiver_requested_by uuid, waived_by uuid, check (waived_by <> waiver_requested_by),
  check (status <> 'no_aplica' or num_nulls(waiver_reason, waiver_requested_by, waived_by) = 0),
  unique (case_id, document_type_code, needed_for));

create table customs.manifests (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), number text not null, version_no int not null,
  voyage text not null, issued_on date not null, carrier_name text not null, vessel_name text not null, flag char(2) not null,
  master_name text, port_of_origin char(5) not null, port_of_destination char(5) not null, eta timestamptz, etd timestamptz,
  declared_packages numeric(18,4) not null, gross_weight_kg numeric(18,4) not null, document_id uuid references docs.documents(id),
  remarks text, review_status text not null default 'recibido', unique (case_id, number, version_no));
create table customs.bills_of_lading (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  manifest_id uuid references customs.manifests(id), kind text not null check (kind in ('MBL','HBL')), number text not null, version_no int not null,
  parent_id uuid references customs.bills_of_lading(id), issuer_name text not null, issued_on date not null,
  shipper_party_id uuid references core.parties(id), consignee_party_id uuid references core.parties(id),
  port_of_loading char(5) not null, port_of_discharge char(5) not null, goods_description text not null,
  packages numeric(18,4) not null check (packages > 0), uom_code text not null references core.uom(code),
  gross_weight_kg numeric(18,4) not null check (gross_weight_kg > 0), document_id uuid references docs.documents(id),
  review_status text not null default 'recibido', unique (case_id, kind, number, version_no), unique (id, case_id),
  check (kind = 'HBL' or parent_id is null));
create table customs.custody_dossiers (              -- qué respaldo aduanero cubre cada custodia
  id uuid primary key default uuidv7(), custody_id uuid not null references agd.custody_records(id), version_no int not null,
  kind text not null check (kind in ('expediente','no_sujeta')), case_id uuid references customs.customs_cases(id), bl_id uuid,
  justification text, document_id uuid references docs.documents(id), proposed_by uuid not null, reviewed_by uuid, reviewed_at timestamptz,
  status text not null default 'propuesto' check (status in ('propuesto','vigente','rechazado','reemplazado')),
  foreign key (bl_id, case_id) references customs.bills_of_lading (id, case_id), unique (custody_id, version_no),
  check (kind <> 'expediente' or (case_id is not null and bl_id is not null)),
  check (kind <> 'no_sujeta' or (case_id is null and bl_id is null and justification is not null and document_id is not null)),
  check (reviewed_by is null or reviewed_by <> proposed_by), check (status not in ('vigente','rechazado') or reviewed_by is not null));
create unique index one_live_dossier on customs.custody_dossiers (custody_id) where status = 'vigente';
create table customs.bl_containers (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  bl_id uuid not null references customs.bills_of_lading(id),
  container_number text not null check (container_number ~ '^[A-Z]{3}[UJZ][0-9]{7}$'),
  seal_number text, packages numeric(18,4) not null, unique (bl_id, container_number));

create table customs.customs_declaration_refs (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), code text not null, version_no int not null default 1,
  invoice_number text, origin_country char(2), provenance_country char(2), currency text not null references core.currencies(code),
  fob numeric(18,2) not null default 0, freight numeric(18,2) not null default 0, insurance numeric(18,2) not null default 0,
  cif numeric(18,2) generated always as (fob + freight + insurance) stored, catalog_version_id uuid references customs.catalog_versions(id),
  official_number text, official_document_id uuid references docs.documents(id),
  status text not null default 'borrador' check (status in ('borrador','en_revision','revisado_interno','observado','reemplazado')),
  prepared_by uuid not null, reviewed_by uuid, check (reviewed_by is null or reviewed_by <> prepared_by),
  check (official_number is null or official_document_id is not null));
create table customs.declaration_lines (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  declaration_id uuid not null references customs.customs_declaration_refs(id), line_no int not null,
  description text not null, quantity numeric(18,4) not null, uom_code text not null references core.uom(code), weight_kg numeric(18,4) not null,
  tariff_code text, tariff_proposed_by uuid, tariff_reviewed_by uuid,        -- nunca la propone el sistema
  fob numeric(18,2) not null, freight numeric(18,2) not null, insurance numeric(18,2) not null, unique (declaration_id, line_no));

create table customs.official_status_events (        -- hechos comunicados por la autoridad
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  kind text not null check (kind in ('acuse','canal','reconocimiento','liquidacion','levante','retencion','levantamiento_retencion','otro')),
  channel text check (channel in ('verde','azul','amarillo','rojo')), official_reference text not null,
  occurred_at timestamptz not null, document_id uuid not null references docs.documents(id),
  recorded_by uuid not null, reviewed_by uuid, reviewed_at timestamptz,
  check ((kind = 'canal') = (channel is not null)), check (reviewed_by is null or reviewed_by <> recorded_by));
create table customs.clearance_evidence (            -- alcance de un levante aportado
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  status_event_id uuid not null references customs.official_status_events(id), bl_id uuid references customs.bills_of_lading(id),
  quantity numeric(18,4) not null check (quantity > 0), uom_code text not null references core.uom(code),
  valid_until timestamptz, status text not null default 'pendiente' check (status in ('pendiente','vigente','vencida','revocada')), reason text);
create table customs.clearance_usages (              -- qué parte de un levante consumió cada entrega
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id),
  clearance_id uuid not null references customs.clearance_evidence(id), release_line_id uuid not null,
  quantity numeric(18,4) not null check (quantity > 0), reversed_at timestamptz, unique (clearance_id, release_line_id));
create table customs.customs_holds (                 -- sobre un expediente o directamente sobre una custodia
  id uuid primary key default uuidv7(), case_id uuid references customs.customs_cases(id), custody_id uuid references agd.custody_records(id),
  origin text not null check (origin in ('oficial','interna','juridica')), reason text not null, quantity numeric(18,4),
  document_id uuid references docs.documents(id), placed_by uuid not null, placed_at timestamptz not null default now(),
  lifted_by uuid, lifted_at timestamptz, lift_document_id uuid references docs.documents(id),
  check (lifted_at is null or (lifted_by is not null and lifted_by <> placed_by)),
  check (origin <> 'oficial' or document_id is not null),
  check (num_nonnulls(case_id, custody_id) = 1),
  check (lifted_at is null or origin <> 'oficial' or lift_document_id is not null));
create index on customs.customs_holds (case_id) where lifted_at is null;
create index on customs.customs_holds (custody_id) where lifted_at is null;
create table customs.customs_review_tasks (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), entity_type text not null, entity_id uuid not null,
  assigned_to uuid references core.users(id), due_at timestamptz, status text not null default 'pendiente'
    check (status in ('pendiente','conforme','observada')), comment text, completed_by uuid, completed_at timestamptz);
create table customs.case_discrepancies (
  id uuid primary key default uuidv7(), case_id uuid not null references customs.customs_cases(id), kind text not null
    check (kind in ('mbl_hbl','manifiesto_bl','bl_recepcion','peso','valor','identidad')), expected text not null, found text not null,
  status text not null default 'abierta' check (status in ('abierta','conciliada','aceptada')), resolution text, resolved_by uuid);

select core.register_table(t::regclass, 'publicable') from unnest(array['customs.catalog_versions','customs.regime_rule_versions',
  'customs.regime_requirements','customs.permit_requirements']) t;
select core.register_table('customs.mandates', 'delegada', 'mandate', 'id');
select core.register_table('customs.customs_cases', 'delegada', 'customs_case', 'id');
select core.register_table(t::regclass, 'delegada', 'customs_case', 'case_id') from unnest(array['customs.case_requirements',
  'customs.manifests','customs.bills_of_lading','customs.bl_containers','customs.customs_declaration_refs','customs.declaration_lines',
  'customs.official_status_events','customs.clearance_evidence','customs.clearance_usages','customs.custody_dossiers','customs.customs_holds','customs.customs_review_tasks','customs.case_discrepancies']) t;
```

## Vínculo entre la mercancía y su expediente

Un levante solo sirve para la carga que ampara. `custody_dossiers` une cada custodia con **un** HBL de **un** expediente, y otra persona lo revisa. La orden de salida no elige expediente: lo obtiene de la custodia.

- Al recibir `agd.reception.confirmed`, el sistema propone el vínculo si la referencia de BL de la línea de ingreso coincide con un HBL del mismo depositante. Nunca lo aprueba solo.
- Si la mercancía no está sujeta a control aduanero, se declara `no_sujeta` con justificación, documento y revisión.
- Sin vínculo vigente, las condiciones C, P y V quedan en `desconocido` y la salida no avanza.
- Cambiar un vínculo crea una versión nueva, bloquea expediente y custodia en ese orden, y devuelve a evaluación las órdenes abiertas.

**Saldo de un levante.** Cada entrega anota en `clearance_usages` qué levante consumió y cuánto. Disponible = cantidad del levante − consumos no revertidos, sin importar a qué HBL esté vinculada hoy la custodia. Se suma solo en la misma unidad; si el levante viene en cajas y la custodia en pallets, C queda en `desconocido` hasta que se registre un levante con la unidad de la custodia o se corrija el vínculo.

Una retención puede recaer sobre el expediente o sobre una custodia concreta. Así también puede retenerse mercancía sin expediente.

Cada AGD mantiene y aprueba sus propias reglas, porque responde por ellas. Al aprobarlas pasan a ser visibles para los demás, de modo que el importador y el agente ven qué norma se les aplicó.

## Cómo se arma la lista de requisitos

1. El régimen elegido aporta los documentos de `regime_requirements`.
2. Cada partida con código arancelario aporta los permisos cuyo prefijo coincide.
3. El coordinador puede agregar uno a mano. Marcar «no aplica» lo pide una persona con justificación y lo aprueba otra.
4. El expediente guarda la versión de las reglas que usó. Publicar reglas nuevas no cambia expedientes abiertos; avisa al coordinador para que decida.

## Conciliaciones

| Comparación            | Regla                                        | Si no cuadra                                          |
| ---------------------- | -------------------------------------------- | ----------------------------------------------------- |
| MBL frente a HBL       | Bultos del MBL = suma de sus HBL vigentes    | Discrepancia `mbl_hbl`; el expediente queda observado |
| Manifiesto frente a BL | Bultos y peso del manifiesto = suma de MBL   | Discrepancia `manifiesto_bl`                          |
| BL frente a recepción  | Cantidad del HBL = contado en el AGD         | Discrepancia `bl_recepcion`; no impide la custodia    |
| Declaración            | Suma de partidas = total FOB, flete y seguro | 422; no se puede enviar a revisión                    |

Nunca se suman MBL y HBL: 100 + 60 + 40 no son 200 bultos. TEU y bultos tampoco se suman.

## Comandos

| Comando                                                       | Permiso                                    | Reglas                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `POST /v1/customs/mandates`                                   | `customs.mandate.create`                   | Lo crea el importador: agente, AGD, facultades, vigencia y documento                                           |
| `POST /v1/customs/mandates/{id}/review`                       | `customs.mandate.review`                   | Al aprobar crea la concesión de acceso                                                                         |
| `POST /v1/customs/cases`                                      | `customs.case.create`                      | El agente necesita mandato vigente con esa facultad. Se crea en el contexto del AGD y concede acceso al agente |
| `POST /v1/customs/cases/{id}/manifests`                       | `customs.case.edit`                        | 18 campos de la ficha AGD-SID-DOC-INF-003                                                                      |
| `POST /v1/customs/cases/{id}/bills-of-lading`                 | `customs.case.edit`                        | 17 campos de la ficha 004; rechaza ciclos y duplicados                                                         |
| `POST /v1/customs/cases/{id}/declarations`                    | `customs.case.edit`                        | Crear una versión nueva después de la revisión                                                                 |
| `POST /v1/customs/declarations/{id}/submit`, `/review`        | `customs.case.edit`, `customs.case.review` | Preparador y revisor distintos                                                                                 |
| `POST /v1/customs/cases/{id}/official-events`                 | `customs.evidence.record`                  | Documento obligatorio                                                                                          |
| `POST /v1/customs/official-events/{id}/review`                | `customs.case.review`                      | Un levante aprobado activa su alcance por cantidad                                                             |
| `GET /v1/customs/cases/{id}/custody-candidates`               | `customs.case.edit`                        | Custodias de ese contrato sin vínculo: código, BL, descripción y cantidad                                      |
| `POST /v1/customs/custody-dossiers`                           | `customs.case.edit`                        | Custodia del mismo depositante y AGD que el expediente                                                         |
| `POST /v1/customs/custody-dossiers/{id}/review`               | `customs.case.review`                      | Otra persona; reemplaza el vínculo anterior                                                                    |
| `POST /v1/customs/holds`                                      | `customs.hold.place`                       | `caseId` o `custodyId`; efecto inmediato; bloquea esa fila mientras se registra                                |
| `POST /v1/customs/holds/{id}/lift`                            | `customs.hold.lift`                        | Otra persona; documento si es oficial                                                                          |
| `POST /v1/customs/requirements/{id}/waiver`                   | `customs.case.edit`                        | Pide «no aplica», con justificación                                                                            |
| `POST /v1/customs/requirements/{id}/waiver/approve`           | `customs.case.review`                      | Otra persona; el requisito pasa a `no_aplica`                                                                  |
| `POST /v1/customs/regimes`, `/v1/customs/permit-requirements` | `customs.catalog.manage`                   | Versión nueva en borrador, con fuente legal                                                                    |
| `POST /v1/customs/regimes/{id}/approve`                       | `customs.catalog.manage`                   | Otra persona; al aprobarla es visible para todos                                                               |
| `POST /v1/customs/cases/{id}/approve`                         | `customs.case.review`                      | 422 con la lista de lo que falta                                                                               |

**Emite:** `customs.case.opened`, `customs.evidence.reviewed`, `customs.hold.placed`, `customs.hold.lifted`, `customs.case.observed`.
**Operaciones para `agd-release`**, sin ruta HTTP: `consumeClearance` y `revertClearance`.
**Escucha:** `agd.reception.confirmed` (concilia), `docs.evidence.expired` y `docs.evidence.revoked` (devuelven el expediente a observado).

## Lo que aporta a la liberación

| Condición     | Se cumple cuando                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C. Aduanera   | El vínculo de cada custodia está vigente y el saldo del levante de su HBL cubre la cantidad, en la misma unidad. Custodia `no_sujeta`: `no_aplica`, y cita la declaración |
| P. Permisos   | Todo permiso o licencia exigido a la mercancía está conforme y vigente. Custodia `no_sujeta`: `no_aplica`                                                                 |
| J. Jurídica   | Ninguna retención activa afecta al expediente ni a la custodia. Títulos añade la parte de prendas                                                                         |
| V. Evidencias | Todos los requisitos críticos de `liberacion` están conformes. Custodia `no_sujeta`: está conforme y vigente el documento de esa declaración                              |
| A. Actor      | Solo si interviene un agente: su mandato está vigente                                                                                                                     |

## Pantallas

| Ruta                        | Contenido                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| `/app/aduanas`              | Agente: expedientes asignados, requisitos pendientes, observaciones y vencimientos                |
| `/app/aduanas/coordinacion` | Tablero por fase, revisiones, retenciones, discrepancias y conciliación                           |
| Expediente                  | Pestañas: resumen, transporte, declaración, requisitos, estados oficiales, retenciones e historia |
| Configuración               | Regímenes, requisitos y catálogos, con versión, fuente y aprobación                               |

## Historias

| Código   | Historia                                   | Criterio de aceptación                                                         |
| -------- | ------------------------------------------ | ------------------------------------------------------------------------------ |
| CU-064   | Crear expediente local                     | Un agente sin mandato vigente recibe 403                                       |
| CU-065   | Adjuntar BL, manifiesto o declaración      | MBL de 100 con HBL de 60 y 40 concilia; con 60 y 30 queda observado            |
| CU-066   | Registrar estado observado                 | Exige motivo, evidencia y responsable                                          |
| CU-067   | Cargar y revisar comprobante o acuse       | Quien carga no puede revisar                                                   |
| CU-068   | Gestionar discrepancia documental          | Aceptarla exige resolución y queda en la historia                              |
| CU-069   | Registrar evidencia de retención o levante | Un levante por 60 no permite entregar 61                                       |
| CU-111   | Vencer o revocar evidencia                 | El expediente pasa a observado y la orden de salida pendiente se bloquea       |
| P-SID-06 | Vincular custodia y expediente             | El levante de un expediente no permite entregar mercancía de otro              |
| P-SID-01 | Gestionar mandatos                         | Al vencer el mandato, el agente pierde el acceso                               |
| P-SID-02 | Configurar regímenes y requisitos          | Una regla sin fuente legal ni aprobación no puede activarse                    |
| P-SID-03 | Clasificar mercancía                       | El sistema nunca rellena el código; muestra quién lo propuso y quién lo revisó |
| P-SID-04 | Gestionar tránsito y regímenes suspensivos | Avisa del plazo; con diferencias, una persona decide sobre la garantía         |
| P-SID-05 | Exportar el expediente                     | El informe indica fecha de corte y su carácter no oficial                      |
