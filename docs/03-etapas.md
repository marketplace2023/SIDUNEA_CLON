# Etapas

Cada etapa termina con algo que se puede usar y demostrar. La siguiente empieza cuando se cumple el criterio de salida, no en una fecha. Este plan no incluye plazos: dependen del tamaño del equipo y de los documentos que faltan.

```mermaid
flowchart LR
  E0[E0<br/>Base técnica] --> E1[E1<br/>Identidad y documentos]
  E1 --> E2[E2<br/>Marketplace]
  E2 --> E3[E3<br/>Depósito y almacén]
  E3 --> E4[E4<br/>Aduana, fiscal y liberación]
  E4 --> E5[E5<br/>ERP y pagos]
  E3 --> E6[E6<br/>Terminal]
  E1 --> E7[E7<br/>Formación]
  E5 --> E8[E8<br/>Reportes y piloto]
  E6 --> E8
  E7 --> E8
```

E6 y E7 pueden avanzar en paralelo, pero solo conviene con un segundo equipo.

**E4 demuestra el primer recorrido operativo** con datos sintéticos: contrato, recepción, custodia, comprobación de documentos y salida por la puerta. E5 agrega facturación y cobro. El piloto con datos reales se habilita en E8 según sus condiciones de entrada.

## Por qué cambia el orden de las fuentes

Las fuentes ordenan así la producción de láminas: Marketplace, AGD, WMS, TOS, ERP, SIDUNEA, SENIAT y LMS. Se proponen tres cambios:

1. **Identidad y documentos van primero**, porque todos los módulos dependen de permisos, archivos y bitácora.
2. **Aduana y fiscal se adelantan a ERP y TOS**, porque el AGD no puede liberar mercancía sin esas evidencias.
3. **TOS se retrasa**, porque la llegada de la carga puede registrarse a mano mientras tanto.

El orden principal es A: E1 → E2 → E3 → E4. En la opción B, E1 → E3 → E4 → E2, el AGD registra un contrato directo y una llegada manual durante E3. Esos registros alimentan custodia y liberación. E2 incorpora la contratación por plataforma después. E5 empieza cuando E2 y E4 hayan cerrado. Los identificadores E2, E3 y E4 siguen nombrando el alcance de cada etapa en ambos órdenes.

Al cerrar E1 se toma la decisión D1. El SQL se ejecutó en ambos órdenes de creación. Cada orden tiene criterios de aceptación funcional en el [caso de aceptación](07-caso-de-aceptacion.md), y el piloto ejecuta el recorrido integrado.

## E0. Base técnica

**Resultado:** un proyecto que arranca, se prueba y rechaza código que rompa los límites del diseño.

**Incluye:** API y worker vacíos, PostgreSQL con migraciones, contratos compartidos, aislamiento entre organizaciones, integración continua y conexión con la interfaz.

**Criterio de salida**

- [ ] Una persona nueva levanta el entorno siguiendo solo el README.
- [x] Con 60 peticiones simultáneas de dos empresas, cada una ve solo lo suyo.
- [x] La integración continua falla si un módulo importa el interior de otro.
- [x] La integración continua falla si una tabla no tiene aislamiento activo.

**Plan detallado:** [E0 y E1](06-plan-e0-e1.md).

## E1. Identidad, documentos y bitácora

**Resultado:** una empresa se registra, es verificada, invita a su personal y gestiona documentos con revisión.

**Diseños:** [identidad](dominios/01-identidad.md) y [documentos, auditoría y operación](dominios/02-documentos-auditoria-operacion.md).

**Criterio de salida**

- [x] Q02: cambiar un identificador en la dirección no muestra datos ajenos.
- [x] Q03: al revocar una membresía, la siguiente petición responde 401.
- [x] Quien carga un documento no puede aprobarlo.
- [x] Un ejecutable renombrado como PDF se rechaza.
- [x] Borrar una fila de la bitácora con permisos de dueño se detecta en la verificación.
- [ ] La matriz de permisos está validada por el cliente (D14).

## E2. Marketplace

**Resultado:** un cliente encuentra un servicio, lo cotiza y confirma un pedido con varios prestadores.

**Diseño:** [marketplace](dominios/03-marketplace.md), más soporte y ayuda.

**Criterio de salida**

- [x] Q06: un cambio de precio obliga a aceptar de nuevo.
- [x] Q07: confirmar dos veces crea un solo pedido.
- [x] Cada prestador ve únicamente sus líneas.
- [x] El pedido de demostración suma 1.215,00 repartido en tres subpedidos.

## E3. Depósito y almacén

**Resultado:** el AGD recibe mercancía, la ubica, la cuenta y responde por ella.

**Diseños:** [WMS](dominios/04-wms.md), `agd-core` en [depósito](dominios/05-agd-custodia-titulos.md), observaciones y primeros paneles.

**Antes de empezar:** validar los flujos con personal de almacén, aunque haya llegado la tesis R01. Es la etapa con menos detalle en las fuentes.

**Criterio de salida**

- [x] 100 esperados y 98 recibidos producen 96 disponibles, 2 en cuarentena y un acta con 2 faltantes y 2 dañados. Verificado con datos sintéticos en la prueba de recepción.
- [x] Dos reservas simultáneas no toman la misma cantidad. La prueba de recepción verifica la concurrencia, la liberación y el vencimiento.
- [x] La conciliación nocturna entre almacén y custodia no encuentra diferencias en el caso sintético. Si los saldos difieren, registra el lote y abre un incidente.
- [x] 98 unidades durante 3 días producen cargos por 382,20. La prueba de recepción repite el cálculo en paralelo y obtiene los mismos cargos.

## E4. Aduana, fiscal y liberación

**Resultado:** el AGD decide y ejecuta salidas con evidencia completa.

**Diseños:** [aduana](dominios/06-aduana.md), [fiscal](dominios/07-fiscal.md), [liberación](dominios/08-liberacion.md), y preparación y despacho del [WMS](dominios/04-wms.md).

**Criterio de salida**

- [x] Salen 60 pallets y quedan 38 en custodia.
- [x] Las 256 combinaciones de condición verdadera o falsa liberan solo una.
- [x] Una condición desconocida nunca libera.
- [x] Si la retención se confirma antes del acta, se bloquea la entrega y no se emite pase.
- [x] Si se confirma después del acta y antes del cruce, la puerta retiene el pase. Operaciones resuelve la causa o revierte el acta antes de salir.
- [x] Si el cruce queda confirmado primero, la salida permanece registrada y la retención queda documentada como posterior.
- [x] El depositante no puede autorizar, aprobar ni justificar nada en su propia salida.
- [x] Un levante por 60 no permite entregar 61, ni mercancía de otro expediente.

Evidencia automatizada en [la matriz de condiciones](../apps/api/test/deposit/release.test.ts) y [los recorridos de custodia y salida](../apps/api/test/deposit/reception.test.ts). El ensayo físico de puerta queda para el piloto.

## E5. ERP, pagos y títulos

**Resultado:** lo ejecutado se factura, se cobra y se contabiliza.

Se entrega en dos partes. **E5a** cubre factura, cobro, contabilidad y liquidación, y es la que exige el criterio de salida. **E5b** cubre compras, pagos a terceros y presupuesto. El [piloto de las tres historias](../README.md#e5b--compras-pagos-y-presupuesto) se basa en el diseño de dominio. Su validación definitiva sigue pendiente de AGD-ERP-EBOOK-001.

**Diseños:** [ERP y pagos](dominios/09-erp-pagos.md), liquidación y reseñas del [marketplace](dominios/03-marketplace.md), libros [fiscales](dominios/07-fiscal.md) y borradores de [títulos](dominios/05-agd-custodia-titulos.md).

**Criterio de salida**

- [x] 1.207,20 facturado, 60,36 de comisión y 1.146,84 netos.
- [x] Q08: una referencia de pago repetida se rechaza.
- [x] Un pago de 300,00 deja 82,20 pendientes.
- [x] Todo asiento cuadra y un período cerrado no admite cambios.
- [x] Sin dictamen jurídico no puede emitirse un certificado.

Comprobado en [la prueba integrada de facturación y entrega](../apps/api/test/deposit/reception.test.ts). Los tres importes se simulan con subpedidos de una organización de prueba. El piloto debe validar el cobro con cada prestador y la revisión jurídica con evidencias reales.

## E6. Terminal

**Resultado:** la terminal planifica buques, patio y puertas, y transfiere contenedores al AGD.

**Diseño:** [TOS](dominios/10-tos.md).

**Criterio de salida**

- [ ] Dos buques no comparten muelle ni dos contenedores comparten posición.
- [ ] Una cita no autoriza la salida por sí sola.
- [ ] Toda transferencia queda conciliada o con una discrepancia abierta.

## E7. Formación

**Resultado:** las tareas críticas solo las ejecuta personal con competencia vigente.

**Diseño:** [LMS](dominios/11-lms.md).

**Criterio de salida**

- [ ] El alumno conserva la versión del curso que empezó.
- [ ] Revocar una competencia impide la siguiente tarea crítica.
- [ ] Aprobar la teoría no sustituye la práctica.

## E8. Reportes, lago y piloto

**Resultado:** el sistema se prueba con operaciones reales y medidas acordadas.

**Diseño:** [reportes y lago](dominios/12-reportes-lago.md).

**Criterio de salida**

- [ ] [GOB-DEMO-001](07-caso-de-aceptacion.md) se ejecuta completo desde la interfaz.
- [ ] Se alcanzan las metas de las fuentes: cobertura y trazabilidad de 95 %, 100 % en documentos críticos y cero liberaciones críticas erróneas.
- [ ] El [informe del piloto](dominios/12-reportes-lago.md#indicadores-de-las-fuentes) incluye período, recintos, datos de cálculo y decisión de los responsables sobre las excepciones.
- [ ] Una copia de seguridad se restaura dentro de 4 horas. [Procedimiento y simulacro local de E8.5](recuperacion.md). Pendiente validar a escala del piloto.
- [ ] La [prueba de carga de E8.6](prueba-de-carga.md) cumple los [objetivos de operación](01-arquitectura-y-convenciones.md#10-objetivos-de-operación).
- [ ] El lago no puede escribir en la base operativa.

**Antes de operar con datos reales:** completar el levantamiento de campo, confirmar alcance, recintos y responsables del piloto, y documentar el visto bueno jurídico aplicable a datos personales, evidencias y reglas de salida (GOB p. 13 y decisiones J1, J3, J5 y J6). El recinto debe haber validado el procedimiento de puerta y el equipo debe tener vigentes las competencias exigidas para sus tareas. El levantamiento propuesto por las fuentes dura seis semanas y puede empezar durante E0.

## Cómo se trabaja en cada etapa

El SQL de E1 a E4 es la propuesta que se va a implementar. El de E5 a E8 es **orientativo**: fija estados, reglas y fronteras, y sus columnas se revisan al escribir el plan de cada etapa.

1. Antes de empezar, se escribe el **plan de ejecución** de la etapa con el mismo formato que [E0 y E1](06-plan-e0-e1.md). No se escriben todos ahora, porque lo aprendido en una etapa cambia la siguiente.
2. Un revisor sin contexto previo audita ese plan. Se corrige hasta que no tenga que adivinar nada.
3. En E0 y E1 se sigue el orden de fases del plan detallado y se acepta cada historia al completar su recorrido. A partir de E2 se entrega cada historia de la base de datos a la pantalla. En ambos casos se mantiene el patrón de tres tareas de las fuentes: diseñar (.01), implementar (.02) y probar (.03).
4. Al terminar, se vuelve a ejecutar el caso GOB-DEMO-001 hasta donde llegue el sistema.

**Una historia está terminada cuando:** cumple su criterio con una prueba automática, tiene una prueba de acceso desde otra empresa, registra sus acciones en la bitácora y su pantalla funciona a 360 px y con teclado.
