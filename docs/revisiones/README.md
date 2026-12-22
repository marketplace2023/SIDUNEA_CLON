# Cierre de revisión Elephant Goldfish

La revisión retomó la arquitectura general y el plan E0–E1 con revisores de Codex sin el historial de conversación. Cada uno recibió el documento y las fuentes locales de su encargo. El informe inicial de la ronda anterior no quedó guardado, por lo que la revisión global se contrastó con el diseño disponible.

| Qué revisar                                      | Documento                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| Alcance, orden, riesgos operativos y aceptación  | [Revisión global](intermediate_zoom_out_report.md)                 |
| Arranque de E0, contratos, flujos y cierre de E1 | [Preparación para implementar](implementation_readiness_report.md) |

## Evidencia de esta revisión

- Se crearon dos bases nuevas en una instancia temporal de PostgreSQL 18.7, una por orden de entrega. El rol de migración aplicó los bloques del diseño. En ambos órdenes quedaron 208 tablas con RLS habilitado y forzado. Se comprobaron también las ocho columnas de versionado de identidad y la clave foránea del RIF.
- Las 104 comprobaciones históricas corresponden a la revisión previa. La comprobación nueva fue de instalación del esquema e inspección de sus metadatos. Las transacciones de negocio, la API, las pantallas y la operación en puerta tienen pruebas pendientes en sus etapas. [Verificación del diseño](../verificacion/README.md)
- El proyecto existente usa Node 20.19.4 y pnpm 10.33.4. Docker Desktop no respondió en la terminal de trabajo. La fase 0.1 incorpora la activación de Node 24 y el arranque de los servicios locales. La validación de 0.1 corresponde al entorno de implementación. [Plan E0–E1](../06-plan-e0-e1.md#fase-01-entorno)

## Decisiones para el calendario

- En E0 se confirma el entorno y se ejecuta la base técnica con datos de prueba.
- En E1 se concretan los esquemas HTTP por grupo de rutas, se cierra el flujo de renovación de habilitaciones y se valida la matriz con responsables de área.
- Al cierre de E1 se elige entre empezar marketplace o empezar depósito. La preparación de cada etapa posterior incorpora su propio plan y pruebas.
- E4 demuestra la custodia y la salida con datos sintéticos. El piloto con datos reales requiere las condiciones de entrada de E8. [Etapas](../03-etapas.md)
