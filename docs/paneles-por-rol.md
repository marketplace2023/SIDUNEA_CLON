# Paneles por rol

La portada incluye un directorio con los 39 perfiles. Después de iniciar sesión, **Mis roles** muestra las membresías de la organización y el recinto activos. Cada enlace abre el panel de trabajo del perfil. El menú **Paneles** reúne además los diez informes compartidos para los que la sesión tenga permiso.

La selección cambia la vista de trabajo. La autorización de cada consulta y operación sigue dependiendo de los permisos efectivos que devuelve la API para el contexto activo. Si una persona tiene varios roles, conserva los permisos compatibles de esas membresías. La selección de un perfil en la portada nunca asigna un rol.

## Lectura y operación

El botón de prioridad filtra los registros que coinciden con la condición de cada perfil. Las barras agrupan el conjunto consultado por estado. La búsqueda se combina con el filtro seleccionado y **Limpiar filtros** restablece el listado. **Actualizar panel** vuelve a consultar la API. El panel también se actualiza cada minuto mientras está activo.

Las consultas paginadas muestran la primera página del servidor y lo advierten si hay más registros. La tabla divide los resultados en grupos de cinco. Los recuentos se limitan a la muestra consultada. Los formularios debajo del panel usan las validaciones, permisos y controles de estado del módulo correspondiente.

## Matriz de trabajo

| Perfil | Actor                              | Ruta                           | Filtro de prioridad                | Operación                                                                                                     |
| ------ | ---------------------------------- | ------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| PR-001 | Comprador, importador o exportador | `/app/compras`                 | Pedidos en curso                   | Cotiza servicios, confirma pedidos y revisa la ejecución de cada prestador.                                   |
| PR-002 | Depositante o consignatario        | `/app/depositos`               | Contratos vigentes                 | Consulta tus contratos, registra ingresos y solicita la salida de mercancía.                                  |
| PR-003 | Vendedor o prestador               | `/app/ventas`                  | Requieren corrección               | Publica servicios, define tarifas y responde solicitudes de cotización.                                       |
| PR-004 | Transportista                      | `/app/transporte`              | Citas por atender                  | Reserva ventanas de atención y revisa los viajes asignados a tu empresa.                                      |
| PR-005 | Agente aduanal                     | `/app/aduanas`                 | Expedientes observados             | Trabaja con mandatos vigentes, prepara expedientes y registra evidencias fiscales.                            |
| PR-006 | Operador logístico                 | `/app/logistica`               | Por ejecutar                       | Compara propuestas y coordina los pedidos de tu organización con cada prestador.                              |
| PR-007 | Acreedor prendario autorizado      | `/app/garantias`               | Prendas vigentes                   | Consulta los importes, vencimientos y estados de las prendas de tu entidad. La liberación corresponde al AGD. |
| PR-008 | Alumno                             | `/app/aprendizaje`             | Cursos por completar               | Retoma tus lecciones, presenta evaluaciones y consulta tus constancias.                                       |
| PR-009 | Instructor                         | `/app/instructor`              | Versiones en preparación           | Diseña contenidos y evaluaciones, envía versiones a revisión y califica intentos.                             |
| PR-010 | Academia                           | `/app/academia`                | Solicitudes de matrícula           | Revisa versiones de cursos, gestiona cohortes y controla el avance de los alumnos.                            |
| PR-011 | Gerente AGD                        | `/app/agd/gerencia`            | Recintos por habilitar             | Contrasta ocupación y capacidad antes de aprobar contratos o autorizar salidas.                               |
| PR-012 | Jefe de operaciones AGD            | `/app/agd/operaciones`         | Por autorizar                      | Organiza los ingresos del recinto y resuelve discrepancias antes del cierre.                                  |
| PR-013 | Recepcionista AGD                  | `/app/agd/recepcion`           | Esperando recepción                | Verifica las llegadas autorizadas, registra daños y confirma la recepción física.                             |
| PR-014 | Custodio AGD                       | `/app/agd/custodia`            | Lotes con reserva                  | Contrasta lotes y saldos disponibles. Documenta diferencias para su revisión por operaciones.                 |
| PR-015 | Oficial de certificados AGD        | `/app/agd/titulos`             | Certificados en preparación        | Prepara certificados y prendas contra saldos en custodia. Jurídico valida la emisión.                         |
| PR-016 | Jurídico y cumplimiento AGD        | `/app/agd/juridico`            | Pendientes de revisión             | Revisa contratos y evidencias, dictamina sobre títulos y evalúa excepciones de salida.                        |
| PR-017 | Comercial AGD                      | `/app/agd/comercial`           | Contratos por completar            | Convierte pedidos en contratos, completa condiciones y envíalos a aprobación.                                 |
| PR-018 | Caja y finanzas AGD o prestador    | `/app/agd/finanzas`            | Facturas con saldo                 | Revisa facturación, cobros y comprobantes por moneda antes de registrar un pago.                              |
| PR-019 | Despacho AGD                       | `/app/agd/despacho`            | Salidas bloqueadas                 | Comprueba bloqueos, prepara la entrega y ejecuta únicamente salidas autorizadas.                              |
| PR-020 | Vigilancia y puerta AGD            | `/app/agd/gate`                | Listos para salir                  | Confirma la placa de los vehículos que el Resguardo ya verificó y registra su salida.                         |
| PR-021 | Auditor AGD                        | `/app/agd/auditoria`           | Errores y denegaciones             | Filtra los eventos por entidad, usuario o acción para reconstruir una operación.                              |
| PR-022 | Mantenimiento y HSE AGD            | `/app/agd/hse`                 | Sin resolver                       | Registra riesgos de salud, seguridad y ambiente y consulta las medidas correctivas.                           |
| PR-023 | Planificador TOS                   | `/app/tos/plan`                | Escalas por planificar             | Acepta los avisos de las navieras, asigna recursos y prepara el plan de atraque del recinto.                  |
| PR-024 | Operador de patio TOS              | `/app/tos/patio`               | Trabajos en curso                  | Ejecuta movimientos y confirma las tareas de equipo y ubicación del contenedor.                               |
| PR-025 | Operador de puerta TOS             | `/app/tos/gate`                | Citas confirmadas                  | Verifica citas, registra pesajes y documenta entradas y salidas de terminal.                                  |
| PR-026 | Supervisor WMS                     | `/app/wms/supervisor`          | Unidades en cuarentena             | Controla la distribución del almacén y revisa unidades por estado de inventario.                              |
| PR-027 | Operario WMS                       | `/app/wms/operacion`           | Pendientes de ubicación            | Realiza conteos ciegos y ubica unidades de manejo por su etiqueta LPN.                                        |
| PR-028 | Coordinador aduanero               | `/app/aduanas/coordinacion`    | Expedientes en trámite             | Revisa expedientes, garantías y exportadores, valida tránsitos, gestiona retenciones y evidencias fiscales.   |
| PR-029 | Contador ERP                       | `/app/erp/contabilidad`        | Asientos en borrador               | Revisa cuentas y asientos, concilia movimientos bancarios y prepara el cierre fiscal.                         |
| PR-030 | Administrador de organización      | `/app/organizacion`            | Membresías activas                 | Invita personas, asigna roles y recintos y revisa las autorizaciones de la empresa.                           |
| PR-031 | Moderador del marketplace          | `/app/moderacion`              | En moderación                      | Evalúa publicaciones y resuelve disputas con el historial de la operación.                                    |
| PR-032 | Soporte                            | `/app/soporte`                 | Solicitudes sin cerrar ni resolver | Prioriza solicitudes por urgencia, asigna responsables y responde a los usuarios.                             |
| PR-033 | Administrador técnico              | `/app/ti`                      | Fallos por revisar                 | Examina errores de procesamiento y controla los reintentos de trabajos y eventos.                             |
| PR-034 | Superadministrador                 | `/app/administracion`          | Cuentas por activar                | Verifica organizaciones, activa cuentas y revisa solicitudes de recuperación.                                 |
| PR-035 | Revisor documental autorizado      | `/app/revision-documental`     | Pendientes de dictamen             | Contrasta tipos y versiones documentales antes de aprobar u observar la evidencia.                            |
| PR-036 | Naviera, aerolínea o porteador     | `/app/manifiestos`             | Manifiestos en borrador            | Declara el manifiesto y sus B/L, lo transmite y confirma el arribo.                                           |
| PR-037 | Administrador de riesgo aduanero   | `/app/aduanas/selectividad`    | DUA retenidas                      | Prepara la matriz de riesgo, asigna reconocedor y hace el control posterior.                                  |
| PR-038 | Reconocedor aduanero               | `/app/aduanas/reconocimientos` | Reconocimientos pendientes         | Revisa las DUA retenidas, levanta actas, valida tránsitos y ejecuta el Acto Único de exportación.             |
| PR-039 | Resguardo aduanero                 | `/app/aduanas/resguardo`       | Por controlar                      | Pesa y escanea cada vehículo, coteja sus datos con el pase y retiene lo que no coincide.                      |

## Inspección de mercancía

En Custodia y HSE, selecciona el lote del recinto, elige el resultado y registra las observaciones. Se requiere saldo positivo para agregar una inspección. La consulta conserva las últimas 50 entradas por lote y la auditoría identifica al responsable. Para escalar un hallazgo se debe registrar un incidente. El registro de la inspección por sí solo no mueve unidades ni impone una cuarentena.

## Verificación

- [Roles, permisos y conflictos](02-roles-y-permisos.md)
- [Pruebas de escritorio y móvil](../apps/web/e2e/role-boards.spec.ts) con una cuenta aislada por perfil y dispositivo. Estas cuentas son temporales y se crean únicamente en el entorno de prueba.
- [Pruebas de recepción, inspecciones y garantías](../apps/api/test/deposit/reception.test.ts)
- [Catálogo de rutas por rol](../packages/contracts/src/identity/role-homes.ts)
- [Fuentes y acciones de cada panel](../apps/web/components/shell/role-data.ts)
- [Estados incluidos en cada filtro](../apps/web/components/shell/role-focus.ts)
