# Diseño maestro del ecosistema AGD

- **Estado:** propuesto, pendiente de aprobación del cliente
- **Fecha:** 15 de diciembre de 2026
- **Método:** Elephant-Goldfish (EGM): el plan debe poder ejecutarlo alguien que solo tenga estos archivos
- **Fuentes:** los tres PDF de [`road_map/`](../road_map), citados como RE-001, RE-002 y GOB

## Resumen

Un Almacén General de Depósito (AGD) recibe mercancía de terceros, la custodia y la entrega. Este sistema lleva esa operación completa: contratar el servicio, recibir la carga desde la terminal, guardarla, controlar sus documentos aduaneros y fiscales, decidir si puede salir, cobrar y formar al personal.

Son ocho motores sobre una sola base de datos, usados por empresas distintas que comparten operaciones pero no deben ver los datos de las demás.

## El problema

Según las fuentes, hoy cada participante guarda su parte en papeles, hojas de cálculo y mensajes. De ahí salen cuatro riesgos que el sistema debe eliminar:

| Riesgo                                                   | Consecuencia                        | Cómo lo evita el diseño                                                   |
| -------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| Entregar mercancía retenida, prendada o ajena            | Responsabilidad legal del AGD       | Ocho condiciones revalidadas en el momento de entregar                    |
| No saber cuánto hay ni de quién es                       | Diferencias sin explicación         | Existencias que solo cambian con un movimiento registrado                 |
| Aceptar un documento vencido, repetido o sin revisar     | Decisiones sobre datos falsos       | Original inalterable, versión, vigencia y revisión de una segunda persona |
| Perder la relación entre pedido, carga, documento y pago | Nadie puede reconstruir lo ocurrido | Vínculos entre motores y bitácora sellada                                 |

## Objetivos

1. Ejecutar de principio a fin el caso [GOB-DEMO-001](07-caso-de-aceptacion.md) con las cifras exactas de las fuentes.
2. Cero liberaciones críticas erróneas.
3. Trazabilidad de al menos 95 % y cobertura documental de al menos 95 %, con 100 % en documentos críticos (metas de GOB p. 13).
4. Cada empresa accede a sus propios datos. Los registros compartidos se limitan a las partes que participan en la operación. El acceso adicional exige una concesión vigente y acotada al recurso y la acción.
5. Cada etapa termina con un resultado demostrable. En E4 se demuestra con datos sintéticos el ciclo de custodia y salida. En E8 empieza el piloto con datos reales cuando se cumplan sus condiciones de entrada.

## Fuera de alcance

Estos límites aparecen en las tres fuentes:

- No se conecta con SIDUNEA, SENIAT, bancos, pasarelas, Odoo ni dispositivos.
- No transmite declaraciones a la aduana ni emite levantes oficiales. El canal que asigna es control interno (D16).
- No emite facturas fiscales oficiales ni mueve dinero.
- No envía correos, SMS ni mensajes. Los avisos se ven dentro de la aplicación.
- No acredita legalmente a una persona por aprobar un curso.

Los hechos externos se transcriben a mano, con el documento adjunto y la revisión de otra persona.

El MVP cubre carga general paletizada. Quedan fuera la mercancía peligrosa, refrigerada y sobredimensionada; los certificados de depósito con efecto legal, y los plazos, tasas y sanciones reales hasta que jurídico los valide.

> **El nombre del repositorio confunde.** «SIDUNEA_CLON» sugiere lo contrario de lo que piden las fuentes. El producto es un expediente interno, separado del sistema oficial. Las pantallas aduaneras y fiscales muestran siempre «NO OFICIAL».

## Los ocho motores

Cada motor es la única autoridad sobre sus datos. El marketplace coordina, pero no ejecuta el trabajo de los demás (RE-001 p. 71).

| Motor           | Pregunta que responde                                   | Diseño                                                                     | Etapa |
| --------------- | ------------------------------------------------------- | -------------------------------------------------------------------------- | ----- |
| Marketplace     | ¿Qué se contrató, con quién y a qué precio?             | [03](dominios/03-marketplace.md)                                           | E2    |
| WMS             | ¿Qué hay, cuánto y dónde?                               | [04](dominios/04-wms.md)                                                   | E3    |
| AGD             | ¿A nombre de quién, bajo qué contrato y puede salir?    | [05](dominios/05-agd-custodia-titulos.md), [08](dominios/08-liberacion.md) | E3–E5 |
| SIDUNEA interno | ¿Qué documentos y estados aduaneros respaldan la carga? | [06](dominios/06-aduana.md)                                                | E4    |
| SENIAT interno  | ¿Qué obligaciones y evidencias fiscales existen?        | [07](dominios/07-fiscal.md)                                                | E4–E5 |
| ERP propio      | ¿Quién debe cuánto y cómo se contabiliza?               | [09](dominios/09-erp-pagos.md)                                             | E5    |
| TOS             | ¿Dónde está cada buque y contenedor en la terminal?     | [10](dominios/10-tos.md)                                                   | E6    |
| LMS             | ¿Quién está capacitado para cada tarea?                 | [11](dominios/11-lms.md)                                                   | E7    |

Tres dominios sirven a todos: [identidad](dominios/01-identidad.md), [documentos y auditoría](dominios/02-documentos-auditoria-operacion.md) y [reportes](dominios/12-reportes-lago.md).

## Recorrido de una operación

```mermaid
flowchart LR
  A[Pedido<br/>Marketplace] --> B[Contrato<br/>AGD]
  B --> C[Escala y gate-out<br/>TOS]
  C --> D[Recepción y conteo<br/>AGD + WMS]
  D --> E[Custodia<br/>AGD]
  E --> F{Ocho condiciones<br/>Liberación}
  G[Expediente<br/>Aduana] --> F
  H[Evidencias<br/>Fiscal] --> F
  F -->|todas cumplen| I[Entrega y puerta]
  F -->|alguna falla o falta| J[Bloqueada o pendiente]
  E --> K[Cargos → factura → cobro<br/>ERP]
```

El pedido, el pago, la custodia y la aduana avanzan por separado. Un pago aprobado no cambia el estado aduanero, y una aprobación documental no autoriza una entrega.

## Recorridos críticos

### R1. Aislamiento entre empresas

- **Dado** que la empresa A tiene un expediente y la empresa B conoce su identificador,
- **cuando** B lo pide por la API o lo escribe en la dirección del navegador,
- **entonces** recibe 404, sin saber si existe, y el intento queda en la bitácora de A.

Los listados y las exportaciones omiten el expediente y sus adjuntos. Una mutación sin relación autorizada tampoco lo modifica. Una concesión vigente permite únicamente la acción y el recurso que indica. Tras vencer o revocarla, la siguiente petición recupera el mismo aislamiento. Solo accede a la bitácora quien tenga el permiso en la organización afectada o en el modo de plataforma autorizado.

### R2. Recepción con diferencias

- **Dado** un ingreso autorizado de 100 pallets,
- **cuando** el almacén cuenta 98, con 2 dañados, y un segundo conteo lo confirma,
- **entonces** existen 96 disponibles y 2 en cuarentena, los 2 faltantes quedan en un acta y nunca aparecen como existencias.

### R3. Retención durante la entrega

- **Dada** una salida de 60 pallets autorizada y preparada,
- **cuando** jurídico registra una retención antes de que se confirme el acta,
- **entonces** no sale nada, la orden queda `bloqueada` con su motivo y las existencias no cambian.
- Si el acta se confirma primero, la retención todavía bloquea el pase mientras el camión siga dentro del recinto. La puerta vuelve a validar bajo los mismos bloqueos. El cruce confirmado es el cierre operativo. Después del cruce, una retención se registra con su fecha efectiva sin revertir ese movimiento físico.

### R4. Información incompleta

- **Dada** una salida solicitada sin evidencia fiscal,
- **cuando** se evalúan las condiciones,
- **entonces** el resultado es `desconocido`, la orden queda `pendiente` y el cliente ve qué falta y quién debe resolverlo. Nunca se interpreta como cumplido.

### R5. Pago parcial

- **Dada** una factura del AGD por 382,20,
- **cuando** tesorería aprueba un comprobante de 300,00,
- **entonces** quedan 82,20 pendientes, la custodia y la aduana no cambian, y repetir la referencia del comprobante se rechaza.

### R6. Cambio de precio

- **Dado** un carrito con un precio leído ayer,
- **cuando** el prestador lo cambia y el cliente confirma,
- **entonces** no se crea el pedido, se muestran ambos precios y el cliente debe aceptar de nuevo.

## Arquitectura en breve

Una interfaz Next.js, una API NestJS con 15 módulos y un proceso de trabajos en segundo plano, sobre un PostgreSQL con 11 esquemas. Todo funciona sin servicios externos, como exigen las fuentes. El detalle está en [Arquitectura y convenciones](01-arquitectura-y-convenciones.md).

Cuatro decisiones sostienen el resto:

| Decisión                                                        | Razón                                                                    | Costo que se acepta                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| Un solo despliegue, con límites de módulo comprobados           | Entregar mercancía cambia orden, existencias, custodia y puerta a la vez | Los módulos no escalan por separado                                      |
| Aislamiento también en la base de datos                         | Un filtro olvidado no debe filtrar datos de otra empresa                 | Cada tabla necesita una clase de acceso y cada petición, una transacción |
| Movimientos inalterables en inventario, contabilidad y bitácora | Toda cifra debe poder explicarse                                         | Corregir exige un registro inverso                                       |
| Lo desconocido bloquea                                          | Un error de liberación no se puede deshacer                              | Habrá salidas detenidas por un documento que falta                       |

Las alternativas evaluadas y su motivo de descarte están en [arquitectura §11](01-arquitectura-y-convenciones.md#11-alternativas-descartadas).

## Alternativas de ejecución

| Opción                                             | Ventaja                                                   | Por qué no                                                                                                                                                                                                                                |
| -------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Etapas por dependencia (elegida)**               | Cada entrega se apoya en la anterior                      | —                                                                                                                                                                                                                                         |
| Orden de las fuentes: ERP y TOS antes de aduana    | Coincide con la numeración original                       | El AGD no podría liberar mercancía hasta el final                                                                                                                                                                                         |
| Los ocho motores en paralelo                       | Parece más rápido                                         | Todos necesitan identidad, documentos y custodia; se rehacen cuando esas bases cambian                                                                                                                                                    |
| Depósito antes que marketplace (E1 → E3 → E4 → E2) | El AGD opera antes; ataca primero los riesgos principales | Es técnicamente posible: el contrato puede crearse sin pedido y el SQL se ejecutó en ese orden. No se elige por defecto porque las fuentes ponen el marketplace como entrada. Lo decide el cliente en [D1](05-pendientes-y-decisiones.md) |
| Comprar un WMS y un ERP                            | Menos desarrollo                                          | Las fuentes piden un sistema propio y sin integraciones. Convendría revisarlo si el presupuesto no alcanza para E3 y E5                                                                                                                   |

## Riesgos

| Riesgo                                          | Probabilidad | Impacto | Cómo se reduce                                                                                                                                         |
| ----------------------------------------------- | ------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Faltan 57 historias y las 204 tablas originales | Cierta       | Alto    | Los diseños proponen historias marcadas con `P-`. Se contrastan al recibir la tesis R01                                                                |
| Reglas legales incorrectas                      | Alta         | Alto    | Ningún plazo, tasa o sanción se programa; son datos con fuente y aprobación                                                                            |
| Confundir el sistema con uno oficial            | Media        | Alto    | Marca fija «NO OFICIAL», nombres internos y sin logotipos de organismos                                                                                |
| Intentar construir todo a la vez                | Alta         | Alto    | No se empieza una etapa sin cumplir el criterio de salida de la anterior                                                                               |
| Cortes de red en el puerto                      | Alta         | Medio   | Sin sistema no se entrega mercancía; las llegadas se anotan en planilla y se cargan después. Se miden los cortes antes de diseñar un modo sin conexión |
| El personal no usa el sistema en el almacén     | Media        | Alto    | Validar recepción y despacho con operarios reales antes de E3                                                                                          |
| La base única se convierte en cuello de botella | Baja         | Medio   | Prueba de carga en E8 con los volúmenes confirmados; primero, una réplica de lectura                                                                   |

## Qué está comprobado y qué no

La ejecución previa del SQL en PostgreSQL 18 registró 208 tablas con aislamiento activo y 104 comprobaciones correctas en ambos órdenes de creación. La evidencia cubre el esquema, el aislamiento, la reversión, la concurrencia entre retención y acta, los importes y el sellado. El recorrido de la opción B desde la interfaz y los controles en la puerta tienen sus propios criterios de aceptación. Consulta las instrucciones de [verificación del diseño](verificacion/README.md).

Tras la última revisión se volvió a crear el esquema completo en PostgreSQL 18.7 en ambos órdenes. Las 208 tablas mantienen RLS forzado. También se verificaron el versionado de las cuatro tablas de identidad con políticas propias y la clave foránea a la evidencia del RIF. Las 104 comprobaciones corresponden a la ejecución anterior a estos cambios. [Registro de la revisión](revisiones/README.md)

R01 declara 204 tablas conceptuales. La cifra parecida no significa que sean las mismas: la lista original no se entregó y no puede compararse.

También se probó un prototipo mínimo de la base técnica de E0 con Node 24: compila, aísla datos con peticiones simultáneas y detecta una dependencia prohibida entre módulos.

No se ha comprobado: rendimiento, la lógica de servicios (no existe todavía), las pantallas, ni las reglas con personal del AGD.

## Preguntas abiertas

Las decisiones pendientes, con recomendación y fecha límite por etapa, están en [Pendientes y decisiones](05-pendientes-y-decisiones.md). Para empezar E0 solo hace falta resolver **D4** (Node 24). D1 conviene decidirla antes de E2, porque cambia qué se construye primero.
