# Backlog

Índice de todas las historias por etapa. El criterio de aceptación de cada una está en su diseño.

- **63 historias `CU`**: son las originales que se pudieron leer en los PDF, de las 120 declaradas. Sus códigos no se cambian.
- **73 historias `P`**: son propuestas para cubrir lo que las fuentes describen sin dar su historia. Se contrastarán con la tesis R01 cuando se reciba.

| Etapa                                     | Originales | Propuestas |   Total |
| ----------------------------------------- | ---------: | ---------: | ------: |
| [E1](#e1-identidad-documentos-y-bitácora) |         11 |          6 |      17 |
| [E2](#e2-marketplace)                     |         18 |          2 |      20 |
| [E3](#e3-depósito-y-almacén)              |          3 |         20 |      23 |
| [E4](#e4-aduana-fiscal-y-liberación)      |         10 |         17 |      27 |
| [E5](#e5-erp-pagos-y-títulos)             |          5 |         18 |      23 |
| [E6](#e6-terminal)                        |          7 |          4 |      11 |
| [E7](#e7-formación)                       |          7 |          3 |      10 |
| [E8](#e8-reportes-y-piloto)               |          2 |          3 |       5 |
| **Total**                                 |     **63** |     **73** | **136** |

E0 no tiene historias: sus tareas están en el [plan de ejecución](06-plan-e0-e1.md). La lista sigue el orden de los diseños y **no indica prioridad**: el orden de construcción se fija en el plan de ejecución de cada etapa, según dependencias. Si un título difiere del diseño, manda el diseño.

E5 se entrega en dos partes: P-ERP-05, P-ERP-06 y P-ERP-09 forman **E5b**; el resto es **E5a**.

## E1. Identidad, documentos y bitácora

| Código   | Historia                                   | Diseño                                                                                               |
| -------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| CU-005   | Registrar usuario                          | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| CU-006   | Crear organización y revisar RIF           | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| CU-007   | Invitar usuario y asignar rol              | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| CU-008   | Iniciar y cerrar sesión con segundo factor | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| CU-009   | Cambiar sede u organización activa         | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| CU-104   | Revocar membresía y sesión                 | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| P-ID-01  | Recuperar cuenta sin correo                | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| P-ID-02  | Administrar recintos y habilitaciones      | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| P-ID-03  | Conceder acceso temporal                   | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| P-ID-04  | Mantener monedas, unidades y tasas         | [Identidad, organizaciones y acceso](dominios/01-identidad.md#historias)                             |
| CU-088   | Cargar y versionar documento               | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| CU-089   | Consultar evidencia autorizada             | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| CU-090   | Consultar historial de una operación       | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| CU-091   | Detectar intento de acceso cruzado         | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| CU-092   | Registrar incidente de seguridad           | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| P-DOC-01 | Mantener tipos documentales                | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| P-OPS-01 | Operar eventos y trabajos fallidos         | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |

## E2. Marketplace

| Código   | Historia                                | Diseño                                                                                               |
| -------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| CU-098   | Gestionar ticket de soporte             | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| P-DOC-02 | Publicar artículos de ayuda             | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| CU-010   | Navegar por el inicio                   | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-011   | Buscar y filtrar                        | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-012   | Consultar ficha                         | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-013   | Consultar perfil público                | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-014   | Guardar favoritos                       | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-015   | Dar de alta a un prestador              | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-016   | Crear publicación                       | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-017   | Moderar y publicar oferta               | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-018   | Configurar tarifa y disponibilidad      | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-019   | Suspender publicación                   | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-020   | Solicitar cotización                    | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-021   | Responder y aceptar cotización          | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-022   | Agregar al carrito                      | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-023   | Confirmar pedido con varios prestadores | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-024   | Cancelar o modificar pedido             | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-025   | Dar seguimiento al pedido               | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| CU-105   | Revalidar tarifa y moneda               | [Marketplace](dominios/03-marketplace.md#historias)                                                  |
| P-MKT-02 | Mantener categorías                     | [Marketplace](dominios/03-marketplace.md#historias)                                                  |

## E3. Depósito y almacén

| Código   | Historia                         | Diseño                                                                                               |
| -------- | -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| P-OPS-02 | Registrar observación manual     | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| P-WMS-01 | Configurar almacén y ubicaciones | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-02 | Contar una recepción a ciegas    | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-03 | Etiquetar unidades               | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-04 | Ubicar y mover                   | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-05 | Gestionar cuarentena             | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-06 | Consultar kardex                 | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-07 | Reservar existencias             | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-08 | Hacer conteo y reconteo          | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-09 | Aprobar ajuste                   | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-11 | Reponer o reubicar               | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| P-WMS-12 | Conciliar almacén y custodia     | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| CU-031   | Configurar capacidad y tarifas   | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| CU-032   | Gestionar contrato de depósito   | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-01 | Autorizar orden de ingreso       | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-02 | Registrar llegada                | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-03 | Confirmar recepción y acta       | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-04 | Gestionar discrepancias          | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-05 | Inspeccionar mercancía           | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-06 | Ejecutar servicio adicional      | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| P-AGD-07 | Calcular cargos                  | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias)                  |
| CU-094   | Consultar panel por rol          | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias)                          |
| P-BI-01  | Conciliar dominios cada noche    | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias)                          |

## E4. Aduana, fiscal y liberación

| Código   | Historia                                   | Diseño                                                                                               |
| -------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| CU-096   | Alertar vencimientos y bloqueos            | [Documentos, auditoría y operación interna](dominios/02-documentos-auditoria-operacion.md#historias) |
| P-WMS-10 | Preparar, empacar y pesar                  | [Almacén (WMS)](dominios/04-wms.md#historias)                                                        |
| CU-064   | Crear expediente local                     | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-065   | Adjuntar BL, manifiesto o declaración      | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-066   | Registrar estado observado                 | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-067   | Cargar y revisar comprobante o acuse       | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-068   | Gestionar discrepancia documental          | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-069   | Registrar evidencia de retención o levante | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-111   | Vencer o revocar evidencia                 | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| P-SID-06 | Vincular custodia y expediente             | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| P-SID-01 | Gestionar mandatos                         | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| P-SID-02 | Configurar regímenes y requisitos          | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| P-SID-03 | Clasificar mercancía                       | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| P-SID-04 | Gestionar tránsito y regímenes suspensivos | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| P-SID-05 | Exportar el expediente                     | [Aduana documental (SIDUNEA interno)](dominios/06-aduana.md#historias)                               |
| CU-071   | Mantener regla tributaria con versión      | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)                   |
| CU-072   | Registrar evidencia de pago de tributos    | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)                   |
| P-SEN-01 | Calcular liquidación referencial           | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)                   |
| P-SEN-02 | Gestionar calendario de obligaciones       | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)                   |
| P-REL-01 | Solicitar una salida                       | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-02 | Evaluar las ocho condiciones               | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-03 | Justificar una condición no aplicable      | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-04 | Autorizar                                  | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-05 | Preparar la salida                         | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-06 | Revalidar y entregar                       | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-07 | Controlar la puerta                        | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |
| P-REL-08 | Reevaluar por eventos                      | [Liberación y entrega](dominios/08-liberacion.md#historias)                                          |

## E5. ERP, pagos y títulos

| Código   | Historia                                | Diseño                                                                              |
| -------- | --------------------------------------- | ----------------------------------------------------------------------------------- |
| P-MKT-03 | Registrar y aceptar la ejecución        | [Marketplace](dominios/03-marketplace.md#historias)                                 |
| CU-028   | Calcular comisión y liquidación         | [Marketplace](dominios/03-marketplace.md#historias)                                 |
| CU-030   | Publicar reseña verificada              | [Marketplace](dominios/03-marketplace.md#historias)                                 |
| P-MKT-01 | Gestionar disputa                       | [Marketplace](dominios/03-marketplace.md#historias)                                 |
| P-AGD-08 | Preparar certificado de depósito        | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias) |
| P-AGD-09 | Registrar y liberar prenda              | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias) |
| P-AGD-10 | Consultar garantías como acreedor       | [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md#historias) |
| P-SEN-03 | Registrar retenciones de IVA e ISLR     | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)  |
| P-SEN-04 | Generar libros de compras y ventas      | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)  |
| P-SEN-05 | Registrar declaración y acuse           | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)  |
| P-SEN-06 | Atender requerimientos                  | [Cumplimiento fiscal documental (SENIAT interno)](dominios/07-fiscal.md#historias)  |
| CU-026   | Registrar comprobante                   | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| CU-027   | Conciliar pago                          | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| CU-106   | Verificar comprobante contra obligación | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-01 | Configurar cuentas, centros y reglas    | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-02 | Emitir factura administrativa           | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-03 | Emitir notas de crédito y débito        | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-04 | Contabilizar automáticamente            | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-05 | Gestionar compras                       | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-06 | Autorizar y registrar pagos a terceros  | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-07 | Conciliar banco                         | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-08 | Cerrar el período                       | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |
| P-ERP-09 | Comparar presupuesto y ejecución        | [ERP propio y pagos](dominios/09-erp-pagos.md#historias)                            |

## E6. Terminal

| Código   | Historia                                     | Diseño                                                   |
| -------- | -------------------------------------------- | -------------------------------------------------------- |
| CU-049   | Registrar escala                             | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| CU-050   | Asignar muelle y equipos                     | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| CU-051   | Registrar carga y descarga                   | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| CU-052   | Gestionar patio                              | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| CU-053   | Programar cita de camión                     | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| CU-054   | Registrar entrada y salida por puerta        | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| CU-055   | Conciliar transferencia entre terminal y AGD | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| P-TOS-01 | Inspeccionar equipos                         | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| P-TOS-02 | Versionar el plan de estiba                  | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| P-TOS-03 | Pesar contenedor                             | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |
| P-TOS-04 | Gestionar retenciones de contenedor          | [Terminal portuaria (TOS)](dominios/10-tos.md#historias) |

## E7. Formación

| Código   | Historia                                 | Diseño                                                         |
| -------- | ---------------------------------------- | -------------------------------------------------------------- |
| CU-075   | Publicar curso                           | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| CU-076   | Matricular                               | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| CU-077   | Completar lección                        | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| CU-078   | Evaluar teoría y práctica                | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| CU-079   | Emitir constancia                        | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| CU-080   | Consultar competencia                    | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| CU-113   | Revocar competencia                      | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| P-LMS-01 | Mantener banco de preguntas              | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| P-LMS-02 | Definir matriz de puestos y competencias | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |
| P-LMS-03 | Recertificar                             | [Formación y competencias (LMS)](dominios/11-lms.md#historias) |

## E8. Reportes y piloto

| Código  | Historia                            | Diseño                                                                      |
| ------- | ----------------------------------- | --------------------------------------------------------------------------- |
| CU-097  | Exportar reporte                    | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias) |
| CU-118  | Exportar informe con fecha de corte | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias) |
| P-BI-02 | Cargar documentos históricos        | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias) |
| P-BI-03 | Promover datos a Gold               | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias) |
| P-BI-04 | Medir indicadores del piloto        | [Paneles, reportes y lago de datos](dominios/12-reportes-lago.md#historias) |

## Historias por recuperar

Los huecos en la numeración permiten estimar a qué tema pertenecen. La columna «Tema probable» es **inferida**, salvo CU-056 a 063.

| Códigos      | Cantidad | Tema probable                                  |
| ------------ | -------: | ---------------------------------------------- |
| CU-001 a 004 |        4 | Gobierno y base del proyecto                   |
| CU-029       |        1 | Finanzas o reputación                          |
| CU-033 a 048 |       16 | AGD: recepción, custodia, títulos y liberación |
| CU-056 a 063 |        8 | WMS (confirmado en RE-001 p. 55)               |
| CU-070       |        1 | Aduana o fiscal                                |
| CU-073 y 074 |        2 | Fiscal                                         |
| CU-081 a 087 |        7 | ERP                                            |
| CU-093 y 095 |        2 | Seguridad e indicadores                        |
| CU-099 a 103 |        5 | Operación, piloto y continuidad                |
| CU-107 a 110 |        4 | Ampliaciones de AGD, WMS o TOS                 |
| CU-112       |        1 | Aduana o fiscal                                |
| CU-114 a 117 |        4 | Sin indicios suficientes                       |
| CU-119 y 120 |        2 | Sin indicios suficientes                       |
| **Total**    |   **57** |                                                |

Las épicas sin identificar son EP-01, EP-08, EP-09, EP-11, EP-15 y EP-18.
