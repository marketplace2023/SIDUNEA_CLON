# Roles y permisos

Define quién puede hacer qué. Los datos están en dos archivos que la etapa E0 carga tal cual en la base: [`roles.csv`](anexos/roles.csv) y [`permisos.csv`](anexos/permisos.csv). Las tablas de este documento se generaron a partir de ellos.

Los 35 perfiles y sus rutas vienen de RE-001 pp. 32–33. Las fuentes no traen una matriz de permisos: **la asignación es una propuesta** y debe validarla el cliente antes de terminar E1. Hasta entonces se carga la propuesta; cambiarla es editar un archivo, no programar ([D14](05-pendientes-y-decisiones.md)).

## Cómo se decide un acceso

Una acción se permite solo si se cumplen las cinco comprobaciones, en este orden:

1. **Sesión** vigente, con segundo factor si el rol lo exige.
2. **Permiso** en alguno de los roles activos del usuario, para la organización y el recinto seleccionados.
3. **Fila visible** según la clase de acceso de la tabla ([aislamiento](01-arquitectura-y-convenciones.md#3-aislamiento-entre-organizaciones)).
4. **Lado correcto**: la empresa activa actúa en el papel que el permiso exige (tabla siguiente). Si no, 403 `NOT_RECORD_OWNER`.
5. **Regla del registro**: estado correcto y persona distinta cuando la acción es una revisión.

El permiso dice qué puede hacer una persona. La clase de acceso dice sobre qué datos. Tener `customs.case.read` no abre los expedientes de otra empresa.

Dos empresas pueden ver el mismo registro y tener personal con el mismo permiso. El contador del cliente no debe aprobar el pago que su empresa dice haber hecho. Por eso cada permiso indica sobre qué registros vale, en la columna `acts_on`:

| `acts_on`      | Puede actuar                                                       | Permisos                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `propia`       | Solo la empresa dueña del registro (`organization_id`)             | Todos los críticos, salvo los de las filas siguientes                                                                                                                                              |
| `revision`     | La dueña, o quien recibió de ella una concesión de tipo `revision` | `docs.evidence.review`, `market.dispute.manage`                                                                                                                                                    |
| `plataforma`   | Personal de la plataforma, en modo `platform`                      | `identity.org.verify`, `identity.authorization.review`, `identity.recovery.approve`, `identity.catalog.manage`, `docs.type.manage`, `ops.job.manage`, `ops.help.manage`, `market.listing.moderate` |
| `participante` | Cualquiera de las partes que ve el registro                        | Los permisos no críticos                                                                                                                                                                           |

## Perfiles

| Perfil | Código del rol       | Nombre                             | Ruta principal                 | Alcance      | Segundo factor | Etapa |
| ------ | -------------------- | ---------------------------------- | ------------------------------ | ------------ | -------------- | ----- |
| PR-001 | `comprador`          | Comprador, importador o exportador | `/app/compras`                 | organizacion | No             | E2    |
| PR-002 | `depositante`        | Depositante o consignatario        | `/app/depositos`               | organizacion | No             | E3    |
| PR-003 | `vendedor`           | Vendedor o prestador               | `/app/ventas`                  | organizacion | No             | E2    |
| PR-004 | `transportista`      | Transportista                      | `/app/transporte`              | organizacion | No             | E6    |
| PR-005 | `agente_aduanal`     | Agente aduanal                     | `/app/aduanas`                 | organizacion | Sí             | E4    |
| PR-006 | `operador_logistico` | Operador logístico                 | `/app/logistica`               | organizacion | No             | E2    |
| PR-007 | `acreedor`           | Acreedor prendario autorizado      | `/app/garantias`               | organizacion | Sí             | E5    |
| PR-008 | `alumno`             | Alumno                             | `/app/aprendizaje`             | organizacion | No             | E7    |
| PR-009 | `instructor`         | Instructor                         | `/app/instructor`              | organizacion | No             | E7    |
| PR-010 | `academia`           | Academia                           | `/app/academia`                | organizacion | No             | E7    |
| PR-011 | `agd_gerente`        | Gerente AGD                        | `/app/agd/gerencia`            | organizacion | Sí             | E3    |
| PR-012 | `agd_operaciones`    | Jefe de operaciones AGD            | `/app/agd/operaciones`         | recinto      | Sí             | E3    |
| PR-013 | `agd_recepcion`      | Recepcionista AGD                  | `/app/agd/recepcion`           | recinto      | No             | E3    |
| PR-014 | `agd_custodio`       | Custodio AGD                       | `/app/agd/custodia`            | recinto      | No             | E3    |
| PR-015 | `agd_certificados`   | Oficial de certificados AGD        | `/app/agd/titulos`             | organizacion | Sí             | E5    |
| PR-016 | `agd_juridico`       | Jurídico y cumplimiento AGD        | `/app/agd/juridico`            | organizacion | Sí             | E3    |
| PR-017 | `agd_comercial`      | Comercial AGD                      | `/app/agd/comercial`           | organizacion | No             | E3    |
| PR-018 | `finanzas`           | Caja y finanzas AGD o prestador    | `/app/agd/finanzas`            | organizacion | Sí             | E3    |
| PR-019 | `agd_despacho`       | Despacho AGD                       | `/app/agd/despacho`            | recinto      | Sí             | E4    |
| PR-020 | `agd_puerta`         | Vigilancia y puerta AGD            | `/app/agd/gate`                | recinto      | No             | E4    |
| PR-021 | `agd_auditor`        | Auditor AGD                        | `/app/agd/auditoria`           | organizacion | Sí             | E3    |
| PR-022 | `agd_hse`            | Mantenimiento y HSE AGD            | `/app/agd/hse`                 | recinto      | No             | E3    |
| PR-023 | `tos_planificador`   | Planificador TOS                   | `/app/tos/plan`                | recinto      | No             | E6    |
| PR-024 | `tos_patio`          | Operador de patio TOS              | `/app/tos/patio`               | recinto      | No             | E6    |
| PR-025 | `tos_puerta`         | Operador de puerta TOS             | `/app/tos/gate`                | recinto      | No             | E6    |
| PR-026 | `wms_supervisor`     | Supervisor WMS                     | `/app/wms/supervisor`          | recinto      | Sí             | E3    |
| PR-027 | `wms_operario`       | Operario WMS                       | `/app/wms/operacion`           | recinto      | No             | E3    |
| PR-028 | `aduana_coordinador` | Coordinador aduanero               | `/app/aduanas/coordinacion`    | organizacion | Sí             | E4    |
| PR-029 | `erp_contador`       | Contador ERP                       | `/app/erp/contabilidad`        | organizacion | Sí             | E4    |
| PR-030 | `org_admin`          | Administrador de organización      | `/app/organizacion`            | organizacion | Sí             | E1    |
| PR-031 | `moderador`          | Moderador del marketplace          | `/app/moderacion`              | plataforma   | Sí             | E2    |
| PR-032 | `soporte`            | Soporte                            | `/app/soporte`                 | plataforma   | Sí             | E2    |
| PR-033 | `ti`                 | Administrador técnico              | `/app/ti`                      | plataforma   | Sí             | E1    |
| PR-034 | `superadmin`         | Superadministrador                 | `/app/administracion`          | plataforma   | Sí             | E1    |
| PR-035 | `revisor_documental` | Revisor documental autorizado      | `/app/revision-documental`     | organizacion | Sí             | E1    |
| PR-036 | `naviera`            | Naviera, aerolínea o porteador     | `/app/manifiestos`             | organizacion | No             | E4    |
| PR-037 | `riesgo_aduanero`    | Administrador de riesgo aduanero   | `/app/aduanas/selectividad`    | organizacion | Sí             | E4    |
| PR-038 | `reconocedor`        | Reconocedor aduanero               | `/app/aduanas/reconocimientos` | organizacion | Sí             | E4    |
| PR-039 | `resguardo`          | Resguardo aduanero                 | `/app/aduanas/resguardo`       | recinto      | Sí             | E4    |

- **Etapa** es la primera en la que el perfil tiene trabajo. Algunos reciben más funciones después.
- Todos los usuarios comparten `/app/overview`, `/app/notificaciones`, `/app/documentos`, `/app/soporte` y `/app/configuracion`.
- **Alcance `recinto`:** la membresía debe indicar un recinto. **`organizacion`:** vale para toda la empresa. **`plataforma`:** solo existe en la organización que administra el sistema.
- Las fuentes describen PR-018 solo para el AGD. Se extiende a los demás prestadores, porque cada uno factura lo suyo. La ruta no cambia.
- `/app/soporte` aparece en las fuentes con dos usos. Muestra la vista de agente a PR-032 y la de solicitante a los demás.
- El administrador técnico (PR-033) no tiene ningún permiso financiero ni operativo. El superadministrador (PR-034) configura, pero no ve operaciones de clientes sin una concesión temporal.

## Permisos por módulo

Los permisos **críticos** exigen que la persona tenga activo el segundo factor. Autorizar una salida y autorizar un pago a terceros exigen además haberlo verificado en los últimos 15 minutos.

### Identidad

| Permiso                         | Permite                                              | Crítico | Perfiles           |
| ------------------------------- | ---------------------------------------------------- | ------- | ------------------ |
| `identity.org.manage`           | Editar los datos de la empresa y enviarla a revisión | No      | 030                |
| `identity.org.verify`           | Verificar, observar o suspender empresas             | Sí      | 034                |
| `identity.member.read`          | Ver miembros y roles                                 | No      | 030, 011, 021, 034 |
| `identity.member.manage`        | Invitar, asignar rol y revocar                       | Sí      | 030                |
| `identity.recinto.manage`       | Administrar recintos y cargar habilitaciones         | No      | 030                |
| `identity.authorization.review` | Revisar habilitaciones de recintos                   | Sí      | 034                |
| `identity.grant.manage`         | Conceder y revocar acceso temporal                   | Sí      | 030                |
| `identity.recovery.approve`     | Aprobar la recuperación de una cuenta                | Sí      | 034                |
| `identity.catalog.manage`       | Mantener unidades, monedas, tasas y feriados         | Sí      | 034                |

### Documentos

| Permiso                | Permite                                            | Crítico | Perfiles                                                                                                                              |
| ---------------------- | -------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `docs.document.read`   | Consultar documentos vinculados a lo que puede ver | No      | Todos                                                                                                                                 |
| `docs.document.create` | Cargar documentos y versiones                      | No      | 001, 002, 003, 004, 005, 006, 009, 010, 011, 012, 013, 014, 015, 016, 017, 018, 019, 022, 023, 024, 025, 026, 028, 029, 030, 034, 035 |
| `docs.evidence.review` | Aprobar, observar o revocar una evidencia          | Sí      | 016, 028, 034, 035                                                                                                                    |
| `docs.type.manage`     | Mantener tipos documentales y retención            | Sí      | 034                                                                                                                                   |

### Operación interna

| Permiso                  | Permite                                | Crítico | Perfiles                                                                  |
| ------------------------ | -------------------------------------- | ------- | ------------------------------------------------------------------------- |
| `ops.audit.read`         | Consultar y exportar la bitácora       | Sí      | 021, 030, 033, 034                                                        |
| `ops.incident.create`    | Registrar un incidente                 | No      | 011, 012, 013, 014, 019, 022, 026, 030, 032, 033, 034                     |
| `ops.incident.manage`    | Asignar y cerrar incidentes            | Sí      | 011, 030, 033                                                             |
| `ops.observation.create` | Registrar una lectura manual           | No      | 013, 014, 022, 024, 026, 027                                              |
| `ops.job.manage`         | Reintentar eventos y trabajos fallidos | Sí      | 033                                                                       |
| `ops.message.read`       | Ver y contestar mensajes electrónicos  | No      | 002, 004, 011, 012, 013, 018, 019, 021, 023, 024, 025, 028, 029, 030, 036 |
| `ops.ticket.manage`      | Atender solicitudes de soporte         | Sí      | 032                                                                       |
| `ops.help.manage`        | Escribir y publicar artículos de ayuda | Sí      | 032, 034                                                                  |
| `ops.reconcile.manage`   | Explicar diferencias de conciliación   | Sí      | 011, 012, 026, 029                                                        |
| `ops.lake.approve`       | Aprobar un lote del lago               | Sí      | 021, 034                                                                  |

### Marketplace

| Permiso                     | Permite                                      | Crítico | Perfiles                                              |
| --------------------------- | -------------------------------------------- | ------- | ----------------------------------------------------- |
| `market.seller.manage`      | Editar el perfil público del prestador       | No      | 030, 003                                              |
| `market.listing.manage`     | Crear y enviar publicaciones                 | No      | 003, 010, 017                                         |
| `market.listing.moderate`   | Aprobar, rechazar o suspender publicaciones  | Sí      | 031                                                   |
| `market.price.manage`       | Crear y activar listas de precios            | No      | 003, 010, 017                                         |
| `market.rfq.create`         | Solicitar cotizaciones                       | No      | 001, 002, 006                                         |
| `market.quotation.issue`    | Responder solicitudes                        | No      | 003, 010, 017                                         |
| `market.quotation.accept`   | Aceptar una cotización                       | No      | 001, 002, 006                                         |
| `market.cart.manage`        | Usar el carrito                              | No      | 001, 002, 006                                         |
| `market.order.confirm`      | Confirmar pedidos a nombre de la empresa     | No      | 001, 002, 006                                         |
| `market.order.read`         | Ver pedidos y subpedidos propios             | No      | 001, 002, 003, 004, 006, 010, 011, 017, 018, 029, 030 |
| `market.order.cancel`       | Cancelar un subpedido                        | No      | 001, 002, 003, 006, 017                               |
| `market.execution.register` | Registrar la ejecución de un servicio propio | No      | 003, 017                                              |
| `market.execution.accept`   | Aceptar u observar un servicio recibido      | No      | 001, 002, 006                                         |
| `market.review.create`      | Publicar una reseña verificada               | No      | 001, 002, 006                                         |
| `market.dispute.manage`     | Resolver disputas y reseñas denunciadas      | Sí      | 031                                                   |
| `market.settlement.review`  | Revisar liquidaciones a prestadores          | Sí      | 029                                                   |

### Depósito, títulos y liberación

| Permiso                   | Permite                                     | Crítico | Perfiles                                              |
| ------------------------- | ------------------------------------------- | ------- | ----------------------------------------------------- |
| `agd.site.manage`         | Configurar sitio y capacidad                | Sí      | 011, 012                                              |
| `agd.contract.read`       | Ver contratos y cargos propios              | No      | 002, 011, 012, 013, 014, 015, 016, 017, 018, 021      |
| `agd.contract.draft`      | Preparar contratos                          | No      | 017                                                   |
| `agd.contract.approve`    | Aprobar contratos                           | Sí      | 011, 016                                              |
| `agd.inbound.create`      | Preparar órdenes de ingreso                 | No      | 002, 012, 013                                         |
| `agd.inbound.authorize`   | Autorizar ingresos y programar servicios    | Sí      | 012                                                   |
| `agd.custody.read`        | Ver recepciones y custodia                  | No      | 002, 011, 012, 013, 014, 016, 019, 021, 022, 026, 028 |
| `agd.gate.operate`        | Registrar llegadas y salidas por puerta     | No      | 013, 020                                              |
| `agd.exit.read`           | Ver los vehículos en control de salida      | No      | 011, 012, 013, 016, 019, 020, 021, 028, 039           |
| `agd.cini.record`         | Registrar pesaje y escaneo del CINI         | No      | 039                                                   |
| `agd.exit.control`        | Cotejar un vehículo y retenerlo             | Sí      | 039                                                   |
| `agd.reception.confirm`   | Confirmar la recepción y emitir el acta     | No      | 013                                                   |
| `agd.discrepancy.resolve` | Resolver diferencias                        | Sí      | 012, 016                                              |
| `agd.inspection.create`   | Inspeccionar mercancía                      | No      | 014, 022                                              |
| `agd.service.request`     | Solicitar un servicio adicional             | No      | 002, 012, 017                                         |
| `agd.charge.manage`       | Calcular y aprobar cargos                   | Sí      | 018                                                   |
| `agd.title.prepare`       | Preparar certificados y prendas en borrador | Sí      | 015                                                   |
| `agd.title.read`          | Ver certificados y prendas                  | No      | 002, 007, 011, 015, 016, 021                          |
| `agd.title.approve`       | Emitir certificados y liberar prendas       | Sí      | 016                                                   |
| `agd.release.read`        | Ver órdenes de salida y sus condiciones     | No      | 002, 011, 012, 016, 019, 021, 028                     |
| `agd.release.request`     | Solicitar o cancelar una salida             | No      | 002, 012, 019                                         |
| `agd.release.waive`       | Aprobar una justificación de «no aplica»    | Sí      | 016                                                   |
| `agd.release.authorize`   | Autorizar una salida                        | Sí      | 011, 012                                              |
| `agd.dispatch.execute`    | Preparar y entregar                         | Sí      | 019                                                   |

### Almacén

| Permiso                  | Permite                           | Crítico | Perfiles                                    |
| ------------------------ | --------------------------------- | ------- | ------------------------------------------- |
| `wms.layout.manage`      | Configurar zonas y ubicaciones    | Sí      | 026                                         |
| `wms.stock.read`         | Consultar existencias y kardex    | No      | 002, 011, 012, 013, 014, 019, 021, 026, 027 |
| `wms.receipt.count`      | Contar una recepción              | No      | 027                                         |
| `wms.stock.move`         | Ubicar, mover, dividir y reponer  | No      | 026, 027                                    |
| `wms.quarantine.open`    | Enviar a cuarentena               | No      | 014, 022, 026, 027                          |
| `wms.quarantine.resolve` | Resolver una cuarentena           | Sí      | 012, 026                                    |
| `wms.count.manage`       | Abrir y cerrar conteos            | Sí      | 026                                         |
| `wms.count.execute`      | Contar existencias                | No      | 027                                         |
| `wms.adjustment.request` | Solicitar un ajuste de inventario | No      | 014, 026                                    |
| `wms.adjustment.approve` | Aprobar ajustes de inventario     | Sí      | 011, 012                                    |
| `wms.outbound.execute`   | Preparar, empacar y pesar         | No      | 027                                         |

### Aduana

| Permiso                      | Permite                                                           | Crítico | Perfiles                                         |
| ---------------------------- | ----------------------------------------------------------------- | ------- | ------------------------------------------------ |
| `customs.case.read`          | Ver expedientes autorizados                                       | No      | 002, 005, 011, 012, 016, 019, 021, 028, 037, 038 |
| `customs.case.create`        | Abrir un expediente                                               | No      | 005, 028                                         |
| `customs.case.edit`          | Completar transporte, declaración y requisitos                    | No      | 005, 028                                         |
| `customs.case.review`        | Revisar el expediente y sus evidencias                            | Sí      | 016, 028                                         |
| `customs.evidence.record`    | Registrar pagos y transcribir hechos oficiales                    | No      | 005, 028                                         |
| `customs.mandate.create`     | Otorgar un mandato a un agente aduanal                            | No      | 001, 002, 030                                    |
| `customs.mandate.review`     | Revisar mandatos de agentes                                       | Sí      | 016                                              |
| `customs.hold.place`         | Registrar una retención                                           | Sí      | 016, 028                                         |
| `customs.hold.lift`          | Levantar una retención de mercancía o de vehículo                 | Sí      | 016, 028                                         |
| `customs.catalog.manage`     | Configurar regímenes y requisitos                                 | Sí      | 016                                              |
| `customs.risk.read`          | Consultar la matriz de riesgo, los canales y las multas           | No      | 016, 021, 028, 037, 038                          |
| `customs.risk.manage`        | Preparar la matriz, asignar reconocedor y hacer control posterior | Sí      | 037                                              |
| `customs.risk.approve`       | Publicar la matriz de riesgo                                      | Sí      | 016                                              |
| `customs.inspection.perform` | Levantar el acta y corregir la DUA                                | Sí      | 038                                              |
| `customs.fine.decide`        | Emitir o desestimar multas aduaneras                              | Sí      | 016                                              |
| `customs.transit.validate`   | Validar la salida y la llegada de un tránsito                     | Sí      | 028, 038                                         |
| `customs.reshipment.decide`  | Decidir el reembarque de bultos sobrantes                         | Sí      | 023                                              |
| `customs.manifest.read`      | Consultar manifiestos de carga                                    | No      | 006, 023, 024, 036                               |
| `customs.manifest.file`      | Registrar, transmitir y confirmar manifiestos                     | No      | 036                                              |
| `customs.manifest.house`     | Desconsolidar conocimientos asignados                             | No      | 006                                              |

### Fiscal

| Permiso                  | Permite                                           | Crítico | Perfiles                          |
| ------------------------ | ------------------------------------------------- | ------- | --------------------------------- |
| `fiscal.record.read`     | Ver cálculos, evidencias y libros                 | No      | 002, 011, 016, 018, 021, 028, 029 |
| `fiscal.rule.draft`      | Preparar reglas tributarias                       | No      | 029                               |
| `fiscal.rule.approve`    | Aprobar reglas tributarias                        | Sí      | 016                               |
| `fiscal.liquidation.run` | Calcular una liquidación referencial              | No      | 005, 028, 029                     |
| `fiscal.evidence.record` | Registrar evidencias fiscales                     | No      | 018, 028, 029                     |
| `fiscal.evidence.review` | Revisar evidencias y confirmar pagos de boletines | Sí      | 016, 028, 029                     |
| `fiscal.book.close`      | Cerrar libros fiscales                            | Sí      | 029                               |

### ERP

| Permiso                | Permite                                        | Crítico | Perfiles                |
| ---------------------- | ---------------------------------------------- | ------- | ----------------------- |
| `erp.ledger.read`      | Ver facturas, asientos y saldos de la empresa  | No      | 011, 018, 021, 029, 030 |
| `erp.account.manage`   | Configurar cuentas, centros y reglas contables | Sí      | 029                     |
| `erp.invoice.create`   | Preparar facturas administrativas              | No      | 018                     |
| `erp.invoice.issue`    | Emitir facturas y notas                        | Sí      | 018                     |
| `erp.purchase.request` | Solicitar compras                              | No      | 011, 012, 022, 026, 029 |
| `erp.purchase.approve` | Aprobar compras y facturas de proveedor        | Sí      | 011, 030                |
| `erp.entry.post`       | Contabilizar y revertir asientos               | Sí      | 029                     |
| `erp.period.close`     | Cerrar períodos                                | Sí      | 029                     |

### Pagos

| Permiso                    | Permite                           | Crítico | Perfiles           |
| -------------------------- | --------------------------------- | ------- | ------------------ |
| `payments.evidence.create` | Registrar un comprobante de pago  | No      | 001, 002, 006, 018 |
| `payments.payment.review`  | Aprobar y aplicar pagos recibidos | Sí      | 018, 029           |
| `payments.bank.reconcile`  | Cargar extractos y conciliar      | Sí      | 029                |
| `payments.order.prepare`   | Preparar pagos a terceros         | No      | 018                |
| `payments.order.authorize` | Autorizar pagos a terceros        | Sí      | 011, 030           |

### Terminal

| Permiso              | Permite                               | Crítico | Perfiles           |
| -------------------- | ------------------------------------- | ------- | ------------------ |
| `tos.operation.read` | Ver la operación de la terminal       | No      | 004, 023, 024, 025 |
| `tos.call.manage`    | Registrar escalas                     | No      | 023                |
| `tos.berth.plan`     | Planificar muelles                    | No      | 023                |
| `tos.berth.approve`  | Aprobar planes de muelle              | Sí      | 030                |
| `tos.job.manage`     | Asignar equipos y trabajos            | No      | 023                |
| `tos.cargo.operate`  | Registrar carga y descarga            | No      | 024                |
| `tos.yard.operate`   | Ubicar y mover contenedores           | No      | 024                |
| `tos.gate.book`      | Reservar citas de camión              | No      | 004, 023           |
| `tos.gate.operate`   | Registrar entradas, salidas y pesajes | No      | 025                |
| `tos.hold.place`     | Retener o levantar un contenedor      | Sí      | 030                |

### Formación

| Permiso                   | Permite                                   | Crítico | Perfiles                          |
| ------------------------- | ----------------------------------------- | ------- | --------------------------------- |
| `lms.record.read`         | Ver matrículas, resultados y competencias | No      | 008, 009, 010, 011, 012, 026, 030 |
| `lms.course.author`       | Escribir cursos y evaluaciones            | No      | 009, 010                          |
| `lms.course.publish`      | Publicar una versión                      | No      | 010                               |
| `lms.enrollment.manage`   | Matricular personas                       | No      | 010, 030                          |
| `lms.attempt.grade`       | Calificar evaluaciones                    | No      | 009                               |
| `lms.certificate.revoke`  | Revocar constancias                       | No      | 010                               |
| `lms.competency.validate` | Validar o revocar competencias            | Sí      | 011, 026, 030                     |

## Separación de funciones

Hay dos niveles. El primero impide que una misma persona reúna roles incompatibles. El segundo impide que actúe dos veces sobre el mismo registro, aunque su rol se lo permita.

### Roles que no puede tener la misma persona en la misma empresa

Se cargan en `core.role_conflicts` desde [`conflictos-roles.csv`](anexos/conflictos-roles.csv). Asignar el segundo rol responde 422 `ROLE_CONFLICT`.

| Rol A                     | Rol B                                                               | Motivo                                                                                        |
| ------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 019 Despacho              | 011 Gerente AGD, 012 Operaciones                                    | Quien entrega no autoriza la salida                                                           |
| 019 Despacho              | 016 Jurídico                                                        | Quien entrega no levanta retenciones                                                          |
| 016 Jurídico              | 011 Gerente AGD, 012 Operaciones                                    | Quien justifica una condición no autoriza la salida                                           |
| 027 Operario WMS          | 011 Gerente AGD, 012 Operaciones, 026 Supervisor WMS                | Quien cuenta no aprueba el ajuste                                                             |
| 018 Finanzas              | 011 Gerente AGD, 030 Administrador de organización                  | Quien prepara un pago no lo autoriza                                                          |
| 005 Agente aduanal        | 028 Coordinador aduanero                                            | Quien prepara el expediente no lo revisa                                                      |
| 015 Certificados          | 016 Jurídico                                                        | Quien prepara un título no lo emite                                                           |
| 021 Auditor AGD           | 011 a 020, 022, 026 a 029                                           | La auditoría no participa en la operación                                                     |
| 039 Resguardo             | 019 Despacho, 020 Puerta, 021 Auditor AGD, 028 Coordinador aduanero | Quien controla la salida no entrega, no registra el cruce, no audita ni resuelve la retención |
| 033 Administrador técnico | 031, 034                                                            | El acceso a la infraestructura se separa del gobierno de la plataforma                        |

### Acciones que exigen otra persona

La comprobación se hace en el servicio y también con una restricción `check` en la base de datos.

| Acción                                                  | No puede ser quien…      |
| ------------------------------------------------------- | ------------------------ |
| Verificar una empresa                                   | la envió a revisión      |
| Revisar un documento                                    | lo cargó                 |
| Aprobar una recuperación de cuenta                      | la pidió                 |
| Autorizar una salida                                    | la solicitó              |
| Justificar «no aplica» en un expediente o en una salida | pidió la justificación   |
| Revertir una entrega                                    | entregó                  |
| Aprobar un contrato                                     | lo redactó               |
| Aprobar el vínculo entre custodia y expediente          | lo propuso               |
| Resolver una cuarentena                                 | la abrió                 |
| Aceptar una ejecución                                   | la registró              |
| Revisar una evidencia fiscal o una liquidación          | la registró o la calculó |
| Aprobar una compra                                      | la solicitó o la preparó |
| Levantar una retención                                  | la registró              |
| Confirmar el pago de un boletín                         | lo registró              |
| Resolver la retención de un vehículo                    | la impuso                |
| Aprobar una garantía, un exportador o un producto       | lo registró              |
| Validar la llegada de un tránsito                       | validó la salida         |
| Aprobar un ajuste de inventario                         | lo solicitó              |
| Segundo conteo                                          | hizo el primero          |
| Emitir un certificado                                   | lo preparó               |
| Aprobar un pago recibido                                | registró el comprobante  |
| Autorizar un pago a terceros                            | lo preparó               |
| Aprobar una regla tributaria                            | la redactó               |
| Publicar una edición del arancel                        | la cargó                 |
| Publicar un curso                                       | lo escribió              |
| Promover un lote a Gold                                 | lo preparó               |

Una empresa pequeña puede no tener dos personas para cada revisión. En ese caso invita a una persona externa como miembro, con el rol de revisión y fecha de vencimiento. La regla no se desactiva.
