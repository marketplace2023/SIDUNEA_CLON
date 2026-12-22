# SIDUNEA

Monorepo creado con `pnpm dlx create-turbo@latest . --package-manager pnpm --example with-tailwind`.

## Plan de desarrollo

El plan por etapas está en [`docs/`](docs/README.md). Los documentos originales están en [`road_map/`](road_map).

## Magic UI y Aceternity UI

Los registros oficiales de [Magic UI](https://magicui.design/docs/installation) y [Aceternity UI](https://ui.aceternity.com/docs/cli) quedan configurados en los archivos `components.json` de las aplicaciones y de `packages/ui`.

Componentes iniciales instalados en el paquete compartido:

- Magic UI: `BlurFade`.
- Aceternity UI: `BentoGrid` y `BentoGridItem`.

```tsx
import { BlurFade } from "@repo/ui/components/blur-fade";
import { BentoGrid, BentoGridItem } from "@repo/ui/components/bento-grid";
```

Para agregar otros componentes desde la carpeta principal:

```sh
pnpm dlx shadcn@latest add @magicui/number-ticker -c packages/ui
pnpm dlx shadcn@latest add @aceternity/hover-border-gradient -c packages/ui
```

Las dependencias de cada componente se instalan en `@repo/ui`.

## Requisitos

- Node.js 24 (ver `.nvmrc`).
- pnpm 10.33.4 (definido en `packageManager`).
- Docker Desktop o Docker Engine con Compose.

## Desarrollo

En PowerShell, desde la raíz, copia los ejemplos si es la primera vez. Si PostgreSQL ya usa el puerto 5432, elige otro `AGD_POSTGRES_PORT` en `.env` y usa ese puerto en las tres URL de base de datos.

```powershell
Copy-Item .env.example .env
Copy-Item apps/api/.env.api.example apps/api/.env.api
Copy-Item apps/api/.env.worker.example apps/api/.env.worker
$key = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"
(Get-Content apps/api/.env.api) -replace '^MFA_ENCRYPTION_KEY=.*', "MFA_ENCRYPTION_KEY=$key" | Set-Content -Encoding utf8 apps/api/.env.api
Remove-Variable key
pnpm install --frozen-lockfile
pnpm db:up
pnpm --filter @repo/contracts build
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- Aplicación principal: http://localhost:3000
- Documentación: http://localhost:3001
- API: http://127.0.0.1:4000/v1/health
- Contrato HTTP: http://127.0.0.1:4000/v1/openapi.json

La aplicación principal consulta `/v1/health` a través del proxy local de Next. En producción, el proxy inverso debe dirigir `/v1` a la API. `pnpm db:down` detiene los servicios locales y conserva sus datos.

## Estructura

```text
apps/
  api/                     API NestJS, worker, migraciones y semilla
  web/                     Next.js, TanStack Query y Zod
  docs/                    Documentación con Next.js
packages/
  contracts/               Contratos Zod de API compartidos
  ui/                      Componentes shadcn/ui y estilos compartidos
  tailwind-config/         Configuración compartida de Tailwind CSS 4 y PostCSS
  eslint-config/           Configuración compartida de ESLint
  typescript-config/       Configuración compartida de TypeScript
```

Los componentes compartidos se importan desde `@repo/ui/components/button` o `@repo/ui/components/card`. Ambas aplicaciones usan los mismos estilos y variables de tema de `packages/ui/src/styles.css`.

Para agregar componentes shadcn/ui desde la raíz:

```sh
pnpm dlx shadcn@latest add input dialog -c apps/web
```

La configuración del monorepo dirige los componentes a `packages/ui/src/components`.

La tarjeta de estado usa TanStack Query y valida el resultado con `@repo/contracts/system/health`. La API distingue una base no disponible de un antivirus degradado.

## Verificación y producción

```sh
pnpm verify
pnpm --filter web exec playwright install chromium
pnpm exec turbo run test:e2e
pnpm --filter web start
```

`pnpm verify` comprueba formato, tipos, lint, límites de módulos, pruebas y compilación. Las pruebas de la API crean una instancia PostgreSQL aparte con Testcontainers. Si CI proporciona `TEST_ADMIN_URL`, debe ser una instancia desechable exclusiva de las pruebas. Playwright crea otra base PostgreSQL desechable con cuentas de prueba, usa ClamAV local y arranca su propia API y web en los puertos 4400 y 3300.

## Recorrido de E1

Para administrar la primera instalación de desarrollo, crea la cuenta de plataforma después de migrar y sembrar la base.

```sh
pnpm --filter api cli create-platform-admin --login admin.local --name "Administrador local"
```

El comando muestra una contraseña temporal una sola vez. La cuenta de plataforma la cambia y configura el autenticador al entrar. Desde Administración puede activar cuentas registradas, revisar el RIF y revisar las habilitaciones. Cada decisión queda ligada a una versión del respaldo. Desde Documentos se pueden cargar versiones, observarlas y conceder lectura temporal. El worker reexamina archivos en cuarentena y avisa de los vencimientos.

El plan y la validación pendiente de la matriz de permisos se detallan en [Etapas](docs/03-etapas.md) y [Decisiones](docs/05-pendientes-y-decisiones.md).

## Catálogo de Marketplace

Después de migrar, el catálogo está disponible en `/` y `/buscar`. Una empresa verificada crea su perfil en `/app/ventas`. Las cuentas con el rol de prestador pueden registrar una publicación, asignarle una tarifa vigente y enviarla a moderación. Una cuenta de plataforma con el rol Moderador del marketplace toma la decisión en `/app/moderacion`. Al aprobarse, la ficha aparece en `/servicios/<slug>` y en el perfil público del prestador.

Cada publicación tiene una variante y una categoría.

La cuenta inicial de moderación se crea desde el entorno de administración. La contraseña temporal se muestra una vez y el primer acceso pide cambiarla y configurar el autenticador.

```sh
pnpm --filter api cli create-market-moderator --login moderacion.local --name "Moderación local"
```

## Cotizaciones, carrito y pedidos

Una cuenta con permiso de compra puede abrir `/app/compras` y enviar una solicitud a entre uno y diez prestadores verificados. Cada prestador responde desde `/app/ventas/cotizaciones`. La empresa compradora compara las respuestas y agrega la versión aceptada al carrito. Las fichas con tarifa publicada también permiten agregar el servicio directamente.

`/carrito` agrupa las líneas por prestador y separa los importes por moneda. La confirmación verifica la vigencia, el precio y los cupos. Si la tarifa cambió, el carrito muestra el importe anterior y el actual y pide aceptar el nuevo. Al confirmar, Compras muestra el pedido y sus subpedidos. Cada prestador consulta sus líneas desde `/app/ventas/pedidos`.

## Soporte y ayuda

En `/app/soporte`, cualquier cuenta activa puede abrir un ticket y consultar su conversación. La bandeja de plataforma permite asignar el caso, cambiar la prioridad, enviar respuestas, escribir notas internas y cerrar con una resolución. Los avisos enlazan al ticket.

El plazo de primera respuesta se calcula de lunes a viernes, de 08:00 a 17:00 en Caracas, con los feriados registrados en el catálogo. La primera respuesta pública de soporte detiene el cómputo.

En `/app/soporte/articulos`, el personal autorizado puede guardar borradores, publicar y retirar artículos. El centro público de `/ayuda` muestra los publicados y permite buscar por texto y etapa.

Crea la primera cuenta de soporte después de migrar y sembrar la base. El primer acceso exige cambiar la contraseña temporal y configurar el autenticador.

```sh
pnpm --filter api cli create-support-agent --login soporte.local --name "Soporte local"
```

## E3 · Depósito y órdenes de ingreso

Gerencia u Operaciones configura la capacidad del recinto desde **Depósito → Recintos y capacidad**. El permiso de operación se revisa desde la gestión de habilitaciones de E1 y debe estar ligado al recinto. El supervisor configura almacenes, zonas y ubicaciones desde **Almacenes**, incluida la capacidad y el motivo de bloqueo de cada ubicación.

Al confirmar un subpedido de almacenaje, el worker abre un contrato en borrador para el AGD. Comercial también puede abrir el borrador desde un subpedido confirmado anterior al despliegue. El contrato conserva las tarifas y las condiciones de la cotización, cuando existe. Comercial completa el recinto, la mercancía, el valor y las fechas, vincula una versión aprobada del documento firmado y lo envía a revisión. Otra persona con permiso de Gerencia o Jurídico lo aprueba. La activación pone el subpedido en ejecución.

Desde un contrato vigente, el depositante o el AGD prepara la orden de ingreso. Operaciones autoriza en el recinto correspondiente. La API comprueba la vigencia del contrato y de la habilitación, y reserva el cupo en una sola transacción. Las líneas usan la unidad de capacidad del recinto. Este recorrido termina en la orden autorizada y deja preparada la referencia que usará la recepción física.

## E3 · Recepción física

En **Recepción**, registra la llegada desde una orden autorizada y confirma que verificaste el vehículo, el conductor y la guía de transporte. En **Operación WMS**, el operario registra cantidades y daños sin ver lo esperado. Si hay diferencias o daños, otra persona debe hacer el reconteo. Se pueden adjuntar hasta seis fotografías por conteo.

Al confirmar, se registran las existencias, la custodia, las discrepancias y el acta. Las unidades dañadas entran en cuarentena. Las conformes quedan disponibles al ubicarlas en almacenaje. Puedes indicar una ubicación inicial al confirmar o usar el lector de códigos de barras para ubicarlas después. Las ubicaciones con límite de peso requieren registrar el peso de cada unidad.

El worker genera el PDF del acta. La pantalla permite descargarlo, imprimir etiquetas Code 128 y vincular la copia firmada cargada en Documentos. El límite por confirmación es de 10.000 unidades de manejo.

### Discrepancias, cierre y conciliación

Desde una recepción confirmada, Operaciones o Jurídico puede asignar responsables y resolver discrepancias. Para resolver, vincula una versión disponible de un acta de diferencias cargada en Documentos. Operaciones puede cerrar el ingreso cuando cada discrepancia tenga responsable o resolución. Las discrepancias asignadas siguen disponibles para resolverse después del cierre.

El worker concilia diariamente a la **01:00, hora de Caracas**. Compara por lote las existencias de WMS con el saldo de custodia, incluidas las unidades en cuarentena. **Conciliación** muestra el último resultado por recinto y el código del incidente generado cuando hay diferencias.

### Reservas y cargos

En **Reservas**, Operaciones selecciona un lote de custodia, indica la cantidad y registra el motivo. El sistema asigna existencias disponibles en ubicaciones habilitadas. Una reserva se puede liberar desde el lote y vence a las 24 horas. El worker procesa los vencimientos cada cinco minutos.

En **Cargos**, Finanzas elige el contrato, el rango de fechas y las tarifas congeladas que corresponden al almacenaje o a la entrada. El almacenaje usa la regla de días del contrato y muestra los tramos de saldo y su precio. La tarifa de entrada se aplica sobre la cantidad recibida una vez por custodia. Repetir las fechas devuelve los cargos existentes del período, y un solapamiento parcial de almacenaje devuelve un conflicto.

Finanzas aprueba cada cargo calculado. El AGD y el depositante pueden consultar los cargos y el detalle de los tramos desde el contrato.

## E4 · Mandatos y expedientes aduaneros

1. El depositante carga el poder en **Documentos** con el tipo `AGD-AGD-DOC-INF-002` o `AGD-SID-DOC-INF-001`. En **Aduana → Otorgar mandato** selecciona un contrato vigente, una agencia verificada, la licencia, las fechas y las facultades.
2. Jurídico consulta el documento y aprueba o rechaza el mandato. El acceso del agente depende de la versión revisada y de la vigencia del mandato en hora de Caracas. Jurídico también puede revocarlo.
3. El agente autorizado o el coordinador abre el expediente y registra el HBL. El agente puede proponer vínculos para custodias del contrato cuya referencia BL coincida con el número del HBL y cuya unidad coincida. Si el ingreso carece de referencia, el coordinador puede proponer el vínculo manualmente.
4. Otra persona de Coordinación o Jurídico revisa el vínculo. Aprobar una nueva versión reemplaza la anterior y conserva el historial. El expediente queda pendiente de régimen.

### E4.2 · Gestión aduanera

En **Aduana → Regímenes y permisos**, Jurídico registra la fuente, la vigencia y los requisitos. Otra persona con permiso de catálogo publica la versión. El agente o el coordinador selecciona el régimen en el expediente. La selección fija su versión y las partidas con clasificación manual incorporan los permisos que coinciden por prefijo.

En **Transporte**, registra el manifiesto y asocia los HBL a su MBL. El expediente muestra las diferencias de bultos y peso y conserva las conciliaciones. En **Declaración**, comprueba los totales de FOB, flete y seguro antes de enviar a revisión. Usa el mismo código para preparar una nueva versión. El cálculo CIF es referencial.

En **Estados oficiales**, transcribe el hecho comunicado y selecciona una versión documental aprobada. El levante requiere HBL y cantidad. Otra persona revisa la evidencia. La aprobación interna del expediente comprueba los requisitos y el levante. En **Retenciones** se controla todo el expediente y en **Retenciones por custodia** se puede bloquear mercancía incluso antes de vincularla. Una retención oficial exige documentos de colocación y levantamiento distintos.

### E4.3 · Cumplimiento fiscal documental

En **Fiscal → Arancel**, Contabilidad carga la edición del arancel desde un CSV. En **Fiscal → Reglas**, prepara el IVA, la tasa y la unidad tributaria con su fuente, fórmula y vigencia. Otra persona de Jurídico publica o aprueba. El arancel vigente se consulta sin cuenta en `/arancel`. Los tributos se calculan solos al validar la DUA y el resultado conserva las versiones usadas. Los porcentajes de prueba no son tarifas reales.

En **Fiscal → Expedientes**, registra la liquidación oficial (SID-015) y vincula los comprobantes (SEN-008 o SID-016). Usa versiones documentales aprobadas y vigentes. Una persona distinta de quien cargó y registró la evidencia revisa cada comprobante. Solo los pagos conformes cubren la liquidación. Sin liquidación registrada ni exención justificada, la condición queda desconocida.

En **Obligaciones**, registra el período y vencimiento. El proceso diario de las 00:20 de Caracas avisa con tres días de antelación y marca los vencimientos. Para cerrar se requiere un acuse o comprobante conforme. En **Requerimientos**, Jurídico adjunta la comunicación y su respuesta antes del cierre.

### E4.4 · Liberación y puerta

En **Depósitos** o **Despacho**, selecciona la custodia, la cantidad y un poder u orden de retiro aprobado (AGD-002 o AGD-015). El receptor debe ser usuario activo del depositante. Verifica su identificación contra el soporte. Cuando el perfil tiene un número de identificación registrado, el sistema comprueba también que coincida.

En **Despacho**, cada ronda muestra las ocho condiciones y el responsable. Si la custodia no está sujeta a control aduanero, Coordinación propone una declaración con documento y otra persona la revisa. Operaciones puede solicitar una justificación para P, F o V cuando el dato falta. Jurídico la aprueba. Un resultado adverso siempre prevalece.

Gerencia u Operaciones autoriza con MFA reciente y una identidad distinta de la solicitante. La autorización dura 24 horas por defecto, configurables por recinto. El bloqueo o vencimiento conserva la reserva y la preparación durante 72 horas. Anular devuelve el saldo inmediatamente.

Despacho registra conductor, placa, bultos y peso. Se cuenta un bulto por unidad de manipulación reservada. Cuando todas tienen peso registrado se compara la suma proporcional con el pesaje. Al entregar, comprueba de nuevo la identificación del receptor. La operación registra el acta, el consumo de levante y el movimiento de salida.

En **Puerta**, contrasta el pase con el vehículo presente y escribe los datos observados. Una discrepancia o retención impide confirmar el cruce. Antes de cruzar, otra persona autorizada puede revertir la entrega con motivo y devolver la mercancía a cuarentena. El control de prendas y deuda contractual depende de E5.

### E5a · Facturación administrativa y cobros

Usa el perfil de organización en **ERP**. En **Configuración**, Contabilidad abre un período, crea las cuentas y los centros de costo y asigna el debe y el haber de cada hecho. Si falta una regla, el asiento queda en borrador. Después de configurarla, usa **Aplicar regla contable**. En **Liquidaciones**, registra la tasa vigente como fracción de uno. El 5 % de las pruebas se expresa como 0.05. No se instala una tarifa predeterminada.

Finanzas factura cargos aprobados o ejecuciones aceptadas del mismo subpedido y moneda. El prestador registra los servicios externos con evidencia en **Ventas** y el cliente los revisa en **Compras**. La factura es administrativa. La factura fiscal se adjunta por separado. Una nota de crédito total sin abonos anula la factura y libera sus líneas para volver a facturarlas.

En **Compras → Facturas**, el cliente registra el comprobante de un pago efectuado fuera del sistema. En **ERP → Cobros**, otra persona verifica el soporte. Solo la aprobación reduce el saldo. El control de referencias ignora mayúsculas y minúsculas por banco y prestador. El sistema no transfiere fondos.

En **Conciliación**, registra primero la cuenta bancaria y el documento aprobado. Importa un CSV de hasta 500 movimientos de cobro, con encabezado `fecha;referencia;importe`, fechas AAAA-MM-DD y punto decimal. Revisa la vista previa y confirma las coincidencias. Las diferencias requieren motivo. El cierre de período comprueba los borradores y las conciliaciones pendientes.

**Liquidaciones** agrupa las comisiones por prestador, fechas y moneda. Una disputa abierta detiene la liquidación del subpedido. La revisión requiere una persona distinta de quien la preparó. El cliente puede reseñar los subpedidos cumplidos. Moderación revisa las reseñas y resuelve disputas.

**Libros fiscales** genera compras y ventas a partir de las facturas y notas. Registra retenciones documentadas y compara el impuesto del libro con el total declarado externamente. No presenta declaraciones a la autoridad. En **Títulos**, el certificado requiere un dictamen jurídico aprobado y vigente, y una segunda persona. Una prenda vigente bloquea la salida. Se añadió el tipo interno AGD-AGD-DOC-JUR-001 a los 144 tipos de origen.

### E5b · Compras, pagos y presupuesto

Abre **Abastecimiento** con el perfil de organización. El alcance piloto corresponde a P-ERP-05, P-ERP-06 y P-ERP-09. La validación contra AGD-ERP-EBOOK-001 sigue pendiente.

1. Contabilidad configura el centro, el período abierto, el banco y las reglas `factura_proveedor` y `pago_proveedor` en ERP. En **Abastecimiento → Configuración** fija límites por rol, moneda y operación. Sin límite se bloquea la aprobación. Finanzas registra al proveedor.
2. En **Compras**, solicita los artículos con justificación, cantidades y precios. Finanzas prepara una orden por requisición. Otra persona de gerencia aprueba ambas. Registra cada recepción con una versión aprobada de AGD-ERP-DOC-INF-005. Una entrega parcial deja la orden abierta.
3. Con la entrega completa, Finanzas captura una factura por orden con soporte AGD-ERP-DOC-INF-006. El sistema contrasta los datos ingresados con cada línea recibida. En **Pagos**, gerencia aprueba el total con impuesto. El asiento se imputa al centro de la requisición.
4. Finanzas prepara pagos parciales o totales contra saldo disponible. Cada orden reserva su importe. Otra persona autoriza con MFA de menos de 15 minutos. Finanzas registra el pago ya realizado en el banco con fecha, referencia y AGD-ERP-DOC-INF-009. La aplicación no envía transferencias.
5. En **Presupuesto**, Contabilidad propone el importe y gerencia lo aprueba. La desviación se calcula por centro, cuenta de gasto, moneda y fechas inclusivas. Suma el debe menos el haber de los asientos contabilizados, incluidas reversiones, y resta el presupuesto. Un resultado positivo señala un exceso. Los borradores contables quedan fuera.

### E6.1 · Plan de terminal

En **Plan de terminal** (`/app/tos/plan`), selecciona el perfil de planificación del recinto. Se requiere un recinto terminal activo con habilitación revisada y documento vigente. Registra la capacidad en TEU, los muelles, los equipos y las escalas. La agenda usa el horario local del dispositivo. Eslora y calado se expresan en metros.

El planificador propone una franja dentro de la escala. Un administrador distinto la aprueba. La aprobación sustituye los planes anteriores de la escala. Cambiar ETA o ETD invalida las propuestas y aprobaciones, cancela los trabajos programados y genera un aviso para planificación.

Cada inspección requiere una versión aprobada AGD-TOS-DOC-INF-010. Hasta integrar E7, el administrador verifica la constancia AGD-LMS-DOC-INF-014 y la vincula al operador y tipo de equipo. Ambos documentos deben tener vigencia suficiente para el turno. La programación comprueba la disponibilidad del equipo y del operador.

Este bloque abarca CU-049, CU-050 y P-TOS-01. El siguiente bloque utiliza los muelles y trabajos programados aquí.

### E6.2 · Estiba y patio

En **Estiba y patio** (`/app/tos/patio`), el planificador crea bloques por bahía, fila y nivel, con clase de carga y TEU máximos por posición. En la pestaña **Estiba** prepara la lista completa para una escala planificada. Cada línea identifica la maniobra, posición a bordo, contenedor, tipo ISO, clase, precinto y BL. La numeración incluye el dígito de control ISO 6346. El piloto admite los códigos de longitud 2, 4 y L con 1, 2 y 2,25 TEU respectivamente. Los refrigerados quedan fuera.

El administrador aprueba la última versión. Las anteriores se conservan. Al registrar el atraque dentro de la ventana aprobada, se abren las visitas de descarga. Una nueva versión pendiente impide atracar.

El operador de patio confirma la descarga durante su turno de grúa de muelle. Los TEU cuentan desde la descarga, incluso si falta asignar posición. Elige una posición libre del bloque adecuado. Un nivel superior necesita apoyo y para mover la base hay que retirar primero lo que tenga encima. **Movimientos** muestra las 100 maniobras más recientes y las remociones con origen y destino.

Para volver a embarcar, incluye el contenedor como carga en la estiba del buque de destino. Al confirmar la carga se comprueban los datos y se libera la posición. Termina el trabajo cuando se hayan completado sus maniobras.

Este bloque cubre CU-051, CU-052 y P-TOS-02. La puerta utiliza estas posiciones y comprueba el apilamiento antes de liberar un retiro.

### E6.3 · Citas, puerta, pesaje y retenciones

En **Puerta de terminal** (`/app/tos/gate`), el planificador publica franjas con cupos. Para un retiro asigna una visita de patio a un transportista. Para una entrega anuncia el contenedor, tipo ISO, clase, precinto y BL. El piloto utiliza una asignación por visita y maniobra para limitar el acceso de cada empresa.

En **Mis viajes** (`/app/transporte`), el transportista elige una franja de la terminal asignada e identifica al conductor y la placa. También puede reservar el planificador. La confirmación consume un cupo y cancelar antes de entrar lo devuelve. Se muestran como vencidas las citas sin ingreso al finalizar la franja. El turno controla la hora de entrada. Una vez dentro, el camión puede completar los controles aunque termine la franja.

El operador contrasta la placa y la identificación en cada cruce. Tras el ingreso registra el peso bruto y la tara en kg con una báscula operativa de inspección vigente. La captura es manual. Luego emite el acta de intercambio de equipo (EIR) con precinto, condición, daños y representante del transportista. Los comprobantes y actas quedan disponibles en el historial de ambos perfiles.

El administrador de terminal puede retener una visita con origen y motivo. Otra persona debe documentar el levantamiento. Una retención activa impide la salida por puerta y el embarque. Los cruces rechazados de una cita identificada conservan su motivo. Una salida válida libera la posición de retiro o incorpora la entrega al patio para su ubicación.

Este bloque cubre CU-053, CU-054, P-TOS-03 y P-TOS-04. El retiro pasa a `en_transferencia`. La conciliación con el AGD y el cambio de custodia corresponden a CU-055.

### E6.4 · Transferencia de terminal al AGD

En **Transferencias** (`/app/transferencias`), el AGD identifica el contenedor y la terminal de origen. Para este piloto, una transferencia corresponde a un ingreso completo y usa una sola unidad de conteo (UND, CAJ o PAL). La cantidad se compara con el total físico del acta, sin convertir TEU ni peso a bultos.

1. Recepción u Operaciones selecciona un ingreso autorizado o solicita preparar un borrador a partir de un contrato vigente y una llegada prevista. La terminal únicamente ve solicitudes para contenedores con retiro asignado en su recinto.
2. Puerta selecciona el retiro, registra los bultos enviados y prepara la transferencia. Para confirmar la salida se requiere un cruce de retiro con el mismo transportista, visita y precinto.
3. El proceso de eventos vincula el ingreso existente o crea el borrador. Operaciones debe autorizar los borradores por el circuito normal. Hasta completar el vínculo no se admite la llegada de un ingreso reservado para transferencia.
4. El AGD registra la llegada, completa el conteo y captura el precinto observado al confirmar. El acta y su PDF conservan ese dato. Una diferencia de cantidad o precinto abre una discrepancia de transferencia con responsable por determinar. La diferencia se calcula restando los bultos enviados de los recibidos.
5. Al vincular el acta firmada, el AGD inicia la custodia y el proceso de eventos marca la visita como entregada. La firma no cierra las discrepancias abiertas. Usa **Actualizar transferencias** para consultar el resultado después de procesar los eventos.

### E7.1 · Cursos versionados y matrícula por cohorte

La migración `0025_lms.sql` habilita el circuito de formación. En una organización de tipo academia, asigna perfiles de Instructor (PR-009), Academia (PR-010) y Alumno (PR-008). La persona que aprueba debe ser distinta de quien escribió la versión.

1. En **Instructor** (`/app/instructor`), crea un curso con código y enlace único. También puedes importar una vez el catálogo inicial de 9 rutas y 24 borradores para tu academia. La lámina RE-001 p. 13 identifica las rutas y cuatro cursos con título y duración (LMS-CR02, 05, 11 y 15). Los 20 códigos PROP son propuestas con una hora provisional. La modalidad, la agrupación de los cursos y el mínimo inicial de 70 son editables o propuestos para el piloto. Revisa estos valores antes de publicar.
2. Guarda objetivos, instructor, duración, nota mínima, lecciones ordenadas y consigna teórica. Si añades una práctica, incluye la rúbrica. Para video y documento se requiere una URL HTTPS con derechos de uso. Envía la versión guardada a revisión.
3. En **Academia** (`/app/academia`), otra persona revisa el contenido, devuelve el borrador o lo publica. La ficha en `/cursos/:slug` muestra programa, requisitos, fechas y cupos. El catálogo público excluye el contenido privado de las lecciones y las consignas.
4. Abre una cohorte sobre la versión publicada. Selecciona un alumno activo de la academia y registra la referencia del convenio que autoriza la matrícula. La operación reserva el cupo y fija la versión en la misma transacción. El alumno accede en **Mi aprendizaje** (`/app/aprendizaje`).
5. Crear otra versión copia el programa, las lecciones y las evaluaciones. Al publicarla se retira la anterior del catálogo y se conservan las matrículas existentes. Retirar la última versión oculta la ficha pública.

### E7.2 · Compra de plazas y avance por lección

1. Aplica `0026_learning.sql` y ejecuta el worker. En Ventas publica una oferta de tipo Curso, categoría Formación y precio por tarifa. Al abrir una cohorte en Academia, vincula la oferta o conserva el alta exclusiva por convenio.
2. Desde la ficha pública, el comprador puede reservar una plaza para sí mismo por oferta. El pedido confirmado descuenta el cupo. El worker procesa `market.order.confirmed` y genera una solicitud vinculada al subpedido. En **Academia → Seguimiento por cohorte**, activa la matrícula para permitir el acceso. Cancelar el subpedido libera la plaza y retira el acceso.
3. **Mi aprendizaje** guarda la última lección pendiente y el avance máximo registrado. Para videos reproducibles en el navegador guarda la posición. Para texto, actividades y documentos cuenta el tiempo visible en la lección. El alumno también puede guardar manualmente o marcar la lección como completada.
4. La academia puede consultar el avance por cohorte y el instructor el de sus propias versiones. Para alumnos externos se muestra la referencia del subpedido. Al completar todas las lecciones el sistema habilita la evaluación.

### E7.3 · Banco de preguntas, intentos y calificación

La migración `0027_assessments.sql` establece dos intentos y 60 minutos por evaluación como valores iniciales. La persona autora puede ajustar ambos en el borrador. Los límites se aplican por separado a teoría y práctica.

1. En **Instructor → Banco de preguntas**, añade preguntas de selección única o múltiple, verdadero o falso y abiertas. Editar crea otra revisión y requiere volver a definir la clave. Al clonar el curso se copia el banco activo. La publicación fija el contenido de la versión. Cuando el banco está vacío, la consigna teórica funciona como pregunta abierta.
2. En **Mi aprendizaje**, completa las lecciones e inicia la teoría. El servidor fija el plazo y conserva una copia privada de las preguntas y sus claves. El tiempo sigue corriendo al salir. Las respuestas se guardan al enviar. Un intento vencido consume un intento y se anula al entregar o al solicitar otro.
3. La corrección de preguntas cerradas exige coincidencia exacta de las opciones. Cada pregunta pesa lo mismo. En **Instructor → Calificaciones pendientes**, el evaluador asigna notas entre 0 y 100 a las respuestas abiertas y escribe sus comentarios. No puede calificarse a sí mismo.
4. La práctica se habilita al aprobar teoría. Cada línea no vacía de la rúbrica es un criterio con igual peso. Para calificar se selecciona la versión vigente y aprobada de una evidencia de la academia de tipo `AGD-LMS-DOC-INF-013`.
5. Cada parte debe alcanzar por separado la nota mínima del curso. Agotar los intentos de una parte sin aprobarla deja la matrícula como `no_aprobada`. Aprobar todas las partes la deja como `completada` y emite `lms.enrollment.completed` una sola vez.

### E7.4 · Constancias y competencias

1. En **Instructor**, define en el borrador los códigos de competencia y, si corresponde, la vigencia en meses. Dejar la vigencia vacía genera constancias sin vencimiento.
2. Al aprobar el curso, el worker genera una sola constancia PDF por matrícula. La tarea horaria recupera aprobaciones pendientes de más de diez minutos. Configura `WEB_ORIGIN` en el worker con la URL pública de la web para el QR y comparte `FILES_DIR` con la API.
3. Descarga el PDF vigente desde **Mi aprendizaje** o **Academia**. El QR abre `/constancias/[code]`. También puedes ingresar el código en `/constancias`. La consulta pública muestra las iniciales del titular y el estado sin entregar el archivo.
4. En **Organización**, un responsable con permiso `lms.competency.validate` puede validar una competencia del curso para otro miembro activo de su empresa. La constancia acredita formación interna y no concede habilitación legal.
5. La academia puede revocar la constancia indicando el motivo. La vigencia incluye el último día en hora de Caracas. La revocación y el vencimiento se propagan a las competencias vinculadas.

### E7.5 · Matriz y tareas críticas

En **Organización → Competencias profesionales**, crea un puesto con sus códigos de competencia y asigna los miembros. Guardar de nuevo el mismo código de puesto reemplaza sus requisitos. Cada fila muestra el estado de una persona, los cursos publicados asociados y la fecha de vencimiento. El aviso «vence pronto» cubre los próximos 30 días, incluido el último día de vigencia.

La matriz orienta la formación. Para exigir una competencia en la operación, registra por separado el requisito y su fecha de inicio con alcance de organización. Las reglas se acumulan y se aplican en hora de Caracas. Una vez registradas no se pueden desactivar desde la interfaz.

| Permiso             | Momento de comprobación                                                   |
| ------------------- | ------------------------------------------------------------------------- |
| `tos.job.manage`    | Al asignar al operador de equipo y al descargar, cargar o cerrar el turno |
| `tos.cargo.operate` | Al descargar, cargar o cerrar el turno                                    |
| `tos.yard.operate`  | Al ubicar en patio                                                        |

El sistema mantiene las verificaciones de equipo, inspección y credencial. Si falta una competencia obligatoria vigente del empleador, responde 422 `COMPETENCY_REQUIRED` con el código faltante. El supervisor puede revocar un registro con motivo sin invalidar la constancia académica.

### E8.1 · Reportes con fecha de corte

En **Bitácora → Informes con fecha de corte**, aplica los filtros antes de generar el detalle de eventos o el resumen por acción y resultado. El corte usa el final del período en Caracas o el momento de la solicitud, lo que ocurra primero. **Repetir corte** reutiliza los filtros y el instante original. La consulta excluye los eventos posteriores.

- La API acepta la solicitud con HTTP 202. El worker procesa el evento `ops.report.requested` en una transacción `REPEATABLE READ` y notifica al solicitante. Deben estar activos la API y el worker.
- El permiso `ops.audit.read` se exige para solicitar, consultar y descargar. El historial muestra las últimas 50 solicitudes propias de la organización y el recinto activos.
- PDF, CSV y XLSX usan las mismas filas ordenadas. El SHA-256 del informe cubre alcance, versión, parámetros, columnas y datos. Cada archivo tiene además su propio hash, verificado al descargar. La descarga queda en la bitácora.
- El límite inicial es de 10 000 filas por informe. Si se supera, se informa el error sin truncar los datos. Los archivos se guardan en PostgreSQL, caducan a los 30 días y una tarea horaria elimina el contenido vencido.
- Las definiciones iniciales se mantienen en `apps/api/src/modules/audit-support/application/report-definitions.ts`. Ambas utilizan exclusivamente la bitácora. La solicitud de un informe no activa el lago ni autoriza el uso de datos reales.

### E8.2 · Paneles operativos

Abre **Paneles** en el menú de la organización activa. Cada usuario ve las opciones correspondientes a sus permisos. El panel indica la hora de los datos en Caracas y se actualiza cada minuto o al pulsar **Actualizar panel**. Abre una cifra para consultar los registros y las cantidades utilizadas. Las tasas muestran numerador y denominador por fila. Sin denominador o sin observaciones para una media se muestra «Sin muestra».

La entrada al espacio de trabajo desde la portada abre los paneles cuando la organización y el perfil tienen acceso. Cada panel agrupa sus indicadores en **Bloqueos y alertas**, **Agenda y vencimientos**, **Por revisar o aprobar** y **Estado de la operación**, según las fuentes disponibles. Sus accesos directos respetan los permisos y el alcance activo. La agenda incluye citas de terminal, ingresos previstos, vencimientos de autorizaciones de salida, pagos y competencias cuando corresponden al perfil.

| Panel           | Indicadores                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Cliente         | Pedidos en curso, saldo por moneda y, con permisos de depositante, custodia por unidad y documentos aduaneros faltantes            |
| Gerencia AGD    | Discrepancias abiertas, cargos sin facturar por moneda, ocupación por unidad, recepciones y permanencia media de custodias activas |
| Operaciones AGD | Ingresos de hoy, capacidad libre de hoy a seis días y líneas de servicio AGD pendientes de aceptación total en el recinto          |
| Supervisor WMS  | Antigüedad de cuarentenas, ocupación por zona y coincidencia de cantidades por lote entre WMS y custodia                           |
| Aduana          | Requisitos críticos, retenciones, vencimientos y expedientes por fase                                                              |
| Despacho        | Motivos de bloqueo de la última evaluación, estado de salidas y horas medias hasta entrega                                         |
| Finanzas        | Comprobantes, antigüedad de saldos, facturación neta y cobros aprobados por moneda                                                 |
| Terminal TOS    | Rechazos, citas, escalas, ocupación en patio y capacidad en TEU                                                                    |
| Formación       | Brechas por puesto, vencimientos a 30 días y aprobaciones según el alcance de empresa o academia                                   |
| Tecnología      | Eventos y trabajos fallidos, retraso máximo de pendientes vencidos y espacio libre del volumen documental                          |

Cada módulo aporta sus consultas al arrancar. `GET /v1/dashboards/{code}` valida el acceso y calcula los indicadores y sus listas en la misma transacción de lectura repetible. La capacidad proyectada descuenta ingresos autorizados y en recepción sin anticipar salidas. Los indicadores sin período explícito cubren todos los registros aplicables. El panel de TI requiere una organización de plataforma y permiso de gestión de trabajos.

**Fuente pendiente.** El sistema aún no registra solicitudes de ajuste WMS. TI muestra la última restauración verificada cuando hay evidencia. La comparación WMS–custodia mide concordancia de registros y no sustituye un conteo físico.

**Accesos de demostración locales.** Con la base migrada y sembrada y la API compilada, `pnpm --filter api db:demo` crea organizaciones y datos sintéticos y proporciona diez cuentas separadas. Los usuarios son `demo.cliente`, `demo.gerencia`, `demo.operaciones`, `demo.wms`, `demo.aduana`, `demo.despacho`, `demo.finanzas`, `demo.terminal`, `demo.formacion` y `demo.ti`. El comando imprime la clave inicial al crearlas. Si ya existen conserva la clave y los datos. Inicia sesión y abre **Paneles**. Cada cuenta conserva los requisitos de segundo factor de su rol.

### E8.3 · Conciliaciones nocturnas

Con la API y el worker activos, el trabajo `ops.reconcile` se programa a las **02:10 de Caracas**. La conciliación de custodia de las 01:00 y la verificación de sellos de las 02:00 conservan sus informes e incidentes. La bandeja **Conciliaciones** muestra la fecha de la última revisión por comparación, el registro de origen y los valores esperado y encontrado.

| Comparación       | Criterio                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| WMS y AGD         | Cantidad por lote y unidad de medida frente al saldo en custodia                                                   |
| TOS y AGD         | Bultos y precinto previstos frente al acta de recepción. Un traslado en tránsito sin recepción todavía no se marca |
| AGD y ERP         | Estado facturado, importe, moneda y subpedido frente a las líneas de facturas vigentes                             |
| Marketplace y ERP | Aceptación, cantidad, importe, moneda y subpedido de ejecuciones facturadas                                        |
| Fiscal y ERP      | Presencia, base e impuesto de facturas y notas en los libros de compras y ventas existentes                        |
| Bitácora          | Tramos con sello inconsistente, visibles en la organización de plataforma                                          |

El permiso `ops.reconcile.manage` permite consultar y explicar dentro de la organización y el recinto activos. `POST /v1/reconciliation-items/{id}/explain` exige entre 3 y 1500 caracteres y registra autor, fecha y auditoría. La explicación no modifica los saldos. Si se repite la misma diferencia, queda una sola entrada. Si deja de detectarse, pasa a corregida. Si cambian los valores, se conserva la anterior y se abre una nueva. La bandeja incluye todas las abiertas y explicadas y los últimos 30 días de correcciones. El historial anterior permanece en la base.

### E8.4 · Informe del piloto

En **Informe del piloto** (`/app/piloto`), Operaciones o Gerencia propone un período futuro en hora de Caracas, selecciona recintos AGD e identifica las versiones acordadas de requisitos y hechos. Otra persona, de Jurídico, debe confirmar el alcance antes del inicio. Con acceso limitado a un recinto solo se muestran pilotos exclusivos de ese recinto.

1. Al terminar el período, quien propuso el piloto pulsa **Capturar datos al cierre**. La captura es única. Conviene ejecutarla al corte porque los vínculos documentales modificados después se identifican como tales y no se reconstruyen versiones históricas que el sistema no conserve.
2. La metodología AGD v1 cuenta cada código aplicable una vez por expediente aduanero creado en el período. Comprueba la integridad del archivo y distingue cobertura, cobertura crítica y conformidad vigente. La trazabilidad contempla autorización, llegada y confirmación de cada recepción, y entrega y salida por cada cruce confirmado.
3. Operaciones coteja cada línea con el conteo físico y registra las discrepancias reales para calcular detección y falsos positivos. Se comparan conteos, entradas, ajustes y discrepancias. Cada cruce se contrasta con el acta, la autorización, la última ronda de ocho condiciones y las retenciones al cruzar. Un universo vacío queda **Sin muestra**.
4. Al emitir se fija el informe JSON. Su SHA-256 se puede comprobar con `Get-FileHash -Algorithm SHA256`. Operaciones y Jurídico registran por separado aceptación o rechazo y justificación vinculados a esa huella. PDF, CSV y XLSX incluyen las decisiones disponibles al descargarlos. La huella mostrada corresponde al JSON original.

Las pruebas usan datos sintéticos. La autorización y las condiciones para operar con datos reales están en [el plan de E8](docs/03-etapas.md).

### E8.5 · Copias y recuperación

Consulta la [guía de recuperación](docs/recuperacion.md) para activar la segunda copia de documentos, programar el archivado y probar la restauración aislada con `pnpm recovery drill`. El panel TI muestra la fecha, duración y referencias verificadas del último ensayo.

### E8.6 · Prueba de carga

`pnpm test:load` mide consultas, movimientos WMS y cargas de 2 MB por HTTP con PostgreSQL aislado y ClamAV. La [guía de ejecución](docs/prueba-de-carga.md) explica cómo ejecutar el perfil de 200 sesiones y guardar los percentiles, errores y volúmenes confirmados.

`pnpm test:load:delivery` mide la entrega de pedidos autorizados durante tráfico concurrente y coteja actas, pases, inventario, levante y custodia. Los perfiles y el objetivo de 2 segundos están en el [ensayo de entrega](docs/prueba-de-carga.md#entrega-de-mercancía-bajo-carga).

### Demostración del flujo operativo

Con PostgreSQL y ClamAV locales iniciados y la API compilada, ejecuta `pnpm --filter api db:demo:workflow`. El comando crea una base independiente, ejecuta el escenario integrado y genera un archivo `accesos.json` bajo `var/demos/`. El archivo incluye los 35 usuarios `flujo.*` y el requisito de MFA de cada rol.

Arranca la demostración con `pnpm --filter api dev:demo:workflow` y abre <http://127.0.0.1:3100>. El lanzador usa la última generación terminada y sirve su API en el puerto 4100. La base normal de AGD y sus cuentas existentes conservan sus datos.

El pedido `ORD-WMS` conecta la solicitud de cotización, el contrato y sus recepciones. El entorno también incluye ejemplos de aduana, despacho, terminal y finanzas, más una matrícula y un ticket. Toda la mercancía, los prestadores y los documentos de la demostración son sintéticos.
