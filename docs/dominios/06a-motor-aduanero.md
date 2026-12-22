# Motor aduanero interno

**Módulo:** `customs` · **Migraciones:** `0044_customs_engine.sql`, `0045_selectivity.sql`, `0046_recognition.sql`, `0047_payment_exit.sql`, `0048_special_regimes.sql`, `0049_messages_tariff.sql` · **Fuente:** arquitectura AGD · LMS · TOS · WMS v2 · **Decisión:** [D16](../05-pendientes-y-decisiones.md)

## Qué es

El sistema hace por dentro el mismo trámite que se hace en la aduana. No se conecta con SIDUNEA ni con el SENIAT: ocupa su lugar en paralelo, para que todo esté cargado y verificado cuando llegue el trámite real.

Cada número, plazo y cálculo que genera es **control interno, sin validez oficial**. Cuando el trámite real termina, se anota el número oficial con su documento. El número interno no se borra ni se reemplaza.

Donde este documento contradiga a [06-aduana](06-aduana.md) o [07-fiscal](07-fiscal.md) o [08-liberacion](08-liberacion.md), manda este.

## Recorrido construido

| Paso | Quién                            | Qué hace                                                                    | Resultado                               |
| ---- | -------------------------------- | --------------------------------------------------------------------------- | --------------------------------------- |
| 1    | Naviera (PR-036)                 | Crea el manifiesto y sus MBL con contenedores                               | `borrador`                              |
| 2    | Naviera                          | Lo transmite; los MBL deben sumar los bultos y el peso declarados           | `transmitido`, con plazo                |
| 3    | Consolidador (PR-006)            | Desagrupa en HBL los MBL que le asignaron                                   | HBL con su consignatario                |
| 4    | Agente aduanal (PR-005)          | Registra la DAI antes de la llegada                                         | Número `A-aduana-año-secuencia`         |
| 5    | Naviera                          | Confirma el arribo                                                          | Número `M-aduana-año-secuencia`         |
| 6    | Agente aduanal                   | Prepara la DUA con los datos de la DAI y la registra                        | Número `C-aduana-año-secuencia`         |
| 7    | Agente aduanal                   | Valida la DUA; el sistema calcula arancel, tasa e IVA con reglas vigentes   | `validada`, con tributos                |
| 8    | Sistema                          | Compara la DUA con la matriz de riesgo vigente y le asigna un canal         | Canal y número `R-aduana-año-secuencia` |
| 9    | Agente aduanal                   | En amarillo o rojo, consigna el expediente físico ante confrontación        | Plazo de 4 horas hábiles                |
| 10   | Reconocedor (PR-038)             | Levanta el acta. Conforme pasa a verde; no conforme corrige los datos       | Acta `AR-aduana-año-secuencia`          |
| 11   | Jurídico (PR-016)                | Emite o desestima cada multa propuesta                                      | Multa `MU-aduana-año-secuencia`         |
| 12   | Sistema                          | Emite el boletín cuando el canal está libre y no quedan multas por decidir  | Boletín `L-aduana-año-secuencia`        |
| 13   | Agente aduanal                   | Paga en el banco receptor y registra el código de seguridad del boletín     | Pago `por_confirmar`                    |
| 14   | Jurídico, coordinador o contador | Compara el pago con la cuenta del banco y lo confirma o lo rechaza          | Boletín pagado                          |
| 15   | Sistema                          | Emite el pase de salida cuando la DUA queda saldada                         | Pase `S-aduana-año-secuencia`           |
| 16   | Jurídico o coordinador           | Aprueba el expediente con DUA validada, canal libre, boletín emitido y pase | Expediente conforme                     |
| 17   | Despacho (PR-019)                | Entrega la mercancía; la entrega consume saldo del pase de salida           | Acta y pase de almacén                  |
| 18   | Resguardo (PR-039)               | Registra el pesaje y el escaneo del CINI                                    | Conforme o con novedad                  |
| 19   | Resguardo                        | Coteja placa, conductor, bultos, precinto y contenedor                      | `verificado` o `retenido`               |
| 20   | Puerta (PR-020)                  | Confirma la placa y registra el cruce                                       | `salido`                                |

## Reglas

- El B/L del expediente se cruza solo con el manifiesto. El RIF del consignatario tiene que coincidir.
- Una declaración registrada no se puede cambiar. Los borradores anteriores quedan como versiones reemplazadas.
- Antes de registrar, la pantalla enumera qué falta: sumas de partidas, bultos, peso, RIF, aduana, DAI y requisitos críticos.
- La DUA repite los bultos, el peso y los códigos arancelarios de su DAI. Hay cinco casos sin DAI: equipaje, bultos postales, courier, zona franca y diplomático.
- Presentar fuera de plazo no bloquea: queda marcado como extemporáneo.
- La tarifa sale de la edición vigente del arancel. Si el código no tiene tarifa propia, toma la de su nivel superior.
- Los plazos están en `customs.deadline_rules`, con su fuente. Los días hábiles descuentan los feriados de `core.holidays`.

## Canales de selectividad

| Canal    | Qué ocurre                                                     |
| -------- | -------------------------------------------------------------- |
| Verde    | Sigue a la liquidación sin revisión                            |
| Azul     | Sale directo y queda pendiente de control posterior            |
| Amarillo | Retiene la liquidación hasta revisar los documentos            |
| Rojo     | Retiene la liquidación hasta revisar los documentos y la carga |

- El administrador de riesgo (PR-037) prepara la matriz y Jurídico (PR-016) la publica. Cada publicación es una versión nueva; las anteriores no se modifican.
- La matriz suma puntos por criterio. Un criterio también puede fijar un canal mínimo, sin importar los puntos.
- Hay 13 criterios: arancel, origen, procedencia, consignatario, agente, valor, valoración, extemporánea, sin DAI, permiso, primera operación, discrepancia y selección al azar.
- Sin una matriz publicada no se puede validar una DUA.
- Al registrar la DAI se calcula un perfil previo. No asigna canal.
- El sistema reparte las DUA retenidas al reconocedor con menos pendientes. El administrador de riesgo puede cambiarlo.
- Los puntos y los motivos solo los ve la organización del AGD. El agente ve el canal, la referencia y el reconocedor.
- El canal oficial se anota aparte y no cambia el canal interno. Si son distintos, la diferencia queda a la vista.
- Mientras el canal retiene, no se emite el boletín y no hay pago, pase de salida ni aprobación del expediente.

## Reconocimiento, multas y boletín

- El expediente físico lleva 7 juegos por vía marítima y 5 por aérea. Consignarlo tarde no bloquea, pero queda visible.
- En canal rojo, el reconocimiento físico se programa al segundo día hábil después de la confrontación.
- La DUA declarada no cambia nunca. El acta guarda aparte los datos verificados y los tributos se recalculan sobre ellos, con las reglas del día de la validación.
- El acta también se levanta cuando el control posterior de un canal azul termina con hallazgos. Si ya había boletín, se emite uno complementario por la diferencia y las multas.
- Quien levanta el acta no decide las multas.
- El boletín separa la Forma 00086 (impuestos y multas) y la Forma 87 (tasa). No se modifica después de emitido y se puede imprimir.

| Literal art. 120 | Cuándo se propone                          | Monto                                                                                                   |
| ---------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| a                | Cambia el código arancelario               | Doble de la diferencia; con restricciones, el mayor entre eso y el valor en aduana; si baja, 1 a 5 U.T. |
| b                | Cambia el valor                            | Doble de la diferencia; si se declaró de más, la diferencia entre valores                               |
| c                | El peso difiere más del 3 % en una partida | Doble de la diferencia; si es menor, 1 a 5 U.T.                                                         |
| d                | Aparece mercancía no declarada             | Triple de los gravámenes; con restricciones, más el valor en aduana                                     |
| e                | El reconocedor marca datos falsos          | Doble del perjuicio fiscal. Sustituye a los literales a, b y c                                          |
| f                | La DUA se registró fuera de plazo          | 5 U.T., en cualquier canal                                                                              |

**Interpretaciones que debe confirmar el asesor aduanero:**

- Si cambian el código y el valor de una partida, primero se mide el código con el valor declarado y después el valor.
- Si el peso difiere más del 3 %, el cambio de valor de esa partida se trata como literal c, no b.
- «Con restricciones» significa que el código exige un permiso publicado en el catálogo.
- El horario de cada aduana es de 08:00 a 16:00 (`customs.customs_offices`). El documento no lo indica.
- La unidad tributaria se convierte a la moneda de la DUA con la última tasa de cambio aprobada.

El sistema no gestiona comisos ni devoluciones: si lo reconocido genera menos tributos que un boletín ya emitido, no crea un saldo a favor.

## Pago y pase de salida

- El pago lleva banco, operación, código de seguridad, fecha, importe, moneda y comprobante bancario (`AGD-SID-DOC-INF-016` o `AGD-SEN-DOC-INF-008`). Un código de seguridad no se puede usar en dos boletines.
- Si se paga en otra moneda, se convierte con la última tasa aprobada a la fecha de pago. La diferencia con el boletín queda a la vista y confirmarla exige una nota.
- Quien registra el pago no lo confirma. Un pago confirmado se puede rechazar después si el banco lo reversa.
- Una DUA está saldada con el canal libre, sin multas ni hallazgos por resolver y con todos sus boletines pagados.
- El pase ampara los bultos reconocidos en el acta o, si no hay acta, los declarados. Cada entrega descuenta su parte.
- El pase deja de valer mientras la DUA no esté saldada, por ejemplo si el banco reversa un pago o se revoca el comprobante. Vuelve a valer al resolverse, con el mismo número.
- El número del pase oficial se anota aparte. **No bloquea la entrega**: se muestra «oficial sin anotar».

## CINI, Resguardo y puerta

- El CINI es obligatorio si alguna mercancía está sujeta a control aduanero. Para carga no sujeta es opcional.
- El cotejo retiene el vehículo solo si algo no coincide: placa, conductor, bultos, precinto, contenedor, peso, escaneo, una retención activa o un pase sin vigencia.
- La retención genera un aviso interno. El correo oficial del artículo 76 se prepara con un botón y lo envía la persona desde su cuenta; el sistema no envía correos.
- Jurídico o el coordinador resuelven la retención, con motivo y, si hace falta, datos corregidos. Quien la impuso no la resuelve. El vehículo vuelve a cotejarse.
- Si en la puerta la placa no coincide o aparece una retención nueva, el vehículo vuelve al Resguardo.

**Interpretaciones que debe confirmar el asesor aduanero:**

- La tolerancia de peso del CINI es del 3 %, la misma del artículo 120. El documento no indica una.
- La mercancía puede salir sin haber anotado el pase oficial.

**No cubierto:** el pago del almacenaje y del uso de superficie no bloquea la salida, y no están las tarifas progresivas del 1 al 5 %. Tampoco la planilla C-60.

## Tránsito, In Bond, exportación y reembarque

Todo está en **Aduana → Regímenes especiales** (`/app/aduanas/regimenes`) y en una pestaña de cada expediente. Un expediente nuevo elige su régimen al abrirse.

### Tránsito entre aduanas

| Paso | Quién                        | Qué hace                                                                         |
| ---- | ---------------------------- | -------------------------------------------------------------------------------- |
| 1    | Agente aduanal o coordinador | Registra la fianza o el depósito en garantía, con su documento                   |
| 2    | Otra persona del AGD         | Aprueba la garantía                                                              |
| 3    | Agente aduanal               | Prepara el viaje: aduana de destino, transportista, vehículo, conductor y ruta   |
| 4    | Sistema                      | Al registrar la DUA, reserva en la garantía el monto de los tributos en suspenso |
| 5    | Coordinador o reconocedor    | Valida la salida, anota el precinto y fija el plazo                              |
| 6    | Otra persona, en el destino  | Valida la llegada: precinto, bultos, peso y plazo                                |
| 7    | Sistema                      | Si todo coincide, libera la garantía con un mensaje `TL-aduana-año-secuencia`    |
| 8    | Jurídico o coordinador       | Si hay diferencias, decide si libera o ejecuta la garantía, con motivo           |

- Una garantía sirve para varios tránsitos mientras le quede saldo. Lo ejecutado no vuelve al saldo.
- La salida exige un pase de salida vigente. Si la mercancía está en custodia del AGD, también exige su entrega y su salida por la puerta.
- Un tránsito que pasa de su plazo genera un aviso.

### Depósito In Bond

- La DUA de entrada abre una **cuenta suspensiva** `WO-aduana-año-secuencia` con los tributos en suspenso.
- Cada retiro es una DUA propia, de nacionalización o de reexportación, en el mismo expediente y B/L. Toma valor, peso y bultos en proporción a la entrada. Nacionalizar paga tributos; reexportar no.
- El saldo se calcula siempre desde las DUA. No se guarda aparte y no puede quedar negativo.
- El plazo es de un año. El sistema avisa 30 días antes de vencer, pero no bloquea.
- Los permisos del arancel se exigen al nacionalizar, no al entrar.

### Exportación por ventanilla única (VUCE)

| Paso | Quién                  | Qué hace                                                                                  |
| ---- | ---------------------- | ----------------------------------------------------------------------------------------- |
| 1    | Agente aduanal         | Inscribe al exportador (acta constitutiva, RIF, cédula y poder) y sus productos           |
| 2    | Jurídico o coordinador | Aprueba al exportador y cada producto con su ficha técnica                                |
| 3    | Agente aduanal         | Pide el Acto Único al menos 10 días antes del embarque, con los permisos de cada ente     |
| 4    | Jurídico o coordinador | Anota la respuesta de cada ente. Sin respuesta en 3 días hábiles se entiende aprobado     |
| 5    | Jurídico o coordinador | Programa el Acto Único                                                                    |
| 6    | Reconocedor            | En 24 horas levanta el Acta de Conformidad con fotos, precinto y el funcionario de la GNB |
| 7    | Agente aduanal         | Registra la DUA de exportación en 5 días hábiles, sin DAI y sin tributos                  |
| 8    | Sistema                | Emite el pase de salida con el número de validación `V-aduana-año-secuencia`              |
| 9    | Resguardo              | Comprueba el mismo precinto y cierra la cadena de custodia                                |

- El silencio no aprueba un permiso marcado como de mandato expreso: exige respuesta.
- La exportación de hidrocarburos no está cubierta.

### Reexportación, reimportación y reembarque

- La **reexportación directa** usa un expediente de importación y no genera tributos.
- La **reimportación** se limita a mercancía de una DUA de exportación previa: mismos códigos y no más bultos de los que salieron. No genera tributos.
- El **reembarque** es para bultos que aparecen en la descarga y no estaban en el manifiesto. Lo pide la naviera o el consolidador, lo decide el planificador de la terminal y quien lo pidió confirma la salida.

**Interpretaciones que debe confirmar el asesor aduanero:**

- No se encontró un plazo legal de tránsito. Lo fija quien valida la salida.
- La tolerancia de peso a la llegada es del 3 %.
- El plazo de un año del In Bond se tomó de un [resumen de sentencia del TSJ](https://accesoalajusticia.org/el-regimen-especial-de-deposito-aduanero-o-in-bond/), no del texto del reglamento.
- El vencimiento del In Bond avisa y no bloquea.

**No cubierto:** la prórroga del plazo In Bond y la matriz de coeficientes de perfeccionamiento, que el documento solo nombra.

## Arancel en línea

Cualquiera consulta el arancel vigente en `/arancel`, sin cuenta: por código, por palabra o por sección.

1. Contabilidad carga una edición en **Fiscal → Arancel** desde un CSV: código, descripción, unidad y tarifa. El archivo entero se revisa antes de guardar, y cada error indica su línea.
2. Jurídico la publica. Quien la cargó no puede publicarla.
3. Desde su fecha, esa edición calcula los tributos. La anterior queda como reemplazada.

- Una edición publicada no se cambia. Una corrección es una edición nueva.
- No se publica si una partida final queda sin tarifa propia ni heredada.
- Sin edición vigente, o con un código que el arancel no contiene, la DUA no se liquida. El sistema no inventa una tarifa.
- Cada renglón del cálculo cita la partida del arancel que usó.

**Base legal:** Decreto 4.944 (24/04/2024, G.O. Ext. 6.804), reformado por el 5.122 y el [5.198](https://www.pwc.com/ve/es/assets/documentos/stl/NAL-COMEX-RL-3-Decreto-5198-20250119.pdf). No se encontró una lista consolidada de 10 dígitos para descargar: debe aportarla el cliente.

## Mensajes electrónicos

CALINF, COPRAR, COARRI, CODECO, CUSRES, los documentos X12 del almacén y el XML de ASYCUDA se describen en [Mensajes electrónicos](13-mensajes.md).

## Qué se eliminó por estar repetido

| Antes                                                        | Ahora                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------- |
| El agente escribía el manifiesto y el MBL en cada expediente | Los declara la naviera una sola vez                   |
| El agente asociaba a mano cada HBL con su MBL                | Lo hace el consolidador en el manifiesto              |
| Borrador referencial con revisión del AGD                    | Verificación local y registro                         |
| Simulación tributaria eligiendo reglas a mano                | Cálculo automático al validar la DUA                  |
| Eventos manuales `acuse` y `liquidacion`                     | Número interno, número oficial anotado y cálculo      |
| Eventos manuales `canal` y `reconocimiento`                  | Canal asignado por la matriz y acta de reconocimiento |
| Levante manual con cantidad y vencimiento                    | Pase de salida automático                             |
| Liquidación oficial y comprobante por expediente             | Boletín interno y pago con código de seguridad        |
| Exención fiscal manual y justificación de la condición F     | Se calcula: sin tributos que pagar, no aplica         |
| Cotejo completo hecho por el vigilante de puerta             | Cotejo del Resguardo; la puerta confirma la placa     |
| Arancel como regla tributaria por prefijo                    | Edición del arancel publicada                         |

## Datos que debe aportar el cliente

- Códigos de las aduanas. El documento v2 solo da 5001 (La Guaira) y 5002 (Maiquetía). El resto, incluida Puerto Cabello, se agrega en `apps/api/seeds/aduanas.csv`.
- Lista oficial del arancel con sus tarifas, en CSV. La de la demostración es sintética.
- Feriados nacionales y bancarios en `core.holidays`.
- Revisión de plazos y sanciones por su asesor aduanero.
- Valor vigente de la unidad tributaria (Fiscal, concepto «Unidad tributaria») y tasa de cambio aprobada.
- Criterios y puntos reales de la matriz de riesgo. Los de la demostración son sintéticos.
