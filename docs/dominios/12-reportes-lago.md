# Paneles, reportes y lago de datos

**Módulo:** `audit-support`, parte de reportes · **Esquema:** `ops` · **Etapa:** paneles desde E3; reportes y lago en E8 · **Épica:** EP-17 · **Fuentes:** RE-001 pp. 47–52, 103–119, 127; GOB p. 13

## Propósito y límites

`audit-support` es de nivel 0 y no consulta a los demás módulos. Cada uno le **registra** sus definiciones de panel, reporte y conciliación al arrancar, igual que hace con `EligibilityCheck`. `audit-support` las ejecuta, guarda el resultado y controla permisos.

Hay tres necesidades distintas y cada una tiene su solución:

| Necesidad                           | Solución                   | Datos                       |
| ----------------------------------- | -------------------------- | --------------------------- |
| «¿Qué hago ahora?»                  | Panel por rol              | Operativos, al momento      |
| «Necesito un informe que no cambie» | Reporte con fecha de corte | Copia fijada y con hash     |
| «Analizar tendencias y calidad»     | Lago de datos              | Copias aprobadas, separadas |

El lago **nunca escribe** en la base operativa. Su proceso usa un usuario propio, `agd_lake`, con permiso de solo lectura sobre vistas aprobadas. Ese usuario se crea solo si el lago se construye; por eso no figura entre los roles de E0.

Los reportes con fecha de corte se construyen primero. El lago se construye cuando el cliente formule al menos una pregunta que los reportes no respondan, o cuando exista un volumen real de documentos históricos por cargar.

## Paneles

Cada panel responde, en este orden: qué está bloqueado, qué vence hoy, qué debo aprobar y cómo va la operación. Los números de las láminas son decorativos y no se copian.

| Panel           | Indicadores                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------- |
| Cliente         | Pedidos en curso, mercancía en custodia, documentos que faltan, saldo                        |
| Gerencia AGD    | Ocupación, recepciones, tiempo de permanencia, discrepancias abiertas, cargos sin facturar   |
| Operaciones AGD | Ingresos de hoy, capacidad de los próximos 7 días, servicios pendientes                      |
| Supervisor WMS  | Ocupación por zona, cuarentenas por antigüedad, exactitud de inventario, ajustes por aprobar |
| Aduana          | Expedientes por fase, requisitos críticos pendientes, retenciones, vencimientos              |
| Despacho        | Salidas por estado, motivo de bloqueo más frecuente, tiempo de solicitud a entrega           |
| Finanzas        | Facturado, cobrado, antigüedad de saldos, comprobantes por revisar                           |
| TOS             | Escalas, ocupación en TEU, citas, rechazos en puerta                                         |
| Formación       | Competencias por vencer, brechas por puesto, aprobados                                       |
| TI              | Eventos fallidos, retraso del worker, espacio en disco, última copia verificada              |

### Indicadores de las fuentes

| Indicador                        | Fórmula                                                                 |    Meta |
| -------------------------------- | ----------------------------------------------------------------------- | ------: |
| Cobertura documental             | Requisitos con documento / requisitos exigidos                          |  ≥ 95 % |
| Cobertura de críticos            | Igual, solo requisitos críticos                                         |   100 % |
| Conformidad documental           | Requisitos conformes / requisitos exigidos                              | Se mide |
| Trazabilidad                     | Hechos de la operación con evento, autor y documento / hechos totales   |  ≥ 95 % |
| Discrepancias detectadas         | Discrepancias detectadas por el sistema / discrepancias reales del caso |  ≥ 95 % |
| Falsos positivos                 | Alertas sin causa / alertas totales                                     |   ≤ 5 % |
| Liberaciones críticas erróneas   | Entregas sin las ocho condiciones                                       |       0 |
| Diferencias físicas sin explicar | Conteo − kardex, sin ajuste ni discrepancia                             |       0 |

Cobertura y conformidad son distintas: 11 de 12 documentos cargados y 9 aprobados son 91,67 % y 75,00 %.

Para el piloto, operaciones y jurídico acuerdan antes de la primera recepción la fecha de inicio y corte, los recintos incluidos y la versión de la lista de hechos y requisitos por tipo de operación. El informe identifica esas versiones y usa todas las operaciones del período y alcance acordados. GOB-DEMO-001 verifica el cálculo con datos sintéticos.

- **Cobertura.** Cada requisito aplicable cuenta por operación y código una vez. La cobertura exige evidencia legible y vinculada al corte. La conformidad exige además revisión y vigencia. La cobertura crítica usa el subconjunto crítico de la lista acordada.
- **Trazabilidad.** Cada hecho esperado cuenta por operación y tipo. Entra en el numerador si se puede consultar el evento, el actor y la evidencia cuando esta se exige. El informe identifica cada hecho faltante.
- **Liberaciones erróneas.** Operaciones y jurídico contrastan las salidas confirmadas en puerta con el acta, la última decisión y las retenciones efectivas al cruce. Una salida con una condición exigible incumplida cuenta una vez.

El informe incluye numeradores, denominadores, criterios y excepciones. Un universo vacío queda «sin muestra». Los responsables registran su decisión de aceptación junto con el hash del informe.

## Modelo de datos

```sql
create table ops.report_definitions (
  code text primary key, name text not null, module text not null, permission_code text not null references core.permissions(code),
  parameters jsonb not null, columns jsonb not null, version_no int not null default 1);
create table ops.report_runs (
  id uuid primary key default uuidv7(), definition_code text not null references ops.report_definitions(code), definition_version int not null,
  parameters jsonb not null, cutoff_at timestamptz not null, requested_by uuid not null references core.users(id), status text not null default 'pendiente'
    check (status in ('pendiente','en_curso','listo','fallido')), row_count int, data_hash char(64), error text,
  check (status <> 'listo' or data_hash is not null));
create table ops.report_exports (
  id uuid primary key default uuidv7(), run_id uuid not null references ops.report_runs(id), format text not null check (format in ('pdf','csv','xlsx')),
  storage_ref text not null, sha256 char(64) not null, expires_at timestamptz not null, downloads int not null default 0, unique (run_id, format));
create table ops.reconciliation_items (              -- comparaciones nocturnas entre dominios
  id uuid primary key default uuidv7(), kind text not null check (kind in ('wms_agd','tos_agd','agd_erp','market_erp','fiscal_erp','bitacora')),
  entity_type text not null, entity_id uuid not null, expected text not null, found text not null, detected_at timestamptz not null default now(),
  status text not null default 'abierta' check (status in ('abierta','explicada','corregida')), explanation text, resolved_by uuid,
  check (status = 'abierta' or explanation is not null));
create table ops.lake_batches (
  id uuid primary key default uuidv7(), dataset text not null, layer text not null check (layer in ('cuarentena','bronze','silver','gold')),
  parent_id uuid references ops.lake_batches(id), cutoff_at timestamptz not null, row_count bigint not null, sha256 char(64) not null, storage_ref text not null,
  schema_version int not null, quality jsonb not null default '{}', status text not null default 'cargado'
    check (status in ('cargado','observado','aprobado','rechazado')), prepared_by uuid, approved_by uuid,
  check (layer <> 'gold' or (status = 'aprobado' and approved_by is not null and approved_by is distinct from prepared_by)));

select core.register_table('ops.report_definitions', 'catalogo');
select core.register_table(t::regclass, 'propia') from unnest(array['ops.report_runs','ops.report_exports','ops.reconciliation_items']) t;
select core.register_table('ops.lake_batches', 'interna');
```

## Reporte con fecha de corte

1. Al solicitarlo se guardan definición, versión, parámetros y `cutoff_at`.
2. El worker consulta en una transacción `REPEATABLE READ` y con el contexto del solicitante, de modo que el aislamiento también aplica aquí.
3. Calcula el hash de los datos y genera los archivos.
4. Cada archivo muestra organización, corte, versión, autor y hash. Los aduaneros y fiscales añaden «NO OFICIAL».
5. Las celdas que empiezan por `=`, `+`, `-` o `@` se escapan en CSV y XLSX para evitar fórmulas inyectadas.

Las consultas de saldo a una fecha pasada usan los movimientos, no el saldo actual. Los reportes caducan a los 30 días y pueden generarse de nuevo.

## Lago de datos

| Capa       | Contenido                                            | Entrada permitida         |
| ---------- | ---------------------------------------------------- | ------------------------- |
| Cuarentena | Documentos históricos del levantamiento, sin revisar | Digitalización autorizada |
| Bronze     | Original exacto y exportación diaria de tablas       | Control técnico y hash    |
| Silver     | Campos normalizados, unidades y códigos comunes      | Reglas de calidad         |
| Gold       | Datos aprobados para análisis                        | Segunda persona           |

Formato propuesto: archivos Parquet por conjunto y fecha en disco local, consultables con DuckDB. Es suficiente para el volumen previsto y no agrega otro servidor. Los datos personales se sustituyen por un identificador antes de Silver.

## Comandos

| Comando                                      | Permiso                | Reglas                                               |
| -------------------------------------------- | ---------------------- | ---------------------------------------------------- |
| `GET /v1/dashboards/{code}`                  | El del panel           | Responde con la hora de los datos                    |
| `POST /v1/reports/runs`                      | El de la definición    | Responde 202; avisa al terminar                      |
| `GET /v1/reports/exports/{id}/content`       | El de la definición    | Comprueba el permiso otra vez y registra la descarga |
| `POST /v1/reconciliation-items/{id}/explain` | `ops.reconcile.manage` | Explicación obligatoria                              |
| `POST /v1/lake/batches/{id}/approve`         | `ops.lake.approve`     | Persona distinta de quien lo preparó                 |

## Historias

| Código  | Historia                            | Criterio de aceptación                                                             |
| ------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| CU-094  | Consultar panel por rol             | Cada cifra abre la lista que la compone y suman lo mismo                           |
| CU-097  | Exportar reporte                    | Los tres formatos contienen las mismas filas                                       |
| CU-118  | Exportar informe con fecha de corte | Repetirlo con el mismo corte da el mismo hash, aunque haya operaciones posteriores |
| P-BI-01 | Conciliar dominios cada noche       | Una diferencia provocada en pruebas aparece a la mañana siguiente                  |
| P-BI-02 | Cargar documentos históricos        | Conserva original, fuente y responsable                                            |
| P-BI-03 | Promover datos a Gold               | Quien prepara no aprueba                                                           |
| P-BI-04 | Medir indicadores del piloto        | Los ocho indicadores se calculan con su fórmula publicada                          |
