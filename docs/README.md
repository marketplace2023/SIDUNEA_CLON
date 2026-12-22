# Plan del ecosistema AGD

Diseño y plan por etapas de la plataforma descrita en los PDF de [`road_map/`](../road_map).

## Por dónde empezar

| Si necesitas…                       | Lee                                                             |
| ----------------------------------- | --------------------------------------------------------------- |
| Entender qué se construye y por qué | [Diseño maestro](00-diseno-maestro.md)                          |
| Saber en qué orden                  | [Etapas](03-etapas.md)                                          |
| Preparar la implementación          | [Plan de ejecución de E0 y E1](06-plan-e0-e1.md)                |
| Ver qué se revisó y qué queda       | [Cierre de la revisión EGM](revisiones/README.md)               |
| Saber qué falta decidir o entregar  | [Pendientes y decisiones](05-pendientes-y-decisiones.md)        |
| Comprobar que funciona              | [Caso de aceptación](07-caso-de-aceptacion.md)                  |
| Localizar los 35 paneles de trabajo | [Paneles por rol](paneles-por-rol.md)                           |
| Consultar el ecosistema completo    | [Ecosistema, actores, motores y tablas](ecosistema-completo.md) |
| Leer la anatomía técnica completa   | [Anatomía del Ecosistema AGD](anatomia-ecosistema-agd.md)       |

## Documentos comunes

- [Arquitectura y convenciones](01-arquitectura-y-convenciones.md): componentes, módulos, aislamiento, datos, API, eventos y seguridad.
- [Roles y permisos](02-roles-y-permisos.md): 35 perfiles, 117 permisos y separación de funciones.
- [Anatomía del Ecosistema AGD](anatomia-ecosistema-agd.md): libro técnico por capítulos con inventarios generados del código y la base.
- [Ecosistema completo](ecosistema-completo.md): elementos, actores, módulos, documentos maestros, motores e inventario de tablas actuales.
- [Backlog](04-backlog.md): todas las historias por etapa.
- [`verificacion/`](verificacion/README.md): comprobación ejecutable del SQL de los diseños.
- [`anexos/`](anexos): datos que se cargan en la base (roles, permisos, conflictos y 144 tipos documentales).

## Diseños por dominio

Cada uno incluye proceso, modelo de datos en SQL, rutas, pantallas e historias con su criterio de aceptación, y estados y reglas propias cuando los tiene.

| Diseño                                                                             | Etapa   |
| ---------------------------------------------------------------------------------- | ------- |
| [Identidad, organizaciones y acceso](dominios/01-identidad.md)                     | E1      |
| [Documentos, auditoría y operación](dominios/02-documentos-auditoria-operacion.md) | E1–E3   |
| [Marketplace](dominios/03-marketplace.md)                                          | E2 y E5 |
| [Almacén (WMS)](dominios/04-wms.md)                                                | E3 y E4 |
| [Depósito, custodia y títulos (AGD)](dominios/05-agd-custodia-titulos.md)          | E3 y E5 |
| [Aduana documental](dominios/06-aduana.md)                                         | E4      |
| [Motor aduanero interno](dominios/06a-motor-aduanero.md)                           | E4      |
| [Cumplimiento fiscal](dominios/07-fiscal.md)                                       | E4 y E5 |
| [Liberación y entrega](dominios/08-liberacion.md)                                  | E4      |
| [ERP propio y pagos](dominios/09-erp-pagos.md)                                     | E5      |
| [Terminal portuaria (TOS)](dominios/10-tos.md)                                     | E6      |
| [Formación y competencias (LMS)](dominios/11-lms.md)                               | E7      |
| [Paneles, reportes y lago](dominios/12-reportes-lago.md)                           | E3 y E8 |
| [Mensajes electrónicos](dominios/13-mensajes.md)                                   | E6      |

## Cómo se citan las fuentes

| Sigla  | Documento                                                    |
| ------ | ------------------------------------------------------------ |
| RE-001 | AGD-ECO-RE-001 R00, resumen ejecutivo integral (138 páginas) |
| RE-002 | AGD-ECO-RE-002 R00, catálogos de gobernanza (42 páginas)     |
| GOB    | AGD-GOB-RE-001 R00, gobernanza portuaria (26 páginas)        |

Los códigos `CU-`, `EP-`, `PR-` y `Q0x` son de las fuentes. `P-` indica una historia propuesta, `D` una decisión y `J` una consulta jurídica.

## Mantenimiento

- Si el código y un diseño no coinciden, se corrige uno de los dos en el mismo cambio.
- Las tablas de roles y el backlog salen de los anexos y de los diseños; se actualizan juntos.
- Las revisiones independientes del plan se guardan en `revisiones/`.
