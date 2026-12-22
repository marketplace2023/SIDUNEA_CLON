# Ecosistema AGD

## Propósito del documento

Este documento describe el ecosistema completo de AGD a partir de:

- [Diseño maestro](00-diseno-maestro.md)
- [Arquitectura y convenciones](01-arquitectura-y-convenciones.md)
- [Roles y permisos](02-roles-y-permisos.md)
- [Paneles, filtros y operaciones por rol](paneles-por-rol.md)
- [Etapas](03-etapas.md)
- [Dominios funcionales](dominios/)
- Las 33 migraciones de `apps/api/migrations`

La solución se implementa como un monorepo con una interfaz Next.js, una API NestJS, un worker y PostgreSQL 18. La base tiene 11 esquemas funcionales y 203 tablas de negocio y plataforma. Los ocho motores comparten identidad, documentos, auditoría y reportes.

## Cómo leerlo

- **Actor** identifica a una persona, organización, equipo interno o proceso que actúa en el sistema.
- **Módulo funcional** identifica una capacidad visible y sus casos de uso.
- **Motor** identifica la autoridad sobre un conjunto de datos y reglas.
- **Documento maestro** identifica el registro de referencia que fija una decisión, una autorización, un estado o una evidencia. Los archivos adjuntos se almacenan mediante `docs.documents` y sus versiones.
- **Tabla propia** es una tabla cuyo esquema es autoridad del motor que la posee.
- **Tabla transversal** sirve a varios motores y se mantiene fuera de la lógica de un motor específico.
- **Tabla bilateral** representa una relación entre organizaciones. Su acceso se limita a las partes autorizadas.
- **Vista derivada** expone datos calculados y no es una fuente de escritura.

---

# 1. Elementos del ecosistema

## 1.1 Elementos de negocio

| Elemento                | Función                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Organización            | Empresa, institución, terminal, academia o plataforma que participa en una operación           |
| Recinto                 | Lugar operativo asociado a una organización. Define alcance de roles, capacidad y zona horaria |
| Persona y membresía     | Identidad de una persona dentro de una organización, recinto y rol                             |
| Servicio publicado      | Oferta comercial que se puede consultar, cotizar y contratar                                   |
| Pedido y subpedido      | Acuerdo comercial principal y sus partes ejecutables por cada prestador                        |
| Contrato de depósito    | Relación jurídica entre AGD y depositante, con vigencia, capacidad, mercancía y tarifas        |
| Orden de ingreso        | Autorización operativa de una llegada al recinto                                               |
| Recepción               | Ejecución física del ingreso, conteo, daños, discrepancias y acta                              |
| Unidad de manejo        | Pallet, bulto, caja o unidad identificada por LPN                                              |
| Lote                    | Grupo homogéneo de mercancía vinculado a una línea de recepción                                |
| Custodia                | Saldo jurídico y operativo que el AGD responde ante el depositante                             |
| Expediente aduanero     | Caso, mandato, BL, requisitos, declaración, estados y levantes                                 |
| Evidencia fiscal        | Liquidación, obligación, comprobante, exención, retención y pago                               |
| Salida                  | Solicitud de mercancía, evaluación de ocho condiciones, autorización, preparación y entrega    |
| Pase y acta de entrega  | Evidencia de control de puerta y consumación física de una salida                              |
| Escala y contenedor     | Operación portuaria, patio, equipo, cita, pesaje, EIR y transferencia                          |
| Factura, pago y asiento | Ciclo financiero, fiscal y contable de una operación                                           |
| Curso y competencia     | Formación, evaluación, constancia, vigencia y requisito de una tarea crítica                   |
| Informe y panel         | Lectura operativa con fecha de corte o indicador actualizado                                   |
| Evento y bitácora       | Registro técnico de cambios, auditoría, notificaciones, trabajos y fallos                      |

## 1.2 Componentes tecnológicos

| Componente            | Alcance                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| Portal público        | Catálogo, búsqueda, categorías, cursos, constancias, ayuda, registro e inicio de sesión         |
| Espacio de trabajo    | Navegación por organización, recinto, módulos y paneles autorizados                             |
| API                   | Autenticación, permisos, reglas de negocio, consultas, comandos y contratos HTTP                |
| Worker                | Outbox, inbox, notificaciones, archivos, reportes, conciliaciones, tareas horarias y reintentos |
| PostgreSQL            | Transacciones, RLS, restricciones, exclusiones temporales, kardex, asientos y relaciones        |
| Almacén de documentos | Archivos por referencia inmutable, cuarentena, verificación SHA-256 y segunda copia             |
| ClamAV                | Escaneo antivirus local antes de publicar o aprobar un archivo                                  |
| Contratos Zod         | Validación común de entradas y salidas entre API, web y pruebas                                 |
| Paneles               | Indicadores por rol con bloqueos, vencimientos, aprobaciones y estado operativo                 |
| Reportes              | Exportaciones PDF, CSV y XLSX con corte, hash y parámetros reproducibles                        |
| Recuperación          | Archivado WAL, copia física, restauración aislada y verificación de archivos                    |
| E2E y pruebas         | Vitest, Testcontainers, Playwright, aislamiento entre empresas y recorridos GOB-DEMO-001        |

## 1.3 Principios de composición

1. El marketplace coordina la contratación, pero no ejecuta recepción, custodia, aduana, pago o entrega.
2. Cada motor es autoridad sobre sus datos. Los demás motores consumen eventos o relaciones explícitas.
3. Una operación compartida usa una transacción única cuando el cambio debe ser indivisible.
4. Un saldo no se edita. Inventario, contabilidad y bitácora se corrigen con movimientos inversos.
5. Una condición desconocida bloquea una liberación.
6. La organización y el recinto activo determinan el alcance de cada consulta y comando.
7. Un archivo tiene una referencia inmutable y un hash verificable.
8. Las tablas bilaterales separan organización propietaria y contraparte.
9. Los eventos salen de una outbox y los consumidores son idempotentes.
10. Las decisiones críticas requieren auditoría, autor, fecha, motivo y evidencia.

## 1.4 Recorrido integrado

```mermaid
flowchart LR
  A[Marketplace<br/>pedido] --> B[AGD<br/>contrato]
  B --> C[TOS<br/>escala y transferencia]
  C --> D[AGD + WMS<br/>recepción y conteo]
  D --> E[AGD<br/>custodia y cargos]
  E --> F{Liberación<br/>8 condiciones}
  G[Aduana<br/>expediente y levante] --> F
  H[Fiscal<br/>obligaciones y evidencias] --> F
  F -->|cumple| I[Despacho<br/>preparación y entrega]
  F -->|falta o falla| J[Bloqueada o pendiente]
  E --> K[ERP<br/>factura y cobro]
  L[LMS<br/>competencia vigente] --> I
  I --> M[Reportes y conciliación]
```

---

# 2. Actores del ecosistema

## 2.1 Actores organizacionales

| Actor                            | Responsabilidad                                                                           | Alcance                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Cliente, importador o exportador | Busca, cotiza, confirma pedidos, aporta documentos y consulta saldos                      | Sus pedidos, documentos, facturas, custodia y servicios contratados      |
| Depositante o consignatario      | Entrega mercancía al AGD y consulta su custodia                                           | Sus contratos, órdenes, saldos, documentos y solicitudes de salida       |
| Prestador o vendedor             | Publica servicios, tarifas y cotizaciones                                                 | Sus publicaciones, cotizaciones, subpedidos y liquidaciones              |
| AGD                              | Contrata, recibe, custodia, cobra, libera y entrega mercancía                             | Sus recintos, contratos, inventario operativo, custodia y salidas        |
| Terminal                         | Planifica escalas, patio, puerta y transferencia al AGD                                   | Sus buques, contenedores, equipos, citas, transferencias y discrepancias |
| Transportista                    | Atiende citas, transporte y documentos de traslado                                        | Sus viajes, citas, órdenes y documentos compartidos                      |
| Agente aduanal                   | Prepara expedientes, mandatos, requisitos, declaraciones y levantes                       | Expedientes y evidencias delegadas o propias                             |
| Operador logístico               | Coordina servicios contratados por sus clientes                                           | Sus publicaciones, pedidos, operaciones y documentos permitidos          |
| Acreedor prendario               | Consulta o gestiona garantías y prendas autorizadas                                       | Títulos y prendas con concesión vigente                                  |
| Academia                         | Publica cursos, cohortes, evaluaciones y constancias                                      | Cursos, alumnos, matrículas, resultados y competencias de su alcance     |
| Financiera                       | Participa en crédito, garantías o conciliación cuando está habilitada                     | Recursos financieros concedidos                                          |
| Aseguradora                      | Participa en servicios y documentos de cobertura                                          | Sus documentos, servicios y expedientes autorizados                      |
| Naviera                          | Participa en información de escala, carga o transporte                                    | Operaciones y datos compartidos con la terminal                          |
| Plataforma AGD                   | Verifica organizaciones, gestiona catálogos, soporte, moderación, trabajos y recuperación | Modo de plataforma, nunca como acceso operativo ordinario de un cliente  |

## 2.2 Actores internos por perfil

Los perfiles están definidos en [roles.csv](anexos/roles.csv). La matriz contiene 35 perfiles.

| Grupo                         | Perfiles                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Comercial y contratación      | Comprador, depositante, vendedor, transportista, operador logístico                                                                   |
| Aduana y garantías            | Agente aduanal, coordinador aduanero, acreedor                                                                                        |
| AGD jurídico y administración | Gerente AGD, jefe de operaciones, jurídico, comercial, contador, administrador de organización, oficial de certificados, auditor, HSE |
| AGD operativo                 | Recepción, custodio, despacho, puerta, supervisor WMS, operario WMS                                                                   |
| Terminal                      | Planificador TOS, operador de patio, operador de puerta                                                                               |
| Formación                     | Alumno, instructor, academia                                                                                                          |
| Plataforma                    | Moderador, soporte, administrador técnico, superadministrador, revisor documental                                                     |
| Finanzas                      | Finanzas AGD o prestador, contador ERP                                                                                                |
| Auditoría y control           | Auditor AGD, revisor documental, jurídico, gerencia y panel TI según permiso                                                          |

## 2.3 Actores automáticos

| Actor automático        | Responsabilidad                                                   |
| ----------------------- | ----------------------------------------------------------------- |
| API                     | Ejecuta la regla inmediata dentro de la transacción               |
| Worker                  | Ejecuta eventos, tareas y reintentos                              |
| Consumidor de eventos   | Propaga cambios a otro motor sin consultar una capa superior      |
| Conciliación nocturna   | Compara WMS, custodia, transferencias, sellos y valores esperados |
| Verificador de archivos | Recalcula SHA-256 antes de entregar un archivo                    |
| Antivirus               | Devuelve limpio, infectado o no disponible                        |
| Generador de reportes   | Fija una lectura repetible y produce archivos con hash            |
| Motor de liberación     | Evalúa A, P, C, J, F, S, V y R                                    |
| RLS de PostgreSQL       | Refuerza el aislamiento aun cuando una consulta olvide un filtro  |

---

# 3. Módulos funcionales por actor

## 3.1 Cliente, comprador y depositante

| Módulo            | Alcance                                                                               |
| ----------------- | ------------------------------------------------------------------------------------- |
| Catálogo          | Buscar servicios públicos por categoría, motor, prestador, tarifa o cotización        |
| Cotizaciones      | Crear RFQ, recibir versiones, comparar vigencia y aceptar una versión                 |
| Carrito y pedidos | Revalidar precios, moneda, vigencia, capacidad y confirmar pedido una sola vez        |
| Documentos        | Cargar, consultar, revisar el estado y conceder acceso temporal                       |
| Depósito          | Consultar contratos, ingresos, custodia, discrepancias, cargos y documentos faltantes |
| Aduana            | Consultar requisitos y evidencias de sus expedientes cuando tenga permiso             |
| Liberación        | Solicitar salida y ver qué condición está pendiente o bloqueada                       |
| ERP               | Consultar facturas, saldo por pagar y comprobantes propios                            |
| Soporte           | Abrir tickets, responder conversaciones y consultar artículos de ayuda                |
| Formación         | Comprar plazas, matricularse y consultar progreso y constancias                       |

## 3.2 Prestador y vendedor

| Módulo           | Alcance                                                                   |
| ---------------- | ------------------------------------------------------------------------- |
| Perfil comercial | Crear y mantener perfil, cobertura y datos de prestador                   |
| Publicaciones    | Crear borradores, asociar categorías, variantes, tarifa o modo cotización |
| Moderación       | Enviar a revisión, corregir observaciones y conservar versiones           |
| Cotizaciones     | Responder RFQ, emitir versiones y reemplazar una cotización vigente       |
| Pedidos          | Consultar solo sus subpedidos, líneas, ejecución y conformidad            |
| Liquidación      | Consultar comisión, neto, reseñas y disputas según el alcance E5          |
| Documentos       | Aportar habilitaciones, evidencias y versiones necesarias                 |

## 3.3 AGD comercial, gerencia y operaciones

| Módulo                  | Alcance                                                                  |
| ----------------------- | ------------------------------------------------------------------------ |
| Organización y recintos | Administrar recintos, habilitaciones, capacidad y roles propios          |
| Contratos               | Crear, revisar, versionar, aprobar y terminar contratos de depósito      |
| Tarifas                 | Asociar tarifas de contrato a líneas, servicios y unidades               |
| Ingresos                | Crear, autorizar, programar y cerrar órdenes de ingreso                  |
| Recepción               | Abrir llegada, verificar vehículo, contar, reconteo y confirmar acta     |
| Custodia                | Mantener saldo jurídico, eventos, inspecciones y conciliaciones          |
| Cargos                  | Calcular almacenaje, maniobra y servicios según regla contractual        |
| Liberación              | Solicitar, evaluar, autorizar, preparar y entregar salidas               |
| Panel de gerencia       | Ocupación, recepciones, discrepancias, cargos sin facturar y permanencia |
| Informe de piloto       | Proponer alcance, acordar corte jurídico, capturar y emitir informe      |

## 3.4 WMS y almacén

| Módulo             | Alcance                                                                                  |
| ------------------ | ---------------------------------------------------------------------------------------- |
| Layout             | Administrar almacenes, zonas, ubicaciones, capacidad y bloqueos                          |
| Recepción física   | Registrar cantidades, daños y fotografías sin revelar lo esperado al primer conteo       |
| Kardex             | Registrar entrada, ubicación, cambio de estado, preparación, salida, devolución y ajuste |
| Unidades de manejo | LPN, lote, cantidad, peso, estado, ubicación y relación padre-hija                       |
| Cuarentena         | Abrir, resolver, liberar, dar de baja o devolver una unidad                              |
| Reservas           | Reservar saldo, consumirlo, liberarlo o dejarlo vencer                                   |
| Exactitud          | Comparar WMS con custodia y abrir discrepancia cuando corresponda                        |
| Panel WMS          | Antigüedad de cuarentenas, ocupación, exactitud y solicitudes pendientes                 |

## 3.5 Aduana, jurídico y cumplimiento

| Módulo                | Alcance                                                                        |
| --------------------- | ------------------------------------------------------------------------------ |
| Mandatos              | Crear, revisar y aprobar representación documental                             |
| Expedientes           | Abrir caso, asociar BL, requisitos, regímenes, documentos y responsables       |
| Declaraciones         | Registrar referencias DUA/DAI y líneas de mercancía                            |
| Estados oficiales     | Transcribir estados con evidencia aprobada y mantener historia                 |
| Requisitos            | Identificar requisitos críticos, permisos, documentos faltantes y vencimientos |
| Retenciones           | Crear y levantar retenciones con motivo, evidencia y separación de funciones   |
| Levantes              | Asociar cantidad, BL y expediente, controlando consumo acumulado               |
| Condiciones de salida | Revisar A, P, C, J, F, S, V y R                                                |
| Revisión documental   | Aprobar, observar o revocar evidencia de otra persona                          |

## 3.6 Fiscal, finanzas y ERP

| Módulo                | Alcance                                                                      |
| --------------------- | ---------------------------------------------------------------------------- |
| Reglas fiscales       | Mantener versiones de reglas y vigencia                                      |
| Liquidaciones         | Calcular líneas, obligaciones, cobertura, exenciones y pagos                 |
| Evidencia fiscal      | Registrar comprobantes, libros, retenciones y solicitudes de autoridad       |
| Facturación           | Emitir factura, nota de crédito, nota de débito y líneas vinculadas a cargos |
| Cobros                | Registrar intención, comprobante, aprobación, aplicación y saldo pendiente   |
| Contabilidad          | Mantener cuentas, reglas, centros de costo, asientos y reversos              |
| Conciliación bancaria | Importar movimientos, emparejar referencias y registrar diferencias          |
| Compras               | Solicitud, aprobación, orden, recepción, factura y orden de pago             |
| Presupuesto           | Límites, presupuesto, ejecución y control de disponibilidad                  |
| Títulos               | Certificados de depósito, prendas, eventos y revisión jurídica               |
| Panel financiero      | Comprobantes, vencimientos, facturación neta y cobros aprobados              |

## 3.7 Terminal, transporte y puerta

| Módulo         | Alcance                                                            |
| -------------- | ------------------------------------------------------------------ |
| Escalas        | Buque, viaje, ETA, ETD, atraque, operación y zarpe                 |
| Muelles        | Planes versionados, aprobación y exclusión temporal por solape     |
| Equipos        | Alta, inspección, mantenimiento y trabajos                         |
| Patio          | Contenedores, bloques, slots, posiciones, estiba y operaciones     |
| Citas          | Ventanas, reserva, atención, vencimiento y cancelación             |
| Gate           | Gate-in, restricciones, pesaje, EIR, gate-out y retenciones        |
| Transferencias | Orden terminal-AGD, salida, recepción, discrepancia y conciliación |
| Transporte     | Viajes, citas y documentación de la contraparte                    |

## 3.8 Academia, instructor y alumno

| Módulo                 | Alcance                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------ |
| Catálogo formativo     | Cursos, variantes, categorías y publicación                                          |
| Versiones              | Objetivos, horas, requisitos, puntaje, lecciones y revisión                          |
| Cohortes               | Período, instructor, cupo, matrícula y avance                                        |
| Aprendizaje            | Progreso por lección, tiempo visible, actividades y finalización                     |
| Evaluaciones           | Banco de preguntas, intentos, teoría, práctica, rúbrica y calificación independiente |
| Constancias            | Emisión, PDF, código de verificación, vencimiento y revocación                       |
| Matriz de competencias | Puestos, competencias, asignaciones, vigencia y brechas                              |
| Tareas críticas        | Comprobar competencia vigente antes de asignar una actividad en TOS, WMS o AGD       |

## 3.9 Plataforma, soporte, TI y auditoría

| Módulo                  | Alcance                                                                   |
| ----------------------- | ------------------------------------------------------------------------- |
| Identidad de plataforma | Verificar organizaciones, activar cuentas, roles y recuperaciones         |
| Moderación              | Revisar publicaciones, razones de rechazo y suspensión                    |
| Soporte                 | Tickets, SLA, mensajes públicos, notas internas y artículos               |
| Incidentes              | Fallos, observaciones, causa, responsable y resolución                    |
| Panel TI                | Eventos fallidos, trabajos fallidos, retraso, disco y última restauración |
| Reportes                | Solicitud, procesamiento, exportación, hash y vencimiento                 |
| Conciliaciones          | Programar, ejecutar, revisar y cerrar diferencias                         |
| Piloto                  | Alcance acordado, captura, informe, decisiones y hash                     |
| Auditoría               | Bitácora append-only, sellos encadenados y acceso entre empresas          |
| Continuidad             | WAL, copias físicas, documentos espejo, simulacro y restauración aislada  |

---

# 4. Motores del ecosistema y sus alcances

El diseño maestro define ocho motores. Los tres servicios transversales son identidad, documentos y auditoría, y reportes.

| Motor           | Pregunta de autoridad                                   | Alcance                                                                                                            | Etapa   |
| --------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------- |
| Marketplace     | ¿Qué se contrató, con quién y a qué precio?             | Catálogo, prestadores, RFQ, cotizaciones, carrito, pedidos, ejecuciones, comisión, liquidación, reseñas y disputas | E2 y E5 |
| WMS             | ¿Qué hay, cuánto y dónde?                               | Almacén, zonas, ubicaciones, recepción, lotes, HU, kardex, reservas, cuarentena y exactitud                        | E3      |
| AGD             | ¿A nombre de quién, bajo qué contrato y quién responde? | Recintos, contratos, órdenes de ingreso, custodia, cargos, certificados, prendas y recepción                       | E3 a E5 |
| SIDUNEA interno | ¿Qué documentos y estados aduaneros respaldan la carga? | Mandatos, expedientes, BL, requisitos, declaraciones, estados, retenciones y levantes                              | E4      |
| SENIAT interno  | ¿Qué obligaciones y evidencias fiscales existen?        | Reglas, liquidaciones, obligaciones, exenciones, evidencias, pagos, retenciones y libros                           | E4 a E5 |
| ERP propio      | ¿Quién debe cuánto y cómo se contabiliza?               | Facturas, pagos, cuentas, asientos, bancos, conciliación, compras, pagos y presupuesto                             | E5      |
| TOS             | ¿Dónde está cada buque y contenedor?                    | Escalas, muelles, equipos, patio, contenedores, citas, puerta, pesaje, EIR y transferencias                        | E6      |
| LMS             | ¿Quién está capacitado para cada tarea?                 | Cursos, cohortes, lecciones, evaluaciones, constancias, competencias y tareas críticas                             | E7      |

## 4.1 Servicios transversales

| Servicio               | Función                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| Identidad              | Organizaciones, personas, recintos, roles, permisos, sesiones, MFA, recuperación y concesiones     |
| Documentos y auditoría | Tipos documentales, versiones, retención, evidencias, hash, bitácora, sellos y acceso              |
| Reportes y lago        | Paneles, reportes con corte, exportaciones, conciliaciones, piloto y eventual lago de solo lectura |

## 4.2 Reglas de frontera entre motores

- Marketplace confirma contratación, pero no crea custodia ni autoriza una salida.
- WMS registra existencia física. AGD registra propiedad jurídica y responsabilidad.
- Aduana y fiscal aportan condiciones. El motor de liberación decide con las ocho condiciones.
- ERP factura y contabiliza. Un pago no cambia por sí solo un estado aduanero.
- TOS entrega una transferencia conciliable. AGD la recibe y la vincula a su custodia.
- LMS habilita una competencia. No sustituye una licencia, habilitación legal o autorización documental.
- Reportes leen datos autorizados. El lago no escribe en la base operativa.

---

# 5. Documentos maestros por motor

## 5.1 Modelo documental común

Los documentos maestros tienen dos niveles:

1. **Registro de negocio**, que vive en la tabla del motor y contiene estado, actor, vigencia, relaciones y decisiones.
2. **Evidencia documental**, que vive en `docs.documents` y `docs.document_versions`, con tipo documental, hash, archivo, vigencia, revisión y retención.

Una nueva versión no sobreescribe la anterior. La versión vigente se referencia desde el registro de negocio. Toda aprobación crítica exige un revisor distinto del autor. Un documento observado, revocado o vencido deja de satisfacer la condición que dependía de él.

## 5.2 Marketplace

| Documento maestro       | Contenido                                                      | Tablas principales                                                                                                      |
| ----------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Perfil de prestador     | Identidad comercial, descripción, cobertura y verificación     | `market.seller_profiles`, `market.reviews`                                                                              |
| Ficha de servicio       | Servicio, ejecutor, categoría, variante y modo de contratación | `market.catalog_items`, `market.catalog_variants`, `market.listings`, `market.listing_categories`                       |
| Tarifa vigente          | Moneda, vigencia, versión, unidad y precio                     | `market.price_lists`, `market.offers`                                                                                   |
| Solicitud de cotización | Alcance, prestadores invitados, fecha y requisitos             | `market.rfqs`, `market.rfq_invitations`                                                                                 |
| Cotización              | Versión, líneas, precio, vigencia y condiciones                | `market.quotations`, `market.quotation_lines`                                                                           |
| Pedido                  | Pedido principal, carrito, subpedidos, líneas y ejecución      | `market.carts`, `market.cart_items`, `market.orders`, `market.seller_orders`, `market.order_items`, `market.executions` |
| Liquidación             | Comisión, neto, reseña y disputa                               | `market.commission_rules`, `market.commissions`, `market.settlements`, `market.disputes`, `market.reviews`              |

## 5.3 WMS

| Documento maestro     | Contenido                                                  | Tablas principales                                        |
| --------------------- | ---------------------------------------------------------- | --------------------------------------------------------- |
| Plano de almacén      | Almacén, zona, tipo, capacidad y bloqueo                   | `wms.warehouses`, `wms.zones`, `wms.locations`            |
| Registro de recepción | Orden física, línea, primer conteo, reconteo y fotografías | `wms.receipts`, `wms.receipt_lines`, `wms.receipt_counts` |
| Maestro de artículo   | SKU, UOM, clase de carga y vencimiento                     | `wms.items`                                               |
| Maestro de lote       | Código, referencia, recepción y vencimiento                | `wms.lots`                                                |
| Unidad de manejo      | LPN, padre, cantidad, peso, estado y ubicación             | `wms.handling_units`                                      |
| Kardex                | Movimiento inalterable y origen del cambio                 | `wms.stock_moves`                                         |
| Caso de cuarentena    | Motivo, estado, resolución y evidencia                     | `wms.quarantine_cases`                                    |
| Reserva               | Cantidad, fuente, vigencia, consumo o liberación           | `wms.reservations`                                        |

## 5.4 AGD y liberación

| Documento maestro        | Contenido                                                         | Tablas principales                                               |
| ------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------- |
| Habilitación del recinto | Tipo, número, emisor, vigencia, documento y revisor               | `core.org_authorizations`, `docs.documents`                      |
| Contrato de depósito     | Partes, sitio, mercancía, capacidad, vigencia, versión y términos | `agd.deposit_contracts`, `agd.contract_rates`                    |
| Orden de ingreso         | Contrato, fecha esperada, origen, estado y autorización           | `agd.inbound_orders`, `agd.inbound_lines`                        |
| Acta de recepción        | Llegada, recepción, cantidad observada, faltantes y daños         | `agd.reception_acts`, `agd.discrepancies`                        |
| Inspección de custodia   | Lote, inspector, fecha, resultado y observaciones                 | `agd.custody_inspections`                                        |
| Registro de custodia     | Código, lote, cantidad recibida, ajustada, liberada y saldo       | `agd.custody_records`                                            |
| Cargo de custodia        | Concepto, período, base, tarifa, moneda, estado y factura         | `agd.custody_charges`, `erp.invoice_lines`                       |
| Reserva de custodia      | Solicitud de servicio, cantidad, vigencia y estado                | `agd.custody_reservations`                                       |
| Certificado de depósito  | Titular, vigencia, dictamen y documento firmado                   | `agd.deposit_certificates`, `docs.documents`                     |
| Prenda                   | Acreedor, certificado, estado, solicitud y ejecución              | `agd.pledges`, `agd.title_events`                                |
| Solicitud de salida      | Receptor, líneas, expediente, documento y estado                  | `agd.release_orders`, `agd.release_lines`                        |
| Evaluación de liberación | Resultado por A, P, C, J, F, S, V y R                             | `agd.eligibility_checks`                                         |
| Exención o waiver        | Condición, justificación, documento y aprobación independiente    | `agd.release_waivers`, `customs.non_subject_declarations`        |
| Autorización de salida   | Ronda, autorizador, solicitante y vencimiento                     | `agd.release_authorizations`                                     |
| Acta y pase              | Entrega, receptor, sello, vehículo, bultos y salida               | `agd.delivery_acts`, `agd.gate_passes`, `agd.delivery_reversals` |

## 5.5 Aduana y fiscal

| Documento maestro   | Contenido                                                | Tablas principales                                                                        |
| ------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Mandato             | Representado, agencia, facultades, vigencia y aprobación | `customs.mandates`, `docs.documents`                                                      |
| Expediente aduanero | Caso, fase, régimen, responsable y estado                | `customs.customs_cases`, `customs.case_history`                                           |
| BL                  | Máster, hijos, carga, cantidades y vínculos              | `customs.bills_of_lading`                                                                 |
| Manifiesto          | Referencias, carga y documento fuente                    | `customs.manifests`                                                                       |
| Declaración         | Referencia DUA/DAI, valor, flete, seguro y moneda        | `customs.customs_declaration_refs`, `customs.declaration_lines`                           |
| Requisito           | Documento, permiso, criticidad, estado y responsable     | `customs.case_requirements`, `customs.permit_requirements`, `customs.regime_requirements` |
| Estado oficial      | Hecho comunicado, estado, fecha y evidencia aprobada     | `customs.official_status_events`                                                          |
| Levante             | Evidencia, BL, cantidad y uso acumulado                  | `customs.clearance_evidence`, `customs.clearance_usages`                                  |
| Retención           | Motivo, expediente, custodia, fecha y levantamiento      | `customs.customs_holds`                                                                   |
| Regla fiscal        | Versión, vigencia, base y obligación aplicable           | `fiscal.tax_rule_versions`, `fiscal.obligations`                                          |
| Liquidación fiscal  | Corrida, líneas, impuesto, pago y estado                 | `fiscal.liquidation_runs`, `fiscal.liquidation_lines`, `fiscal.tax_payment_links`         |
| Evidencia fiscal    | Comprobante, documento, monto, período y cobertura       | `fiscal.fiscal_evidence`, `fiscal.withholdings`                                           |
| Libro y declaración | Libro fiscal, entrada, declaración y envío               | `fiscal.tax_books`, `fiscal.tax_book_entries`, `fiscal.tax_returns`                       |

## 5.6 ERP, compras y pagos

| Documento maestro        | Contenido                                                        | Tablas principales                                                                                                                      |
| ------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Período contable         | Rango, estado, cierre, usuario y fecha                           | `erp.accounting_periods`                                                                                                                |
| Plan de cuentas          | Cuenta, tipo, jerarquía y aceptación de asientos                 | `erp.accounts`                                                                                                                          |
| Regla de contabilización | Hecho, cuenta débito y cuenta crédito                            | `erp.posting_rules`                                                                                                                     |
| Asiento                  | Hecho fuente, período, moneda, líneas, contabilización y reverso | `erp.journal_entries`, `erp.journal_lines`                                                                                              |
| Factura                  | Emisor, contraparte, líneas, impuestos, vencimiento y saldo      | `erp.invoices`, `erp.invoice_lines`                                                                                                     |
| Cuenta bancaria          | Banco, moneda, titular y estado                                  | `erp.bank_accounts`                                                                                                                     |
| Pago                     | Intento, comprobante, referencia, estado y aplicación            | `erp.payment_intents`, `erp.payments`, `erp.payment_allocations`                                                                        |
| Estado bancario          | Movimiento importado, referencia y conciliación                  | `erp.bank_statement_lines`, `erp.reconciliation_lines`                                                                                  |
| Orden de compra          | Solicitud, aprobación, proveedor, recepción y pago               | `erp.purchase_requests`, `erp.purchase_orders`, `erp.purchase_order_lines`, `erp.acceptances`, `erp.vendor_bills`, `erp.payment_orders` |
| Presupuesto              | Límite, período, centro de costo y ejecución                     | `erp.budgets`, `erp.approval_limits`                                                                                                    |

## 5.7 TOS y transferencia

| Documento maestro       | Contenido                                                     | Tablas principales                                                                     |
| ----------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Terminal                | Capacidad TEU y recinto                                       | `tos.terminals`                                                                        |
| Buque y escala          | IMO, bandera, ETA, ETD, viaje y estado                        | `tos.vessels`, `tos.vessel_calls`                                                      |
| Plan de atraque         | Muelle, rango temporal, versión y aprobación                  | `tos.berths`, `tos.berth_plans`                                                        |
| Equipo e inspección     | Equipo, estado, inspección, vigencia y documento              | `tos.equipment`, `tos.equipment_inspections`                                           |
| Trabajo de equipo       | Operador, equipo, rango, competencia y estado                 | `tos.equipment_jobs`, `tos.qualifications`                                             |
| Plan de estiba          | Versión, posiciones y aprobación                              | `tos.stowage_plans`                                                                    |
| Contenedor              | Número, tipo, peso, sello y estado                            | `tos.containers`, `tos.container_visits`                                               |
| Patio                   | Bloques, slots, posición y rango de ocupación                 | `tos.yard_blocks`, `tos.yard_slots`, `tos.yard_placements`                             |
| Cita y puerta           | Ventana, vehículo, dirección, estado y evento                 | `tos.gate_windows`, `tos.gate_appointments`, `tos.gate_events`, `tos.gate_assignments` |
| Pesaje y EIR            | Peso bruto, tara, neto, condición y acta                      | `tos.weighings`, `tos.eir_records`                                                     |
| Retención de contenedor | Motivo, estado, levantamiento y observaciones                 | `tos.container_holds`                                                                  |
| Transferencia           | Orden, líneas, salida, recepción, discrepancia y conciliación | `tos.transfer_orders`, `tos.transfer_discrepancies`, `agd.transfer_intakes`            |
| Operación de carga      | Descarga, carga, cantidad, equipo y estado                    | `tos.cargo_operations`                                                                 |

## 5.8 LMS

| Documento maestro          | Contenido                                                        | Tablas principales                                                                                                                                    |
| -------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Curso                      | Código, título, modalidad, categoría y organización              | `lms.courses`                                                                                                                                         |
| Versión de curso           | Objetivos, horas, requisitos, puntaje, autor, aprobador y estado | `lms.course_versions`                                                                                                                                 |
| Lección                    | Posición, tipo, contenido, derechos y documento                  | `lms.lessons`                                                                                                                                         |
| Ruta formativa             | Secuencia de cursos, audiencia y obligatoriedad                  | `lms.learning_routes`, `lms.route_courses`                                                                                                            |
| Cohorte                    | Versión, instructor, período, cupo y matrícula                   | `lms.cohorts`, `lms.instructors`                                                                                                                      |
| Matrícula                  | Alumno, cohorte, versión, pedido y estado                        | `lms.enrollments`                                                                                                                                     |
| Progreso                   | Lección, segundos, finalización y fecha                          | `lms.learning_progress`                                                                                                                               |
| Evaluación e intento       | Teoría, práctica, preguntas, respuestas, puntaje y evidencia     | `lms.assessments`, `lms.questions`, `lms.attempts`                                                                                                    |
| Constancia                 | Código, verificación, vigencia, estado y PDF                     | `lms.training_certificates`                                                                                                                           |
| Competencia                | Código, nombre, duración, puesto, asignación y vigencia          | `lms.competencies`, `lms.course_competencies`, `lms.job_positions`, `lms.position_competencies`, `lms.position_assignments`, `lms.competency_records` |
| Requisito de tarea crítica | Permiso, competencia y fecha de exigencia                        | `lms.task_requirements`                                                                                                                               |

## 5.9 Documentos transversales

| Documento maestro       | Alcance                                                              | Tablas                                                                                                    |
| ----------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Organización            | Razón social, RIF, tipo, estado y verificación                       | `core.organizations`                                                                                      |
| Recinto                 | Código, dirección, tipo, zona horaria y estado                       | `core.recintos`                                                                                           |
| Usuario y membresía     | Persona, estado, organización, recinto, rol y vigencia               | `core.users`, `core.memberships`, `core.roles`                                                            |
| Autorización            | Habilitación de organización o recinto                               | `core.org_authorizations`                                                                                 |
| Tipo documental         | Código, motor, sensibilidad, vigencia y emisor requerido             | `docs.document_types`                                                                                     |
| Documento y versión     | Metadatos, archivo, hash, estado, vigencia y revisión                | `docs.documents`, `docs.document_versions`, `docs.evidence_reviews`                                       |
| Retención               | Plazo, base legal y aprobación                                       | `docs.retention_policies`                                                                                 |
| Concesión               | Organización otorgante, beneficiario, recurso, alcance y vencimiento | `core.access_grants`                                                                                      |
| Bitácora                | Actor, acción, entidad, resultado, motivo, cambios y hash            | `ops.audit_events`, `ops.audit_seals`                                                                     |
| Evento interno          | Outbox, inbox, idempotencia, notificación y trabajo                  | `ops.outbox_events`, `ops.inbox_events`, `ops.idempotency_keys`, `ops.notifications`, `ops.internal_jobs` |
| Incidente y observación | Error, lectura manual, causa, responsable y resolución               | `ops.incident_reports`, `ops.local_observations`                                                          |
| Soporte y ayuda         | Ticket, mensaje, SLA y artículo                                      | `ops.support_tickets`, `ops.ticket_messages`, `ops.sla_policies`, `ops.help_articles`                     |
| Informe                 | Corte, parámetros, exportación, estado, filas y hash                 | `ops.report_runs`, `ops.report_exports`                                                                   |
| Conciliación            | Registro esperado, encontrado, chequeo, explicación e incidente      | `ops.reconciliation_items`, `ops.reconciliation_checks`                                                   |
| Piloto                  | Alcance, período, captura, informe, decisiones y hash                | `ops.pilots`, `ops.pilot_decisions`                                                                       |

---

# 6. Tablas nativas y propias del ecosistema

## 6.1 Criterio de clasificación

Las migraciones registran tablas con clases como `propia`, `bilateral`, `publicable`, `catalogo`, `usuario` y otras. Para este documento se usa la siguiente lectura:

- **Nativa transversal**: tabla de `core`, `docs` u `ops` que sostiene el ecosistema completo.
- **Propia del motor**: tabla cuyo esquema pertenece a un motor y sobre la que ese motor es autoridad.
- **Bilateral**: tabla con organización propietaria y contraparte, usada por dos organizaciones bajo políticas RLS.
- **Catálogo**: referencia compartida, como categorías, unidades, monedas, tasas o feriados.
- **Publicable**: registro propio que puede exponerse al catálogo público después de verificación y moderación.
- **Usuario**: registro ligado a una persona, cuenta, favorito, sesión o concesión.
- **Vista derivada**: lectura calculada. No recibe escrituras del negocio.

## 6.2 Tablas nativas transversales

### `core` · identidad, organización y referencias compartidas

23 tablas:

- `core.organizations`
- `core.users`
- `core.recintos`
- `core.org_authorizations`
- `core.permissions`
- `core.roles`
- `core.role_permissions`
- `core.role_conflicts`
- `core.memberships`
- `core.invitations`
- `core.sessions`
- `core.mfa_factors`
- `core.recovery_codes`
- `core.login_attempts`
- `core.recovery_requests`
- `core.recovery_attempts`
- `core.access_grants`
- `core.parties`
- `core.uom`
- `core.currencies`
- `core.exchange_rates`
- `core.holidays`
- `core.number_sequences`

Responsabilidades transversales:

- RLS y contexto de organización y recinto.
- Segregación de funciones mediante `core.role_conflicts`.
- MFA, recuperación, sesiones y límites de intento.
- Unidades, monedas, tasas manuales con fuente y feriados.
- Directorio de terceros y secuencias de códigos.

### `docs` · documentos y evidencias

6 tablas:

- `docs.document_types`
- `docs.retention_policies`
- `docs.documents`
- `docs.document_versions`
- `docs.document_links`
- `docs.evidence_reviews`

Responsabilidades:

- Tipo documental y requisitos de vigencia.
- Documento lógico separado de sus versiones.
- Hash SHA-256 y referencia de almacenamiento.
- Retención, observación, aprobación y revocación.
- Vínculo de un documento con una entidad de negocio.

### `ops` · operación técnica, auditoría y reportes

19 tablas:

- `ops.audit_events`
- `ops.audit_seals`
- `ops.outbox_events`
- `ops.inbox_events`
- `ops.internal_jobs`
- `ops.idempotency_keys`
- `ops.notifications`
- `ops.incident_reports`
- `ops.sla_policies`
- `ops.support_tickets`
- `ops.ticket_messages`
- `ops.help_articles`
- `ops.local_observations`
- `ops.report_runs`
- `ops.report_exports`
- `ops.reconciliation_items`
- `ops.reconciliation_checks`
- `ops.pilots`
- `ops.pilot_decisions`

Responsabilidades:

- Bitácora append-only y sellos encadenados.
- Entrega idempotente de eventos.
- Reintentos y trabajos internos.
- Incidentes, observaciones, soporte y SLA.
- Informes con corte y archivos exportados.
- Conciliaciones y aceptación de piloto.

## 6.3 Tablas propias del motor AGD

Esquema `agd`, 24 tablas:

- `agd.agd_sites`
- `agd.deposit_contracts`
- `agd.contract_rates`
- `agd.inbound_orders`
- `agd.inbound_lines`
- `agd.reception_acts`
- `agd.custody_records`
- `agd.custody_inspections`
- `agd.discrepancies`
- `agd.custody_reconciliations`
- `agd.custody_reservations`
- `agd.custody_charges`
- `agd.release_orders`
- `agd.release_lines`
- `agd.eligibility_checks`
- `agd.release_waivers`
- `agd.release_authorizations`
- `agd.delivery_acts`
- `agd.gate_passes`
- `agd.delivery_reversals`
- `agd.transfer_intakes`
- `agd.deposit_certificates`
- `agd.pledges`
- `agd.title_events`

Regla de autoridad:

- AGD mantiene contrato, custodia, cargos, títulos, salida y recepción jurídica.
- AGD no reemplaza el kardex WMS.
- AGD recibe transferencias del TOS y conserva discrepancias de conciliación.

## 6.4 Tablas propias del WMS

Esquema `wms`, 12 tablas:

- `wms.warehouses`
- `wms.zones`
- `wms.locations`
- `wms.items`
- `wms.receipts`
- `wms.receipt_lines`
- `wms.receipt_counts`
- `wms.lots`
- `wms.handling_units`
- `wms.stock_moves`
- `wms.reservations`
- `wms.quarantine_cases`

Regla de autoridad:

- `wms.stock_moves` es el kardex inalterable.
- `wms.handling_units.quantity` debe coincidir con el kardex al cerrar la transacción.
- Las reservas reducen disponibilidad comercial, no cambian la cantidad física.
- Una cuarentena bloquea una unidad hasta resolución autorizada.

## 6.5 Tablas propias del motor aduanero

Esquema `customs`, 18 tablas:

- `customs.mandates`
- `customs.customs_cases`
- `customs.bills_of_lading`
- `customs.custody_dossiers`
- `customs.regime_rule_versions`
- `customs.regime_requirements`
- `customs.permit_requirements`
- `customs.case_requirements`
- `customs.manifests`
- `customs.customs_declaration_refs`
- `customs.declaration_lines`
- `customs.official_status_events`
- `customs.clearance_evidence`
- `customs.clearance_usages`
- `customs.customs_holds`
- `customs.case_discrepancies`
- `customs.non_subject_declarations`
- `customs.case_history`

## 6.6 Tablas propias del motor fiscal

Esquema `fiscal`, 12 tablas:

- `fiscal.tax_rule_versions`
- `fiscal.liquidation_runs`
- `fiscal.liquidation_lines`
- `fiscal.obligations`
- `fiscal.fiscal_evidence`
- `fiscal.tax_payment_links`
- `fiscal.exemptions`
- `fiscal.authority_requests`
- `fiscal.withholdings`
- `fiscal.tax_books`
- `fiscal.tax_book_entries`
- `fiscal.tax_returns`

## 6.7 Tablas propias del ERP, pagos y compras

Esquema `erp`, 22 tablas:

- `erp.accounting_periods`
- `erp.accounts`
- `erp.cost_centers`
- `erp.posting_rules`
- `erp.journal_entries`
- `erp.journal_lines`
- `erp.invoices`
- `erp.invoice_lines`
- `erp.bank_accounts`
- `erp.payment_intents`
- `erp.payments`
- `erp.payment_allocations`
- `erp.bank_statement_lines`
- `erp.reconciliation_lines`
- `erp.approval_limits`
- `erp.purchase_requests`
- `erp.purchase_orders`
- `erp.purchase_order_lines`
- `erp.acceptances`
- `erp.vendor_bills`
- `erp.payment_orders`
- `erp.budgets`

## 6.8 Tablas propias del marketplace

Esquema `market`, 25 tablas:

- `market.categories`
- `market.seller_profiles`
- `market.catalog_items`
- `market.catalog_variants`
- `market.listings`
- `market.listing_categories`
- `market.price_lists`
- `market.offers`
- `market.availability_slots`
- `market.favorites`
- `market.rfqs`
- `market.rfq_invitations`
- `market.quotations`
- `market.quotation_lines`
- `market.carts`
- `market.cart_items`
- `market.orders`
- `market.seller_orders`
- `market.order_items`
- `market.executions`
- `market.commission_rules`
- `market.settlements`
- `market.commissions`
- `market.reviews`
- `market.disputes`

Clasificación funcional:

- Catálogo y publicaciones: `categories`, `catalog_items`, `catalog_variants`, `listings`, `listing_categories`.
- Precios y capacidad: `price_lists`, `offers`, `availability_slots`.
- Contratación: `rfqs`, `rfq_invitations`, `quotations`, `quotation_lines`, `carts`, `cart_items`, `orders`, `seller_orders`, `order_items`.
- Ejecución y relación comercial: `executions`, `commission_rules`, `settlements`, `commissions`, `reviews`, `disputes`.
- Usuario: `favorites`.

## 6.9 Tablas propias del TOS y terminal

Esquema `tos`, 25 tablas:

- `tos.terminals`
- `tos.berths`
- `tos.vessels`
- `tos.vessel_calls`
- `tos.berth_plans`
- `tos.equipment`
- `tos.equipment_inspections`
- `tos.equipment_jobs`
- `tos.qualifications`
- `tos.stowage_plans`
- `tos.containers`
- `tos.container_visits`
- `tos.cargo_operations`
- `tos.yard_blocks`
- `tos.yard_slots`
- `tos.yard_placements`
- `tos.gate_windows`
- `tos.gate_appointments`
- `tos.gate_events`
- `tos.weighings`
- `tos.eir_records`
- `tos.container_holds`
- `tos.gate_assignments`
- `tos.transfer_orders`
- `tos.transfer_discrepancies`

## 6.10 Tablas propias del LMS

Esquema `lms`, 17 tablas:

- `lms.courses`
- `lms.course_versions`
- `lms.lessons`
- `lms.assessments`
- `lms.cohorts`
- `lms.enrollments`
- `lms.learning_routes`
- `lms.route_courses`
- `lms.learning_progress`
- `lms.questions`
- `lms.attempts`
- `lms.training_certificates`
- `lms.competency_records`
- `lms.job_positions`
- `lms.position_competencies`
- `lms.position_assignments`
- `lms.task_requirements`

## 6.11 Vistas derivadas

Las migraciones definen 10 vistas para lectura calculada:

- `core.organization_directory`
- `docs.release_versions`
- `customs.release_conditions`
- `customs.transport_differences`
- `fiscal.evidence_state`
- `fiscal.assessment_coverage`
- `fiscal.case_condition`
- `erp.billable`
- `erp.budget_execution`
- `lms.pending_seats`

Las vistas de condiciones de liberación y cobertura no reciben escrituras de la interfaz. Se calculan con `security_invoker` y heredan el contexto de acceso.

---

## 6.12 Diferencia entre diseño y migración

El inventario anterior refleja las 33 migraciones que existen actualmente en `apps/api/migrations`. Algunos documentos de dominio contienen SQL orientativo para tablas futuras o modelos más amplios que todavía no están migrados. Esos modelos forman parte del diseño funcional, pero no deben confundirse con tablas disponibles en la base local. Para comprobar una tabla implementada, se usa la migración correspondiente y `public.schema_migrations`.

# 7. Relaciones entre actores, motores y datos

| Relación                       | Autoridad         | Registro que conecta                                        |
| ------------------------------ | ----------------- | ----------------------------------------------------------- |
| Cliente compra a prestador     | Marketplace       | Pedido, subpedido y líneas                                  |
| Subpedido AGD inicia operación | Marketplace y AGD | Evento de subpedido confirmado, contrato y orden de ingreso |
| Terminal entrega al AGD        | TOS y AGD         | Orden de transferencia, acta de recepción y discrepancia    |
| WMS informa cantidad física    | WMS               | Lote, HU y movimientos                                      |
| AGD responde por custodia      | AGD               | Registro de custodia, cargos y eventos                      |
| Aduana autoriza evidencia      | Aduana            | Expediente, requisito, levante y retención                  |
| Fiscal aporta obligaciones     | Fiscal            | Liquidación, evidencia y cobertura                          |
| Liberación decide la salida    | AGD release       | Ocho condiciones, autorización, acta y pase                 |
| ERP factura y cobra            | ERP               | Factura, pago, asignación y asiento                         |
| LMS habilita operación         | LMS               | Competencia vigente y requisito de tarea                    |
| Reportes consolidan lectura    | Ops               | Panel, informe, conciliación o piloto                       |

# 8. Reglas de gobierno del ecosistema

## 8.1 Aislamiento

- Cada organización ve sus datos propios y los registros bilaterales permitidos.
- El recinto activo limita las operaciones de alcance recinto.
- Un identificador de otra empresa devuelve 404 uniforme.
- RLS protege la base y los permisos protegen la API.
- Una concesión temporal limita recurso, acción, motivo y vigencia.

## 8.2 Segregación de funciones

- Quien crea no aprueba.
- Quien cuenta no aprueba el ajuste.
- Quien prepara no autoriza el pago.
- Quien prepara una salida no autoriza la salida.
- Jurídico y despacho tienen responsabilidades separadas.
- Un rol de auditoría no participa en la operación que audita.

## 8.3 Inmutabilidad

- Movimientos WMS son append-only.
- Asientos contabilizados se revierten con otro asiento.
- Evidencias de auditoría se sellan en cadena.
- Versiones documentales no se reemplazan físicamente.
- Un informe con corte conserva parámetros, filas y hash.

## 8.4 Estados y desconocimiento

- `desconocido` no equivale a `cumple`.
- Un documento vencido, revocado u observado deja de cubrir un requisito.
- Una discrepancia abierta permanece visible hasta resolución o decisión documentada.
- La falta de fuente se muestra como **Sin fuente**, no como cero.
- La ausencia de observaciones se muestra como **Sin muestra**, no como cumplimiento.

## 8.5 Continuidad

- RPO objetivo: 15 minutos para base y archivos.
- RTO objetivo: 4 horas para operar.
- WAL continuo y base física verificable con `pg_verifybackup`.
- Archivos inmutables copiados a segunda ubicación.
- Simulacro trimestral y verificación del hash de todos los archivos referenciados.
- La ubicación definitiva de copias depende de D5 y debe ser independiente del servidor principal.

---

# 9. Estado de implementación y pendientes

## Implementado y probado

- E0 y E1 de identidad, documentos, auditoría y aislamiento.
- E2 de marketplace, cotizaciones, carrito, pedidos, soporte y ayuda.
- E3 de contratos, recepción, WMS, custodia, reservas, cargos y conciliación.
- E4 de aduana, fiscal, liberación, retenciones, puerta y despacho.
- E5 de facturación, cobros, asientos, conciliación, compras y presupuesto con alcance piloto.
- E6 de terminal, patio, citas, puerta, pesaje y transferencias.
- E7 de cursos, matrícula, evaluaciones, constancias y competencias.
- E8 de reportes, paneles, conciliaciones, piloto, copias y pruebas de carga.
- Portal público rediseñado con directorio de motores y paneles.
- Paneles agrupados por bloqueos, vencimientos, aprobaciones y estado operativo.

## Pendientes para aceptación del piloto

- Validar la matriz de permisos con el cliente.
- Confirmar D5, D11, D14 y decisiones jurídicas J1 a J6.
- Ejecutar GOB-DEMO-001 completo desde la interfaz con datos sintéticos y luego con alcance piloto.
- Validar la prueba de carga en infraestructura representativa. Las ejecuciones locales mostraron p95 superior a los objetivos.
- Confirmar el almacenamiento de respaldo de producción y el simulacro con volumen representativo.
- Ejecutar el levantamiento de campo y aprobar formularios, recintos, responsables y documentos maestros del piloto.
- Decidir si el lago de datos se construye después de una pregunta analítica que los reportes no resuelvan.

## Referencias operativas

- [Plan de etapas](03-etapas.md)
- [Decisiones pendientes](05-pendientes-y-decisiones.md)
- [Caso GOB-DEMO-001](07-caso-de-aceptacion.md)
- [Guía de recuperación](recuperacion.md)
- [Prueba de carga](prueba-de-carga.md)
- [Arquitectura](01-arquitectura-y-convenciones.md)
