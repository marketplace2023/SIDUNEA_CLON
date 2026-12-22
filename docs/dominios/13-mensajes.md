# Mensajes electrónicos

**Módulo:** `messaging` · **Tabla:** `ops.messages` · **Migración:** `0049_messages_tariff.sql` · **Pantalla:** `/app/mensajes` · **Decisión:** [D16](../05-pendientes-y-decisiones.md)

## Qué es

Naviera, terminal, aduana, almacén y depositante se avisan con los mismos formatos que usan los puertos reales: EDIFACT, X12 y XML de ASYCUDA. Los mensajes viajan **dentro de la plataforma**. No salen por correo, FTP ni red externa.

Cada mensaje nace de un hecho registrado. Nadie lo redacta a mano. Se guarda en la misma transacción que el hecho, o a partir de su evento.

## Qué mensajes hay

| Mensaje      | Qué dice                        | De → a                                        | Cuándo sale                                                  |
| ------------ | ------------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| CALINF       | Llega un buque                  | Naviera → terminal                            | La naviera anuncia el manifiesto o una escala sin carga      |
| COPRAR       | Qué contenedores baja o sube    | Naviera → terminal                            | Descarga: sale del manifiesto. Carga: la naviera da la lista |
| COARRI       | Qué bajó o subió realmente      | Terminal → naviera                            | La terminal termina la operación                             |
| CUSRES       | Aduana liberó un conocimiento   | Coordinación aduanera → terminal              | Se emite el pase de salida                                   |
| CODECO       | Un contenedor cruzó la puerta   | Terminal → naviera, o transportista si no hay | Se completa un retiro o una entrega                          |
| 943          | Va mercancía al almacén         | Depositante → almacén                         | El depositante sube el archivo; crea la orden de ingreso     |
| 944          | El almacén recibió              | Almacén → depositante                         | Se firma el acta de recepción                                |
| 940          | Despachar mercancía             | Depositante → almacén                         | El depositante sube el archivo; crea la solicitud de salida  |
| 945 y 856    | Qué se despachó y en qué bultos | Almacén → depositante                         | Se firma la entrega                                          |
| 846          | Existencias del contrato        | Almacén → depositante                         | Cualquiera de los dos lo pide                                |
| 810          | Factura                         | Almacén → cliente                             | Se emite la factura                                          |
| CONTRL y 997 | El mensaje llegó y se pudo leer | Receptor → emisor                             | Se genera al abrir el mensaje                                |

## XML de aduana

| Archivo                   | Se descarga | Se carga                                       |
| ------------------------- | ----------- | ---------------------------------------------- |
| Manifiesto (`Awmds`)      | Sí          | Sí, como borrador que la naviera transmite     |
| Desagrupamiento de un MBL | Sí          | Sí, por el consolidador                        |
| Declaración (`SAD`)       | Sí          | No: la declaración se prepara en el expediente |

Un archivo cargado pasa por las mismas validaciones que el formulario.

## Reglas

- **Un asunto, un mensaje vivo.** Si los datos cambian, sale una versión que sustituye a la anterior. Si nada cambió, no se envía otra.
- **Entregado no es aceptado.** El receptor marca el mensaje como conforme o lo rechaza con un motivo. El emisor recibe un aviso del rechazo.
- CALINF y COPRAR se aceptan desde la planificación de la terminal, porque aceptarlos crea la escala o el plan de estiba.
- Un mensaje no se edita ni se borra.
- Un archivo 940 o 943 repetido se rechaza por su número de orden.
- El archivo 940 no dice quién retira. Esa persona y su documento se indican al subirlo.
- CUSRES informa. La puerta consulta siempre el estado vigente del pase, por si el levante se revoca.
- Un contenedor sale por la puerta solo si tiene levante de aduana o si un almacén autorizado lo pidió.

## Acceso

`ops.message.read` permite ver y contestar la bandeja de la empresa. Subir archivos usa los permisos de cada documento: `agd.inbound.create` y `agd.release.request`.

## Fuentes de los formatos

- COPRAR: [guía de Luka Koper](https://www.luka-kp.si/wp-content/uploads/2022/03/COPRAR_Guidelines_v03.pdf)
- CALINF: [guía de SARS](https://www.sars.gov.za/wp-content/uploads/Docs/RCG/CALINF_1_4.pdf) y [directorio D.96B](https://www.stylusstudio.com/edifact/D96B/CALINF.htm)
- COARRI: [guía de DAKOSY](https://www.dakosy.de/fileadmin/Redakteur/Support/Dokumentation/Entwicklerdokumentation/EDI/Containerbewegungen/Coarri12.pdf)
- X12: diccionario público de Stedi, versión 004010
- XML: [manifiesto ASYCUDA](https://asycuda.customs.gov.lc/documents/AW-XML_Manifest_Structure_Description.pdf) y [declaración](https://www.customs.gov.lk/wp-content/uploads/2021/07/11XMLmsgDes.pdf)

**Sin confirmar en una guía:** el código 961 de CUSRES, el segmento de IVA del 810 y el lugar de la eslora y el calado en CALINF, que van como texto. Antes de intercambiar con un tercero real hay que acordar su guía.

## Qué se eliminó por estar repetido

| Antes                                              | Ahora                                                |
| -------------------------------------------------- | ---------------------------------------------------- |
| El planificador creaba la escala a mano            | La crea al aceptar el CALINF de la naviera           |
| El planificador escribía el plan de estiba         | Sale de las listas COPRAR                            |
| El planificador pegaba un COARRI en texto          | La terminal lo emite al terminar la operación        |
| La puerta anotaba intentos y acuses CODECO de otro | El mensaje queda entregado y el receptor lo contesta |

## Qué no está cubierto

- 850, DESADV y APERAK.
- IMO FAL, WCO JSON, ASYHUB, webhooks, colas externas y redes VAN.
- El 810 solo cubre facturas, no notas de crédito ni de débito.
- Revertir una entrega no anula su 945.
