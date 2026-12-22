# Pendientes y decisiones

## Decisiones

La columna «Mientras tanto» indica con qué supuesto trabaja el diseño. Si la respuesta es otra, esa es la parte que cambia.

| N.º | Decisión                               | Recomendación y motivo                                                                                                                                                                                                                        | Quién decide       | Antes de                           | Mientras tanto                                                                                                                                                          |
| --- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Orden de las etapas                    | **A:** marketplace y después depósito. **B:** depósito, liberación y después marketplace, con contratos directos durante E3 y E4. La recomendación depende de si ya hay clientes contratados.                                                 | Cliente            | Cierre de E1                       | Opción A                                                                                                                                                                |
| D2  | Next.js o React sin framework          | Cerrada: Next.js, ya instalado. Las fuentes piden React y Next.js lo usa                                                                                                                                                                      | —                  | —                                  | Next.js                                                                                                                                                                 |
| D3  | Acceso a datos                         | Cerrada: Drizzle para consultas y SQL para migraciones. Las políticas RLS y las exclusiones no se expresan bien en un generador                                                                                                               | —                  | —                                  | Probado en un prototipo                                                                                                                                                 |
| D4  | Versión de Node.js                     | La API y sus pruebas se diseñaron para Node 24 LTS. Activar Node 24 para E0 y mantener pnpm 10.33.4.                                                                                                                                          | Equipo técnico     | E0                                 | La terminal actual reporta Node 20.19.4. El cambio de versión forma parte de 0.1.                                                                                       |
| D5  | Dónde se instalará                     | Un servidor del cliente con una segunda ubicación para copias. Condiciona archivos, respaldo y acceso                                                                                                                                         | Cliente            | E2                                 | Entorno local; nada depende de un proveedor                                                                                                                             |
| D6  | Identidad visual                       | Elegir entre las dos familias de color de las láminas y entregar el logotipo original                                                                                                                                                         | Cliente            | E2                                 | Azul `#083D91` (INF-056), como variable de tema                                                                                                                         |
| D7  | ¿Una deuda comercial impide la salida? | Si el contrato lo exige, aplicar el saldo vencido confirmado por pagos como veto comercial separado de F. E4 funciona con las ocho condiciones documentales y operativas.                                                                     | Cliente y jurídico | E5, antes de habilitar la cláusula | Desactivada.                                                                                                                                                            |
| D8  | ¿Habrá cuentas para autoridades?       | No durante el piloto. Se usa el perfil PR-035 con autorización expresa                                                                                                                                                                        | Cliente y jurídico | E4                                 | Sin cuentas para autoridades                                                                                                                                            |
| D9  | Monedas, tasas y redondeo              | Registrar cada tasa a mano con fecha, fuente y aprobación                                                                                                                                                                                     | Cliente y contador | E2                                 | Redondeo de mitad hacia arriba, por línea                                                                                                                               |
| D10 | Validez de certificados y garantías    | Mantenerlos como borrador hasta tener un dictamen                                                                                                                                                                                             | Jurídico           | E5                                 | La base impide emitirlos sin dictamen                                                                                                                                   |
| D11 | Volúmenes y continuidad                | Confirmar usuarios, movimientos y documentos por día, y cuánto tiempo puede parar la operación                                                                                                                                                | Cliente            | E3                                 | Supuestos de arquitectura §10                                                                                                                                           |
| D12 | Cómo se cuentan los días de almacenaje | Elegir por contrato entre días calendario y períodos de 24 horas ([ejemplo](dominios/05-agd-custodia-titulos.md#cálculo-de-cargos))                                                                                                           | Cliente            | E3                                 | Días calendario, con la entrada y la salida incluidas                                                                                                                   |
| D13 | ¿Quién recibe el dinero del cliente?   | Cada prestador cobra directamente y la plataforma factura su comisión. Cobrar todo supondría manejar fondos ajenos                                                                                                                            | Cliente y jurídico | E2                                 | Cobro directo                                                                                                                                                           |
| D14 | Matriz de permisos                     | Revisar la [propuesta](02-roles-y-permisos.md) con los responsables de cada área. Las fuentes no traen una                                                                                                                                    | Cliente            | Fin de E1                          | Matriz propuesta, cargada desde archivo                                                                                                                                 |
| D15 | Los PDF originales y Git               | Guardarlos fuera de Git; uno ocupa 73 MB y quedaría en el historial para siempre                                                                                                                                                              | Equipo técnico     | Primer commit                      | Siguen sin confirmarse en Git                                                                                                                                           |
| D16 | Relación con SIDUNEA y SENIAT          | Cerrada por el cliente: sin conexión externa. El sistema reproduce sus funciones en paralelo como control interno, sin validez oficial ([motor aduanero](dominios/06a-motor-aduanero.md)). Reemplaza el alcance de «solo registro documental» | Cliente            | —                                  | Bloques 1 a 7 construidos: manifiesto, DAI, DUA, canales, acta, multas, boletín, pago, pase de salida, Resguardo, regímenes especiales, mensajes electrónicos y arancel |

## Validación jurídica

Estos datos figuran en las fuentes sin verificación legal. El sistema los trata como configuración con fuente, vigencia y aprobación; ninguno está escrito en el código.

| N.º | Asunto                                                                                                                       | Afecta a                       |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| J1  | Plazos: manifiesto a 48 horas, DAI entre 15 días y 2 días hábiles, DUA a 5 días hábiles y 4 horas en canales amarillo y rojo | E4                             |
| J2  | Conservación de documentos durante 10 años y condiciones para eliminarlos                                                    | E8                             |
| J3  | Códigos de recaudo de la DUA (030–043 y 045), tributos, retenciones y sanciones                                              | E4                             |
| J4  | Efecto legal de certificados de depósito y bonos de prenda                                                                   | E5                             |
| J5  | Datos personales: base legal, consentimiento, acceso y rectificación. Las fuentes no lo tratan                               | E1, antes de usar datos reales |
| J6  | Valor probatorio de la bitácora, los acuses y las aceptaciones dentro del sistema                                            | Piloto                         |

## Documentos que faltan

Los PDF son resúmenes. El detalle está en documentos que citan (RE-001 p. 137) y que no se entregaron.

| Prioridad | Documento                                                    | Qué aporta                                                   | Sin él                                             |
| --------: | ------------------------------------------------------------ | ------------------------------------------------------------ | -------------------------------------------------- |
|         1 | AGD-MKT-TD-001 R01                                           | Tesis rectora: 204 tablas, 120 historias, permisos y pruebas | E3 y E5 se construyen sobre historias propuestas   |
|         2 | AGD-ERP-EBOOK-001                                            | Módulos, tablas y 41 ampliaciones del ERP                    | E5 cubre solo el ciclo de servicio, cobro y compra |
|         3 | AGD-GOB-TD-001                                               | Gobernanza y ciclo aduanero completo                         | E4 no cubre regímenes especiales                   |
|         4 | AGD-LEV-EBOOK-001                                            | Plan de levantamiento y fichas documentales                  | El piloto necesita definir sus propios formularios |
|         5 | AGD-DL-001 y AGD-DL-EBOOK-001                                | Diseño del lago de datos                                     | E8 usa el diseño propuesto                         |
|         6 | Manual de gobernanza portuaria y tesis R00 de SIDUNEA/SENIAT | Contexto original                                            | No bloquea                                         |
|         7 | AGD-CAT-INF-001                                              | Catálogo de 289 infografías                                  | No bloquea                                         |

Los archivos con código AGD están en la biblioteca «DOCUMENTO AGD». Debe exportarlos quien entregó los PDF.

E0, E1 y E2 pueden construirse sin ellos, porque sus historias sí están identificadas.

## Diferencias con las fuentes

### Nombres de tablas

Las láminas nombran 84 tablas y 80 conservan su nombre. Cambian cuatro:

| En las fuentes                        | En el diseño                                                 | Motivo                                                         |
| ------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| `agd.service_tariffs`                 | `market.price_lists`, `market.offers` y `agd.contract_rates` | La tarifa publicada y la contratada cambian por separado       |
| `agd.authorizations`                  | `core.org_authorizations`                                    | También las necesitan terminales y academias                   |
| `customs.customs_catalog_versions`    | `customs.catalog_versions`                                   | Evita repetir el nombre del esquema                            |
| `customs.customs_valuation_scenarios` | Versiones de `customs.customs_declaration_refs` y `fiscal`   | Cada versión de la declaración guarda ya valor, flete y seguro |

### Contradicciones encontradas

| Tema                | Lo que aparece                                                           | Tratamiento                                     |
| ------------------- | ------------------------------------------------------------------------ | ----------------------------------------------- |
| Base de datos       | Títulos históricos mencionan MySQL y Odoo; R01 exige PostgreSQL          | PostgreSQL (GOB p. 14)                          |
| Color primario      | `#083D91` en INF-056 y `#0B3D91` en INF-055                              | D6                                              |
| Identidad visual    | Una familia azul y amarilla, otra azul marino y roja                     | D6                                              |
| Significado de AGD  | «Almacén General de Depósito» y «Agencia General de Depósitos»           | «Almacén General de Depósito»                   |
| Autoridades         | Algunas láminas muestran paneles para funcionarios; los textos lo niegan | Sin cuentas automáticas, D8                     |
| Funciones aduaneras | Una lámina (RE-001 p. 109) sugiere gestionar DUA, canales y levantes     | Solo registro documental, como dicen los textos |
| Códigos de láminas  | Un mismo número con títulos distintos                                    | Citar código, título y página                   |
| CU-091              | Aparece dos veces en una lámina                                          | La primera se interpreta como CU-090            |
| Siglas del LMS      | La lámina ERP (RE-001 p. 58) dice «Logística y Movilización»             | LMS es formación                                |
