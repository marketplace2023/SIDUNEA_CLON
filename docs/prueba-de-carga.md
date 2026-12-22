# E8.6 · Prueba de carga

El ensayo mide la API por HTTP sobre PostgreSQL 18 desechable, con sesiones de supervisores WMS, ClamAV y una segunda copia de archivos. Crea sus propios datos sintéticos. Las organizaciones de la tabla son los depósitos con usuarios activos. También se crean contrapartes para los registros de inventario.

| Perfil   | Depósitos | Sesiones | Consultas de inventario | Consultas de documentos | Movimientos WMS | Cargas de 2 MB |
| -------- | --------: | -------: | ----------------------: | ----------------------: | --------------: | -------------: |
| `smoke`  |         2 |        4 |                       8 |                       4 |               8 |              4 |
| `design` |        50 |      200 |                   5.000 |                   2.000 |           5.000 |          2.000 |

Cada sesión envía una solicitud a la vez. Las cargas se intercalan con las consultas y las ubicaciones de pallets. El perfil de diseño concentra el volumen diario supuesto en una ráfaga para observar contención. El fixture deja preparadas las existencias de entrada y las sesiones para excluir del tiempo la creación de los datos y el inicio de sesión.

## Ejecución

Con Node 24, pnpm, Docker en modo Linux y una instancia de ClamAV dedicada al ensayo. El perfil de diseño puede dejar consultas de antivirus pendientes aun después de terminar las solicitudes HTTP.

```powershell
docker run -d --name agd-clamav-carga -p 127.0.0.1:56687:3310 clamav/clamav:stable
docker exec agd-clamav-carga clamdscan --ping 120

$env:AGD_LOAD_CLAMAV_PORT = '56687'
pnpm test:load

$env:AGD_LOAD_PROFILE = 'design'
$env:AGD_LOAD_REPORT = Join-Path $env:TEMP ("agd-carga-" + [guid]::NewGuid() + ".json")
pnpm test:load

docker stop agd-clamav-carga
docker rm -v agd-clamav-carga
```

El puerto por defecto es 3310. Reservar espacio para aproximadamente 8 GB de archivos y el trabajo temporal, además de PostgreSQL e imágenes Docker. El reporte es opcional y su ruta debe ser nueva. El ensayo limpia los archivos de prueba y el contenedor de PostgreSQL. ClamAV se administra por separado. La suite normal omite esta carga.

## Lectura del informe

Se informa p50, p95, p99 y errores por operación. Los tiempos abarcan desde el envío hasta la lectura de la respuesta, con esperas por conexión o servicio incluidas. Las solicitudes que fallan también aparecen en las muestras. Ambos perfiles exigen cero errores y concilian los movimientos y versiones escritos con el volumen enviado. El perfil `design` devuelve error si una consulta alcanza 500 ms de p95 o un comando alcanza 1.000 ms de p95. La prueba corta comprueba el recorrido y conserva los tiempos como referencia.

La prueba cubre consultas WMS, listado documental, ubicación de pallets y carga documental. La entrega tiene un ensayo propio. La validación de E8 requiere repetir ambos recorridos en la infraestructura y con los volúmenes que confirme D11. La disponibilidad del 99,5 % se mide durante el horario operativo.

## Ensayo local del 18 de diciembre de 2026

El perfil corto pasó con 8 movimientos y 4 cargas confirmadas. El perfil de diseño ejecutó 14.000 solicitudes en 268,2 s en Windows con Docker Desktop, 8 CPU lógicas y ClamAV 1.5.5. PostgreSQL, la API, el generador y el antivirus compartieron esa máquina.

| Operación              | Solicitudes |  p95 medido | Objetivo p95 | Fallos |
| ---------------------- | ----------: | ----------: | -----------: | -----: |
| Consulta WMS           |       5.000 |  3.496,4 ms |     < 500 ms |     36 |
| Consulta de documentos |       2.000 |  3.814,6 ms |     < 500 ms |     39 |
| Ubicación de pallets   |       5.000 |  3.454,4 ms |   < 1.000 ms |     33 |
| Carga documental       |       2.000 | 14.614,9 ms |   < 1.000 ms |  1.971 |

Se registraron 4.967 movimientos y 29 versiones en revisión. De las cargas restantes, 1.913 devolvieron `ANTIVIRUS_UNAVAILABLE` y 58 devolvieron `INTERNAL`. Las consultas y ubicaciones fallidas devolvieron `INTERNAL`. El resultado deja abierto el criterio de rendimiento de E8.

Una repetición inmediata del perfil corto recibió cuatro respuestas `ANTIVIRUS_UNAVAILABLE`. Tras reiniciar el contenedor de ClamAV del ensayo, las cuatro cargas volvieron a completarse y su p95 fue de 910,9 ms.

## Entrega de mercancía bajo carga

`pnpm test:load:delivery` prepara el caso de recepción y despacho en PostgreSQL desechable. La API solicita y autoriza cada pedido por separado, reserva un pallet y prepara el despacho. La medición empieza con las autorizaciones vigentes y abarca el `POST /v1/agd/release-orders/:id/deliver` hasta leer la respuesta completa.

| Perfil   | Pedidos | Sesiones de despacho | Sesiones de fondo | Depósitos activos |
| -------- | ------: | -------------------: | ----------------: | ----------------: |
| `smoke`  |       6 |                    2 |                 6 |                 2 |
| `design` |      60 |                   20 |               180 |                50 |

Los pedidos comparten lote, custodia y levante. La carga de fondo alterna listados WMS y documentales y añade ubicaciones de pallets en otros depósitos. El ensayo usa el antivirus simulado de la prueba de integración solo para preparar la documentación. La medición de entrega excluye las cargas de archivos y el cruce de puerta.

```powershell
pnpm test:load:delivery

$env:AGD_LOAD_PROFILE = 'design'
$env:AGD_LOAD_REPORT = Join-Path $env:TEMP ("agd-entrega-" + [guid]::NewGuid() + ".json")
pnpm test:load:delivery
```

El informe separa p95 de todos los intentos, p95 de las entregas exitosas y latencia del tráfico concurrente. El objetivo es p95 inferior a 2 s con todos los pedidos entregados. Dos reintentos concurrentes de un pedido ya entregado se reportan aparte. La prueba concilia un acta, un pase, un movimiento, una reserva consumida y un consumo de levante por pedido entregado. También comprueba las ocho condiciones de liberación, el evento de entrega y el saldo final de custodia.

### Resultado local del 18 de diciembre de 2026

| Perfil                      | Entregados |      Errores de entrega | p95 de intentos | p95 de entregas exitosas | Saldo en custodia |
| --------------------------- | ---------: | ----------------------: | --------------: | -----------------------: | ----------------: |
| `smoke`                     |     6 de 6 |                       0 |        647,7 ms |                 647,7 ms |        92 pallets |
| `design`, primera ejecución |   57 de 60 |              3 HTTP 500 |      3.970,8 ms |               4.099,7 ms |        41 pallets |
| `design`, confirmación      |   54 de 60 | 3 HTTP 500 y 3 HTTP 409 |      4.761,7 ms |               4.761,7 ms |        44 pallets |

En la primera ejecución se conciliaron las 57 entregas y en la segunda se conciliaron las 54. Cada entrega produjo un acta, un pase, un movimiento, una reserva consumida y un consumo de levante. Los dos reintentos de cada ejecución devolvieron la entrega existente y las cantidades se mantuvieron. En la confirmación, las seis órdenes fallidas conservaron sus reservas y el saldo físico de 44 pallets coincidió con custodia. El objetivo de entrega quedó pendiente en ambas ejecuciones por la latencia y los errores observados.
