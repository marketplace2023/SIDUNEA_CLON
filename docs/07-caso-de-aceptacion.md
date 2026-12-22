# Caso de aceptación GOB-DEMO-001

Es la prueba que demuestra que los motores funcionan juntos. Las cifras vienen de GOB p. 13 y son **sintéticas**: no representan una operación, una tasa ni una autorización reales.

Se automatiza en `apps/api/test/gob-demo-001.test.ts` y crece con cada etapa. La primera prueba de negocio corre desde E2 en la opción A y desde E3 en la opción B.

## Datos iniciales

| Dato                 | Valor                                                                        |
| -------------------- | ---------------------------------------------------------------------------- |
| Empresas             | AGD, terminal, transportista, importador, agente aduanal y una empresa ajena |
| Mercancía            | 100 pallets de carga general, un lote por documento                          |
| BL máster            | 100 pallets                                                                  |
| BL hijos             | A: 60 pallets; B: 40 pallets                                                 |
| Moneda               | `UM`, unidad monetaria abstracta                                             |
| Contrato de depósito | Almacenaje 0,80 por unidad y día; maniobra 1,50 por unidad; días calendario  |

Las tarifas unitarias y el reparto de 825,00 entre terminal (605,00) y transporte (220,00) son una **propuesta** para poder llegar a los totales de las fuentes, que solo dan el resultado.

## Pasos y resultados

| Paso | Etapa | Acción                                                                                             | Resultado exigido                                                                                      |
| ---: | ----- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
|    1 | E1    | Registrar y verificar las seis empresas y su personal                                              | Quien creó una empresa no puede verificarla                                                            |
|    2 | E2    | Confirmar un pedido a tres prestadores, dos veces a la vez                                         | Un pedido estimado de 1.215,00 (por 100 pallets) con tres subpedidos                                   |
|    3 | E2    | Consultar como transportista                                                                       | Solo ve su subpedido de 220,00                                                                         |
|    4 | E3    | Activar el contrato y autorizar el ingreso de 100                                                  | Contrato aprobado por otra persona                                                                     |
|    5 | E3    | Contar 98, con 2 dañados, y recontar                                                               | 60 del lote A y 38 del lote B                                                                          |
|    6 | E3    | Confirmar la recepción                                                                             | 96 disponibles, 2 en cuarentena y dos discrepancias en el lote B: faltante de 2 y daño de 2            |
|    7 | E3    | Calcular tres días de almacenaje                                                                   | 235,20 + 147,00 = 382,20                                                                               |
|    8 | E4    | Abrir el expediente, conciliar y vincular cada custodia con su HBL                                 | BL máster de 100 = 60 + 40; recepción observada por 2 faltantes                                        |
|    9 | E4    | Solicitar la salida de 60 sin evidencia fiscal                                                     | `pendiente`; indica que falta F y quién responde                                                       |
|   10 | E4    | Completar evidencias, autorizar y preparar                                                         | Autoriza una persona distinta; 60 reservados                                                           |
|   11 | E4    | Registrar una retención e intentar entregar                                                        | Nada sale; `bloqueada` por J                                                                           |
|   12 | E4    | Levantar la retención, autorizar de nuevo, emitir el acta y confirmar el cruce                     | Salen 60; acta, pase consumido y salida registrada                                                     |
|   13 | E4    | Repetir la entrega                                                                                 | Devuelve la misma acta; no salen más unidades                                                          |
|   14 | E4    | Consultar el saldo                                                                                 | 38 en custodia: 36 disponibles y 2 en cuarentena                                                       |
|   15 | E5    | Aceptar la ejecución de terminal y transporte, facturar y registrar un pago de 300,00 al AGD       | Facturado 1.207,20; saldo del AGD de 82,20                                                             |
|   16 | E5    | Repetir el comprobante                                                                             | Rechazado con `DUPLICATE_REFERENCE`                                                                    |
|   17 | E5    | Calcular comisión y neto sobre lo facturado                                                        | Comisión de 60,36 y neto de 1.146,84. El dinero confirmado se concilia aparte con sus comprobantes     |
|   18 | E6    | Sustituir la llegada manual del paso 4 por una transferencia de la terminal                        | La misma recepción queda ligada a la transferencia: 100 enviados, 98 recibidos y una discrepancia de 2 |
|   19 | E7    | Antes de preparar en el paso 10, probar con una persona sin competencia y luego con una habilitada | `COMPETENCY_REQUIRED` en la primera asignación. La segunda permite continuar la misma salida           |
|   20 | E8    | Generar el informe con fecha de corte dos veces                                                    | El mismo contenido y el mismo hash                                                                     |

**Control final:** 60 entregados + 38 en custodia + 2 faltantes = 100.

En los recursos que pertenecen a una empresa, verificar que una empresa ajena recibe el mismo 404 al pedir un detalle contra un identificador válido o inexistente. En listados y exportaciones los registros ajenos se omiten. La prueba incluye adjuntos, mutaciones y concesiones con vigencia, vencimiento y revocación. Los recursos públicos, catálogos y operaciones de plataforma se verifican según su permiso y alcance.

## Variantes de ejecución

- **Opción A.** Los pasos 2 y 3 se ejecutan en E2. El pedido alimenta el contrato y la recepción cuando llega E3.
- **Opción B.** En E3 el AGD registra el contrato directo, las tarifas y la llegada manual con los datos de esta prueba. E4 completa los pasos 8 a 14 sin depender de un pedido. Al entregar E2 se prueba por separado el pedido y su aislamiento, y se añade el origen marketplace al recorrido integrado. Reutilizar los mismos datos de carga significa crear una ejecución nueva, con identificadores distintos.
- **Concurrencia de puerta.** Con ejecuciones independientes, confirmar primero la retención antes del acta, antes del cruce o después del cruce. Verificar respectivamente que no hay acta, que el pase queda retenido o que se conserva la salida. Ensayar la reversión en el caso retenido antes de salir y comprobar que el inventario, la custodia y el consumo del levante se compensan una vez.
- **Piloto E8.** Ejecutar desde la interfaz una operación que llegue por la terminal y se prepare con competencia vigente. Los pasos 18 y 19 precisan cómo realizar los pasos 4 y 10. La operación conserva un solo ingreso, una sola salida y el saldo final de 38 pallets.

## Qué se probó ya en la base de datos

| Grupo                                          | Estado                                             |
| ---------------------------------------------- | -------------------------------------------------- |
| Cantidades de los pasos 5, 6, 12 y 14          | Comprobado con el SQL de los diseños               |
| Totales de los pasos 15 a 17                   | Comprobado                                         |
| Retención simultánea y doble entrega (11 a 13) | Comprobado con transacciones concurrentes          |
| Motor de ocho condiciones (9 y 10)             | Solo retención y saldo; falta el servicio completo |
| Pasos 2, 7, 8, 18, 19 y 20                     | Pendiente: dependen de código que aún no existe    |
