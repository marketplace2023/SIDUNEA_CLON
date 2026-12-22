# Anatomía del Ecosistema AGD

**Libro técnico del ecosistema logístico-portuario AGD: visión, arquitectura, datos, motores, roles, interfaz, calidad, operación y hoja de ruta**

| Ficha              |                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Edición            | 1.0 · 21 de diciembre de 2026                                                                                       |
| Repositorio        | `SIDUNEA_CLON` (monorepo Turborepo + pnpm)                                                                          |
| Fuentes de diseño  | `road_map/` (RE-001, RE-002 y GOB) y la carpeta `docs/`                                                             |
| Fuentes técnicas   | Código de `apps/` y `packages/`, 34 migraciones SQL y una base PostgreSQL 18 migrada y sembrada                     |
| Cifras verificadas | 204 tablas · 11 esquemas · 13 módulos de API · 375 rutas HTTP · 39 perfiles · 129 permisos · 144 tipos documentales |
| Alcance            | Todo el ecosistema, sin omisiones. Las cifras de los anexos se generaron leyendo el código y la base, no a mano     |

> **Aviso de naturaleza.** El sistema es un expediente interno de un Almacén General de Depósito. No es SIDUNEA, no es el SENIAT y no se conecta con ningún organismo, banco ni naviera. Toda pantalla aduanera o fiscal muestra «NO OFICIAL». Las cifras del caso de demostración son sintéticas.

## Cómo leer este libro

La actualización de WMS del capítulo 17 agrega kardex, división de unidades y etiquetas SSCC-18. Los inventarios de los anexos corresponden al corte original del libro y conservan sus cifras.

El levante manual, la liquidación oficial por expediente y el cotejo del vigilante que describe este libro ya no existen. Los reemplazan el pago del boletín, el pase de salida y el control del Resguardo. También se añadieron tránsito, depósito In Bond, exportación y reembarque: ver el [motor aduanero](dominios/06a-motor-aduanero.md).

Los avisos COARRI pegados a mano, los acuses CODECO de la puerta y las reglas de arancel por prefijo tampoco existen. Los reemplazan los [mensajes electrónicos](dominios/13-mensajes.md) y el [arancel por ediciones](dominios/06a-motor-aduanero.md#arancel-en-línea).

El libro sigue el orden en que una persona nueva necesita entender el sistema:

| Parte  | Capítulos | Pregunta que responde                                                  |
| ------ | --------- | ---------------------------------------------------------------------- |
| I      | 1–3       | ¿Qué es, para quién y qué problema resuelve?                           |
| II     | 4–11      | ¿Cómo está construido por dentro?                                      |
| III    | 12–15     | ¿Quién puede hacer qué y cómo queda la evidencia?                      |
| IV     | 16–25     | ¿Qué hace cada uno de los ocho motores, paso a paso?                   |
| V      | 26        | ¿Cómo se mide y se controla la operación?                              |
| VI     | 27–28     | ¿Qué ve cada persona en pantalla?                                      |
| VII    | 29–32     | ¿Cómo se prueba, se demuestra, se recupera y cuánto aguanta?           |
| VIII   | 33–36     | ¿En qué etapa está, qué falta decidir y cómo se vende?                 |
| Anexos | A–M       | Inventarios completos: rutas, tablas, estados, permisos, documentos... |

Convenciones: los nombres técnicos (tablas, rutas, permisos, estados) aparecen `así`, tal como existen en el código. Los importes usan coma decimal. «Contraparte» es la empresa cliente de un registro; «dueña» es la que presta u opera.

## Índice

**Parte I · Visión**

1. Qué es el Ecosistema AGD
2. Actores del ecosistema
3. El recorrido integrado de una operación

**Parte II · Arquitectura**

4. Arquitectura general
5. Monorepo, tecnología y entornos
6. Módulos y límites de dependencia
7. Datos: PostgreSQL, esquemas y convenciones
8. Aislamiento entre organizaciones
9. Seguridad
10. Eventos, worker y trabajos programados
11. Convenciones de la API

**Parte III · Identidad y gobierno**

12. Identidad, organizaciones y acceso
13. Roles, permisos y separación de funciones
14. Documentos y evidencias
15. Bitácora, incidentes, soporte y ayuda

**Parte IV · Los ocho motores**

16. Marketplace
17. Almacén (WMS)
18. Depósito AGD: contrato, recepción, custodia y cargos
19. Títulos y garantías
20. Aduana documental
21. Cumplimiento fiscal documental
22. Liberación y puerta: las ocho condiciones
23. ERP y pagos
24. Terminal portuaria (TOS)
25. Formación y competencias (LMS)

**Parte V · Inteligencia operativa**

26. Paneles, reportes, conciliaciones, informe del piloto y lago de datos

**Parte VI · Experiencia de usuario**

27. Portal público
28. Espacio de trabajo y paneles por rol

**Parte VII · Calidad y operación**

29. Estrategia de pruebas e integración continua
30. Entornos, semillas y demostración del flujo completo
31. Copias, continuidad y recuperación
32. Rendimiento y prueba de carga

**Parte VIII · Negocio y hoja de ruta**

33. Etapas E0 a E8 y su estado
34. Decisiones pendientes, validación jurídica y documentos faltantes
35. Estrategia comercial
36. Riesgos y limitaciones conocidas

**Anexos**

A. Catálogo de endpoints · B. Tablas por esquema · C. Estados y valores permitidos · D. Funciones, vistas y disparadores · E. Perfiles · F. Permisos · G. Conflictos de roles · H. Tipos documentales · I. Migraciones · J. Eventos · K. Rutas de la interfaz · L. Contratos compartidos · M. Glosario

---

# Parte I · Visión

## 1. Qué es el Ecosistema AGD

### 1.1 Definición

Un **Almacén General de Depósito (AGD)** recibe mercancía de terceros, la custodia y la entrega. El Ecosistema AGD es la plataforma que lleva esa operación completa y la conecta con todos los actores que la rodean:

- contratar el servicio (marketplace),
- recibir la carga desde la terminal portuaria (TOS),
- contarla, ubicarla y moverla (WMS),
- responder jurídicamente por ella (custodia AGD y títulos),
- reunir sus documentos aduaneros y fiscales (expedientes internos),
- decidir si puede salir (motor de liberación de ocho condiciones),
- facturar, cobrar y contabilizar (ERP propio),
- y formar y habilitar al personal que la manipula (LMS).

Son **ocho motores sobre una sola base de datos**, usados por empresas distintas que comparten operaciones pero no deben ver los datos de las demás.

### 1.2 El problema que resuelve

Según las fuentes, hoy cada participante guarda su parte en papeles, hojas de cálculo y mensajes. De ahí salen cuatro riesgos que el diseño elimina de raíz:

| Riesgo                                                   | Consecuencia                        | Cómo lo evita el ecosistema                                            |
| -------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------- |
| Entregar mercancía retenida, prendada o ajena            | Responsabilidad legal del AGD       | Ocho condiciones revalidadas en la misma transacción de la entrega     |
| No saber cuánto hay ni de quién es                       | Diferencias sin explicación         | Existencias que solo cambian con un movimiento inalterable             |
| Aceptar un documento vencido, repetido o sin revisar     | Decisiones sobre datos falsos       | Original con hash, versión, vigencia y revisión de una segunda persona |
| Perder la relación entre pedido, carga, documento y pago | Nadie puede reconstruir lo ocurrido | Vínculos entre motores, eventos y bitácora sellada en cadena           |

### 1.3 Objetivos medibles

1. Ejecutar de principio a fin el caso **GOB-DEMO-001** con las cifras exactas de las fuentes (capítulo 3).
2. **Cero liberaciones críticas erróneas.**
3. Trazabilidad ≥ 95 % y cobertura documental ≥ 95 %, con 100 % en documentos críticos.
4. Cada empresa accede solo a lo suyo; lo compartido se limita a las partes de la operación; cualquier acceso adicional exige una concesión vigente acotada a recurso y acción.
5. Cada etapa termina con un resultado demostrable; el piloto con datos reales empieza en E8.

### 1.4 Fuera de alcance (por mandato de las fuentes)

- No se conecta con SIDUNEA, SENIAT, bancos, pasarelas de pago, Odoo ni dispositivos (básculas, grúas, lectores).
- No transmite declaraciones a la aduana ni emite levantes oficiales. El canal que asigna es control interno (D16).
- No emite facturas fiscales oficiales ni mueve dinero.
- No envía correos, SMS ni mensajes: los avisos viven dentro de la aplicación.
- No acredita legalmente a una persona por aprobar un curso.
- El MVP cubre **carga general paletizada**. Quedan fuera la mercancía peligrosa, refrigerada y sobredimensionada; los títulos con efecto legal; y plazos, tasas y sanciones reales hasta que jurídico los valide.

Los hechos externos (un levante, una liquidación oficial, un pago bancario) **se transcriben a mano**, con el documento adjunto y la revisión de otra persona.

> **Sobre el nombre del repositorio.** «SIDUNEA_CLON» sugiere lo contrario de lo que piden las fuentes. El producto es un expediente interno, separado del sistema oficial, con nombres internos y sin logotipos de organismos.

### 1.5 Los ocho motores y los tres dominios transversales

| Motor          | Pregunta que responde                                   | Módulo(s)                 | Esquema   | Etapa |
| -------------- | ------------------------------------------------------- | ------------------------- | --------- | ----- |
| Marketplace    | ¿Qué se contrató, con quién y a qué precio?             | `marketplace`             | `market`  | E2    |
| WMS            | ¿Qué hay, cuánto y dónde?                               | `wms`                     | `wms`     | E3    |
| AGD            | ¿A nombre de quién, bajo qué contrato y puede salir?    | `agd-core`, `agd-release` | `agd`     | E3–E5 |
| Aduana interna | ¿Qué documentos y estados aduaneros respaldan la carga? | `customs`                 | `customs` | E4    |
| Fiscal interno | ¿Qué obligaciones y evidencias fiscales existen?        | `tax-compliance`          | `fiscal`  | E4–E5 |
| ERP propio     | ¿Quién debe cuánto y cómo se contabiliza?               | `erp-core`, `payments`    | `erp`     | E5    |
| TOS            | ¿Dónde está cada buque y contenedor en la terminal?     | `tos`                     | `tos`     | E6    |
| LMS            | ¿Quién está capacitado para cada tarea?                 | `lms`                     | `lms`     | E7    |

Transversales: **identidad** (`identity`, esquema `core`), **documentos** (`documents`, esquema `docs`) y **auditoría, soporte y reportes** (`audit-support`, esquema `ops`).

Cada motor es la **única autoridad sobre sus datos**. El marketplace coordina, pero no ejecuta el trabajo de los demás: confirmar un pedido no crea custodia, no registra un pago y no autoriza una salida.

### 1.6 Las cuatro decisiones que sostienen todo

| Decisión                                                        | Razón                                                                    | Costo aceptado                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Un solo despliegue, con límites de módulo comprobados           | Entregar mercancía cambia orden, existencias, custodia y puerta a la vez | Los módulos no escalan por separado                                     |
| Aislamiento también en la base de datos (RLS)                   | Un filtro olvidado no debe filtrar datos de otra empresa                 | Cada tabla necesita una clase de acceso y cada petición una transacción |
| Movimientos inalterables en inventario, contabilidad y bitácora | Toda cifra debe poder explicarse                                         | Corregir exige un registro inverso                                      |
| Lo desconocido bloquea                                          | Un error de liberación no se puede deshacer                              | Habrá salidas detenidas por un documento que falta                      |

## 2. Actores del ecosistema

### 2.1 Tipos de organización

Cada empresa registrada tiene un tipo, que limita los roles que puede asignar. Los tipos reconocidos por el catálogo de roles son: `agd`, `terminal`, `cliente`, `proveedor`, `transportista`, `operador_logistico`, `agente_aduanal`, `naviera`, `academia`, `aseguradora`, `financiera` y `plataforma`.

| Actor organizacional                          | Papel en el ecosistema                                                        |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| AGD                                           | Custodia mercancía ajena, opera el recinto, decide y ejecuta salidas, factura |
| Terminal portuaria                            | Planifica buques, muelles, patio y puerta; transfiere contenedores al AGD     |
| Cliente (importador, exportador, depositante) | Contrata, deposita, otorga mandatos, solicita salidas, paga                   |
| Prestador / vendedor                          | Publica servicios, cotiza, ejecuta y factura lo suyo                          |
| Transportista                                 | Reserva citas, mueve contenedores y carga                                     |
| Operador logístico                            | Coordina pedidos con varios prestadores en nombre de su organización          |
| Agencia aduanal                               | Prepara expedientes por mandato del importador                                |
| Acreedor prendario (financiera, aseguradora)  | Consulta solo los certificados sobre los que tiene prenda                     |
| Academia                                      | Publica cursos, matricula, evalúa y emite constancias                         |
| Plataforma                                    | Verifica empresas, modera, da soporte, administra la técnica                  |

### 2.2 Los 35 perfiles

Los perfiles vienen de RE-001 pp. 32–33. Cada uno tiene una ruta de trabajo propia. El detalle completo (tipos de organización, alcance, MFA) está en el Anexo E.

| Grupo                    | Perfiles                                                                                                                                                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clientes y prestadores   | PR-001 Comprador · PR-002 Depositante · PR-003 Vendedor · PR-004 Transportista · PR-005 Agente aduanal · PR-006 Operador logístico · PR-007 Acreedor prendario                                                                |
| Formación                | PR-008 Alumno · PR-009 Instructor · PR-010 Academia                                                                                                                                                                           |
| AGD                      | PR-011 Gerente · PR-012 Jefe de operaciones · PR-013 Recepción · PR-014 Custodio · PR-015 Certificados · PR-016 Jurídico · PR-017 Comercial · PR-018 Finanzas · PR-019 Despacho · PR-020 Puerta · PR-021 Auditor · PR-022 HSE |
| Terminal                 | PR-023 Planificador · PR-024 Patio · PR-025 Puerta TOS                                                                                                                                                                        |
| Almacén                  | PR-026 Supervisor WMS · PR-027 Operario WMS                                                                                                                                                                                   |
| Aduana y finanzas        | PR-028 Coordinador aduanero · PR-029 Contador ERP · PR-037 Riesgo aduanero · PR-038 Reconocedor · PR-039 Resguardo                                                                                                            |
| Gobierno de organización | PR-030 Administrador de organización · PR-035 Revisor documental                                                                                                                                                              |
| Plataforma               | PR-031 Moderador · PR-032 Soporte · PR-033 Administrador técnico · PR-034 Superadministrador                                                                                                                                  |

Alcances: **organización** (vale para toda la empresa), **recinto** (la membresía debe indicar un recinto: operaciones, recepción, custodia, despacho, puerta, HSE, TOS y WMS) y **plataforma** (solo en la organización que administra el sistema).

### 2.3 Actores automáticos

| Actor                     | Qué hace                                                                                                                          |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Usuario `sistema`         | Firma las acciones automáticas. Id fijo `00000000-0000-7000-8000-000000000001`. Bloqueado: nunca inicia sesión, revisa ni aprueba |
| Worker                    | Entrega eventos, vence evidencias, genera PDF y reportes, concilia, sella la bitácora, libera reservas vencidas                   |
| Organización `plataforma` | Recibe concesiones de revisión (RIF, disputas) y abre incidentes por acceso cruzado                                               |
| Motor de liberación       | Evalúa las ocho condiciones en cada ronda y reevalúa órdenes abiertas ante eventos                                                |

## 3. El recorrido integrado de una operación

### 3.1 Flujo de punta a punta

```mermaid
flowchart LR
  A[Pedido<br/>Marketplace] --> B[Contrato<br/>AGD]
  B --> C[Escala, patio y gate-out<br/>TOS]
  C --> D[Recepción y conteo ciego<br/>AGD + WMS]
  D --> E[Custodia<br/>AGD]
  E --> F{Ocho condiciones<br/>Liberación}
  G[Expediente<br/>Aduana] --> F
  H[Evidencias<br/>Fiscal] --> F
  F -->|todas cumplen| I[Entrega y puerta]
  F -->|alguna falla o falta| J[Bloqueada o pendiente]
  E --> K[Cargos → factura → cobro<br/>ERP]
  L[Competencias<br/>LMS] -.habilita.-> C
  L -.habilita.-> D
```

**El pedido, el pago, la custodia y la aduana avanzan por separado.** Un pago aprobado no cambia el estado aduanero, y una aprobación documental no autoriza una entrega.

### 3.2 Las diez estaciones, contadas por quien las ejecuta

| #   | Estación                      | Quién actúa                                                             | Qué queda registrado                                                    |
| --- | ----------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 1   | Plataforma                    | Superadministrador, administrador de organización                       | Empresas verificadas, miembros, recintos y habilitaciones               |
| 2   | Contratación                  | Comprador, vendedor, moderador, operador logístico                      | Publicación, RFQ, cotización, pedido y subpedidos                       |
| 3   | Contrato de depósito          | Comercial, jurídico/gerencia, depositante                               | Contrato vigente con tarifas congeladas y orden de ingreso autorizada   |
| 4   | Llegada desde la terminal     | Planificador, patio, puerta TOS, transportista                          | Escala, descarga, posición, cita, gate-out y transferencia              |
| 5   | Recepción y almacén           | Recepción, operario y supervisor WMS, custodio, HSE                     | Conteo ciego, reconteo, acta, HU con LPN, custodia, discrepancias       |
| 6   | Aduana, documentos, garantías | Agente aduanal, coordinador, revisor documental, certificados, acreedor | Mandato, expediente, BL, levante, retenciones, títulos y prendas        |
| 7   | Salida                        | Operaciones, despacho, puerta AGD                                       | Rondas de ocho condiciones, autorización, acta de entrega y pase        |
| 8   | Cobro                         | Finanzas, contador                                                      | Cargos, factura administrativa, comprobante, asiento, conciliación      |
| 9   | Control                       | Gerente, auditor                                                        | Paneles, bitácora sellada, conciliaciones nocturnas, informe del piloto |
| 10  | Formación y soporte           | Academia, instructor, alumno, soporte, TI                               | Cursos, constancias, competencias, tickets, eventos y trabajos          |

### 3.3 El caso de aceptación GOB-DEMO-001

Es la prueba que demuestra que los motores funcionan juntos. Las cifras vienen de GOB p. 13 y son sintéticas (moneda `UM`).

| Dato      | Valor                                                                        |
| --------- | ---------------------------------------------------------------------------- |
| Empresas  | AGD, terminal, transportista, importador, agente aduanal y una empresa ajena |
| Mercancía | 100 pallets de carga general                                                 |
| BL máster | 100 pallets; BL hijos A = 60 y B = 40                                        |
| Contrato  | Almacenaje 0,80 por unidad y día; maniobra 1,50 por unidad; días calendario  |

| Paso | Etapa | Acción                                                          | Resultado exigido                                          |
| ---: | ----- | --------------------------------------------------------------- | ---------------------------------------------------------- |
|    1 | E1    | Registrar y verificar las seis empresas                         | Quien creó una empresa no puede verificarla                |
|    2 | E2    | Confirmar un pedido a tres prestadores, dos veces a la vez      | Un pedido de 1.215,00 con tres subpedidos                  |
|    3 | E2    | Consultar como transportista                                    | Solo ve su subpedido de 220,00                             |
|    4 | E3    | Activar el contrato y autorizar el ingreso de 100               | Contrato aprobado por otra persona                         |
|  5–6 | E3    | Contar 98 con 2 dañados, recontar y confirmar                   | 96 disponibles, 2 en cuarentena, faltante de 2 y daño de 2 |
|    7 | E3    | Calcular tres días de almacenaje                                | 235,20 + 147,00 = **382,20**                               |
|    8 | E4    | Abrir expediente, conciliar y vincular custodias                | MBL 100 = 60 + 40; recepción observada por 2 faltantes     |
|    9 | E4    | Solicitar salida de 60 sin evidencia fiscal                     | `pendiente`; indica que falta F y quién responde           |
|   10 | E4    | Completar evidencias, autorizar y preparar                      | Autoriza otra persona; 60 reservados                       |
|   11 | E4    | Registrar una retención e intentar entregar                     | Nada sale; `bloqueada` por J                               |
|   12 | E4    | Levantar, reautorizar, emitir acta y confirmar cruce            | Salen 60                                                   |
|   13 | E4    | Repetir la entrega                                              | Devuelve la misma acta                                     |
|   14 | E4    | Consultar el saldo                                              | 38 en custodia: 36 disponibles y 2 en cuarentena           |
|   15 | E5    | Facturar y registrar un pago de 300,00 al AGD                   | Facturado 1.207,20; saldo AGD 82,20                        |
|   16 | E5    | Repetir el comprobante                                          | `DUPLICATE_REFERENCE`                                      |
|   17 | E5    | Comisión y neto                                                 | Comisión 60,36 y neto 1.146,84                             |
|   18 | E6    | Llegada por transferencia de la terminal                        | 100 enviados, 98 recibidos, discrepancia de 2              |
|   19 | E7    | Preparar con persona sin competencia y luego con una habilitada | `COMPETENCY_REQUIRED`, luego continúa                      |
|   20 | E8    | Informe con fecha de corte dos veces                            | Mismo contenido y mismo hash                               |

**Control final:** 60 entregados + 38 en custodia + 2 faltantes = 100.

Reparto económico:

| Prestador  |      Factura | Comisión 5 % |         Neto |
| ---------- | -----------: | -----------: | -----------: |
| AGD        |       382,20 |        19,11 |       363,09 |
| Terminal   |       605,00 |        30,25 |       574,75 |
| Transporte |       220,00 |        11,00 |       209,00 |
| **Total**  | **1.207,20** |    **60,36** | **1.146,84** |

### 3.4 Recorridos críticos

| Código | Escenario                    | Comportamiento exigido                                                                                                                                |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1     | Aislamiento entre empresas   | La empresa B pide un expediente de A por id: recibe 404 sin saber si existe, y el intento queda en la bitácora de A                                   |
| R2     | Recepción con diferencias    | 100 esperados, 98 contados con 2 dañados: 96 disponibles, 2 en cuarentena; los faltantes quedan en acta y nunca como existencias                      |
| R3     | Retención durante la entrega | Si jurídico retiene antes del acta, no sale nada y la orden queda `bloqueada`; si es después del acta pero antes del cruce, la puerta retiene el pase |
| R4     | Información incompleta       | Sin evidencia fiscal la condición es `desconocido`, la orden queda `pendiente` y el cliente ve qué falta y quién lo resuelve                          |
| R5     | Pago parcial                 | 300,00 sobre 382,20 deja 82,20; custodia y aduana no cambian; la referencia repetida se rechaza                                                       |
| R6     | Cambio de precio             | Si el prestador cambió el precio entre carrito y confirmación, no se crea el pedido y se muestran ambos precios                                       |

---

# Parte II · Arquitectura

## 4. Arquitectura general

### 4.1 Componentes

```mermaid
flowchart LR
  N[Navegador] -->|HTTPS| P[Proxy inverso]
  P -->|/| W[apps/web<br/>Next.js 16: interfaz]
  P -->|/v1| A[apps/api<br/>NestJS + Fastify]
  W -->|/v1 reescrito en desarrollo| A
  A --> D[(PostgreSQL 18<br/>11 esquemas · 204 tablas)]
  A --> F[/Archivos: originales y cuarentena/]
  A -->|escaneo| C[ClamAV local]
  J[worker<br/>mismo código que la API] --> D
  J --> F
  J -.una sola dirección.-> L[/Lago de datos · propuesto/]
  F -->|copia cada publicación| B[/Segunda copia FILES_BACKUP_DIR/]
```

| Proceso  | Responsabilidad                                                                | No puede                                      |
| -------- | ------------------------------------------------------------------------------ | --------------------------------------------- |
| `web`    | Renderizar páginas y formularios; validar con los mismos contratos Zod         | Acceder a la base de datos o decidir permisos |
| `api`    | Validar, autorizar y ejecutar comandos dentro de una transacción               | Ejecutar tareas de más de 10 s                |
| `worker` | Entregar eventos, generar PDF y reportes, vencer evidencias, conciliar, sellar | Recibir peticiones de usuarios                |

`api` y `worker` son **el mismo paquete con dos puntos de entrada** (`src/main.ts` y `src/worker.ts`). Comparten reglas de negocio y se despliegan con la misma versión. Existe además una CLI (`src/cli.ts`) para tareas administrativas: crear el administrador de plataforma, el moderador y el agente de soporte iniciales.

### 4.2 Por qué así: alternativas descartadas

| Alternativa                     | Ventaja                            | Por qué se descartó                                                                    |
| ------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| Un microservicio por motor      | Despliegue y escala independientes | Entregar mercancía toca cuatro dominios a la vez; exigiría compensaciones distribuidas |
| Una base de datos por motor     | Aislamiento fuerte                 | R01 exige una sola base; impediría claves foráneas y conciliación directa              |
| Una base por empresa cliente    | Aislamiento máximo                 | Pedidos, contratos y expedientes son compartidos entre empresas                        |
| Reglas en rutas de Next.js      | Un proceso menos                   | Las fuentes exigen NestJS; el worker no podría reutilizarlas                           |
| Instalar Odoo para el ERP       | Contabilidad hecha                 | Las fuentes lo prohíben: Odoo es solo referencia funcional                             |
| Sesiones con JWT                | Sin consulta a la base             | Revocar de inmediato (Q03) obligaría a consultar una lista igualmente                  |
| Saldo de inventario editable    | Consultas simples                  | Sin movimientos no hay kardex ni explicación de diferencias                            |
| Redis, colas externas, buscador | Escala                             | PostgreSQL cubre esas funciones para la carga prevista; se reconsidera con mediciones  |

## 5. Monorepo, tecnología y entornos

### 5.1 Estructura

```text
SIDUNEA_CLON/
├─ apps/
│  ├─ web/            Next.js 16.5 · React 19.3 · TanStack Query 5 · Zod 4 · Leaflet
│  │  ├─ app/(publico)/   portal: inicio, buscar, servicios, carrito, ayuda, cursos, constancias, registro, conectarse
│  │  ├─ app/app/         espacio privado: 57 páginas de trabajo
│  │  ├─ components/      brand · shell · portal · market · deposit · customs · fiscal · release · erp · tos · lms · support · forms
│  │  ├─ lib/             cliente de API y esquemas
│  │  ├─ e2e/             14 pruebas Playwright
│  │  └─ proxy.ts         exige la cookie agd_session en /app/*
│  ├─ api/            NestJS 12.7 · Fastify 5.12 · pg · Drizzle 0.45 · Argon2 · otpauth · pdfkit · exceljs · qrcode
│  │  ├─ src/main.ts · worker.ts · cli.ts
│  │  ├─ src/platform/    db · http · events · jobs · files · audit · crypto · config
│  │  ├─ src/modules/     13 módulos
│  │  ├─ migrations/      34 archivos NNNN_descripcion.sql
│  │  ├─ seeds/           roles, permisos, conflictos y tipos documentales (CSV)
│  │  ├─ dev/             semillas de demostración y lanzador del flujo
│  │  └─ test/            integración (Testcontainers), carga y fixtures
│  └─ docs/           sitio de documentación Next.js (puerto 3001)
├─ packages/
│  ├─ contracts/      esquemas Zod compartidos, rutas, permisos y errores (12 áreas)
│  ├─ ui/             shadcn/ui + Magic UI + Aceternity UI, estilos y tema
│  ├─ tailwind-config/ · eslint-config/ · typescript-config/
├─ infra/             compose de PostgreSQL 18 y ClamAV, roles SQL, recuperación
├─ docs/              diseño maestro, dominios, roles, etapas, anexos CSV, comercial
├─ .github/workflows/ci.yml
└─ var/               (ignorado) demos, videos y artefactos locales
```

### 5.2 Pila tecnológica

| Necesidad            | Elección                                                   | Motivo                                                  |
| -------------------- | ---------------------------------------------------------- | ------------------------------------------------------- |
| Ejecución            | Node.js 24 LTS (`engines: >=24 <25`), pnpm 10.33.4         | Node 20 dejó de tener soporte en abril de 2026          |
| Orquestación         | Turborepo 2.11                                             | Tareas en caché por paquete                             |
| Interfaz             | Next.js 16.5.1, React 19.3.1, Tailwind CSS 4.3.5           | Exigido React; Next.js ya instalado (D2 cerrada)        |
| Estado de servidor   | TanStack Query 5                                           | Caché por organización, se vacía al cambiar de contexto |
| Componentes          | shadcn/ui, Magic UI, Aceternity UI, Geist                  | Biblioteca común en `@repo/ui`                          |
| Mapas                | Leaflet 1.9.4 con teselas OpenStreetMap                    | Directorio de Puerto Cabello sin proveedor de pago      |
| Códigos              | JsBarcode (Code 128), qrcode.react, qrcode                 | Etiquetas LPN y QR de constancias                       |
| API                  | NestJS 12.7 con adaptador Fastify 5.12                     | Requisito de las fuentes                                |
| Base de datos        | PostgreSQL 18 (`uuidv7()`, `btree_gist`)                   | Requisito R01                                           |
| Acceso a datos       | Drizzle para consultas, SQL plano para migrar              | RLS, exclusiones y funciones se escriben en SQL (D3)    |
| Contratos            | Zod 4.6, compartido en `@repo/contracts`                   | Validación en ambos extremos y OpenAPI                  |
| Antivirus            | ClamAV local (`clamav/clamav:stable`)                      | Funciona sin internet                                   |
| Contraseñas          | Argon2id (`@node-rs/argon2`)                               | 19 MiB, 2 iteraciones, 1 hilo                           |
| Segundo factor       | TOTP (`otpauth`), secreto cifrado con `MFA_ENCRYPTION_KEY` | Sin SMS ni correo                                       |
| Documentos generados | pdfkit (PDF), exceljs (XLSX), CSV propio                   | Autonomía: sin servicios externos                       |
| Pruebas              | Vitest, Testcontainers, Playwright                         | Reglas, PostgreSQL real y navegador                     |
| Límites de módulo    | dependency-cruiser (`check-deps`)                          | La CI falla si un módulo importa el interior de otro    |

### 5.3 Puertos y entornos

| Entorno                | Web                   | API                   | Base                                   |
| ---------------------- | --------------------- | --------------------- | -------------------------------------- |
| Desarrollo normal      | http://localhost:3000 | http://127.0.0.1:4000 | `agd` en PostgreSQL del compose (5432) |
| Documentación          | http://localhost:3001 | —                     | —                                      |
| Demostración del flujo | http://127.0.0.1:3100 | http://127.0.0.1:4100 | `agd_demo_<hex>` aislada               |
| Pruebas Playwright     | puerto 3300           | puerto 4400           | PostgreSQL desechable                  |
| ClamAV                 | —                     | —                     | 127.0.0.1:3310                         |

Puntos útiles: `GET /v1/health` (distingue base caída de antivirus degradado) y `GET /v1/openapi.json` (contrato HTTP generado).

### 5.4 Scripts del monorepo

| Comando                                       | Qué hace                                                             |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm db:up` / `db:down`                      | Levanta o detiene PostgreSQL 18 y ClamAV (conserva datos)            |
| `pnpm db:migrate`                             | Compila la API y aplica las migraciones como `agd_owner`             |
| `pnpm db:seed`                                | Carga roles, permisos, conflictos y tipos documentales desde CSV     |
| `pnpm dev`                                    | Web, docs, API y worker en modo observación                          |
| `pnpm verify`                                 | Lint, límites de módulos, pruebas, compilación, tipos y formato      |
| `pnpm test:load`                              | Prueba de carga de consultas, movimientos y cargas de archivos       |
| `pnpm test:load:delivery`                     | Prueba de carga de la entrega de mercancía                           |
| `pnpm recovery <base                          | point                                                                | status | drill | restore | up>` | Copias físicas, puntos WAL, simulacro y restauración |
| `pnpm --filter api db:demo`                   | Diez cuentas `demo.*` con datos sintéticos para los paneles          |
| `pnpm --filter api db:demo:workflow`          | Genera una base aislada con el flujo completo y 35 cuentas `flujo.*` |
| `pnpm --filter api dev:demo:workflow`         | Sirve la última demostración en 3100/4100                            |
| `pnpm --filter api cli create-platform-admin` | Crea la cuenta inicial de plataforma con contraseña temporal         |

### 5.5 Variables de entorno

| Archivo                | Variables                                                                                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env` (raíz)          | `POSTGRES_PASSWORD`, `AGD_POSTGRES_PORT`, `AGD_CLAMAV_PORT`, contraseñas de `agd_owner`, `agd_api`, `agd_worker`, `DATABASE_OWNER_URL`; opcionalmente `AGD_ARCHIVE_VOLUME` |
| `apps/api/.env.api`    | URL de la base como `agd_api`, `MFA_ENCRYPTION_KEY` (32 bytes en base64), `FILES_DIR`, `FILES_BACKUP_DIR`, ClamAV                                                          |
| `apps/api/.env.worker` | URL como `agd_worker`, `FILES_DIR`, `FILES_BACKUP_DIR`, `WEB_ORIGIN` (para el QR de constancias)                                                                           |

## 6. Módulos y límites de dependencia

### 6.1 Niveles

Cada módulo es dueño exclusivo de la escritura en sus tablas. Otro módulo solo puede llamar a lo que exporta su `index.ts`. Un nivel inferior nunca llama a uno superior: si necesita avisarle, publica un evento.

| Nivel | Módulo diseñado      | Módulo en código                         | Esquema   | Puede llamar a                                           |
| ----: | -------------------- | ---------------------------------------- | --------- | -------------------------------------------------------- |
|     0 | `identity`           | `identity`                               | `core`    | Ninguno                                                  |
|     0 | `audit-support`      | `audit-support`                          | `ops`     | `identity`                                               |
|     1 | `documents`          | `documents`                              | `docs`    | Nivel 0                                                  |
|     1 | `local-observations` | (dentro de `audit-support` y `agd-core`) | `ops`     | Niveles 0 y 1                                            |
|     2 | `marketplace`        | `marketplace`                            | `market`  | Niveles 0 y 1                                            |
|     2 | `lms`                | `lms`                                    | `lms`     | Niveles 0 y 1                                            |
|     3 | `wms`                | `wms`                                    | `wms`     | Niveles 0 a 2                                            |
|     4 | `agd-core`           | `agd-core`                               | `agd`     | Niveles 0 a 3                                            |
|     5 | `agd-titles`         | (dentro de `agd-core`)                   | `agd`     | Niveles 0 a 4                                            |
|     5 | `customs`            | `customs`                                | `customs` | Niveles 0 a 4                                            |
|     5 | `tax-compliance`     | `tax-compliance`                         | `fiscal`  | Niveles 0 a 4 y `customs`                                |
|     5 | `tos`                | `tos`                                    | `tos`     | Niveles 0 a 4                                            |
|     6 | `erp-core`           | `erp-core`                               | `erp`     | Niveles 0 a 5                                            |
|     6 | `payments`           | `payments`                               | `erp`     | Niveles 0 a 5 y `erp-core`                               |
|     7 | `agd-release`        | `agd-release`                            | `agd`     | Todos, mediante `EligibilityCheck` y comandos exportados |

El diseño habla de 15 módulos; el código los implementa en **13 carpetas**: observaciones locales y títulos se alojaron dentro de módulos existentes sin romper los niveles.

### 6.2 Anatomía de un módulo

```text
api/src/modules/<modulo>/
  index.ts           única superficie pública
  http/              controladores (rutas /v1)
  application/       comandos, consultas, consumidores de eventos
  domain/            estados, reglas y cálculos puros (sin NestJS ni base)
  dashboard.ts       indicadores que aporta a los paneles
  comparisons.ts     comparaciones para la conciliación nocturna
  pilot.ts           métricas para el informe del piloto
```

`domain/` no importa NestJS ni la base de datos. Ahí viven los cálculos de tarifa, liberación, ISO 6346 y contabilidad, y por eso se prueban sin infraestructura.

### 6.3 La carpeta `platform/`

No es un módulo: es la infraestructura común y la **única** que inserta en la bitácora, la bandeja de salida (outbox) y las claves de idempotencia.

| Carpeta              | Contenido                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `db/`                | Conexión, migrador, semilla, `context-switches` (lista blanca de `withOrganization`), consultas de paneles, piloto y comparaciones          |
| `http/`              | Guardias, contexto de petición, lector de sesión, `If-Match`, filtro `problem+json`, 404 uniforme, auditoría de rutas, OpenAPI, tubería Zod |
| `events/`            | Outbox, registro de consumidores y despachador                                                                                              |
| `jobs/`              | Programador (hora de Caracas) y ejecutor de trabajos internos                                                                               |
| `files/`             | Almacén de archivos por hash, firma binaria, cliente ClamAV                                                                                 |
| `audit/`             | Escritor de bitácora y redacción de datos sensibles                                                                                         |
| `crypto.ts`          | Cifrado de secretos TOTP y hashes de tokens                                                                                                 |
| `command-runner.ts`  | Ejecuta cada comando en una transacción con contexto, idempotencia y auditoría                                                              |
| `bootstrap-admin.ts` | Alta de las cuentas iniciales de plataforma                                                                                                 |

### 6.4 Transacción o evento

| Situación                                                               | Mecanismo                               | Ejemplo                                                |
| ----------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------ |
| Si una parte falla, la otra no debe existir                             | Llamada directa en la misma transacción | Entregar: orden, existencias, custodia, levante y pase |
| El efecto puede llegar segundos después sin que los datos queden falsos | Evento por outbox                       | Crear el borrador de contrato, facturar, notificar     |

Las claves foráneas entre esquemas están permitidas: protegen la integridad pero no dan derecho a escribir en la tabla ajena.

## 7. Datos: PostgreSQL, esquemas y convenciones

### 7.1 Los once esquemas

| Esquema   | Dominio                                  |  Tablas |
| --------- | ---------------------------------------- | ------: |
| `core`    | Identidad, organización, catálogos       |      24 |
| `docs`    | Documentos y evidencias                  |       6 |
| `ops`     | Bitácora, soporte, trabajos, reportes    |      19 |
| `market`  | Marketplace                              |      25 |
| `wms`     | Almacén                                  |      12 |
| `agd`     | Depósito, custodia, títulos y liberación |      24 |
| `customs` | Aduana documental                        |      18 |
| `fiscal`  | Fiscal documental                        |      12 |
| `erp`     | ERP, pagos, compras y presupuesto        |      22 |
| `tos`     | Terminal portuaria                       |      25 |
| `lms`     | Formación y competencias                 |      17 |
| **Total** |                                          | **204** |

Además: 35 funciones SQL, 11 vistas y 45 disparadores (Anexo D). El detalle de cada tabla está en el Anexo B y los valores de cada estado en el Anexo C.

### 7.2 Roles de base de datos

| Rol            | Tipo                           | Para qué                                                                 |
| -------------- | ------------------------------ | ------------------------------------------------------------------------ |
| `agd_owner`    | login, no superusuario         | Dueño de las tablas; ejecuta las migraciones                             |
| `agd_app`      | nologin                        | Privilegios de la aplicación; sujeto a RLS                               |
| `agd_security` | nologin, `bypassrls`           | Dueño de las pocas funciones `security definer` que miran entre empresas |
| `agd_api`      | login                          | Conexión de la API; hereda `agd_app`; `transaction_timeout = 30s`        |
| `agd_worker`   | login                          | Conexión del worker; hereda `agd_app`; `transaction_timeout = 240s`      |
| `agd_lake`     | (solo si se construye el lago) | Lectura de vistas aprobadas                                              |

### 7.3 Convenciones de datos

| Tema                 | Regla                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Identificador        | `uuid` versión 7; el usuario ve un código legible por organización y año, p. ej. `EXP-2026-001245`                |
| Columnas automáticas | `core.register_table` agrega `created_at`, `created_by`, `updated_at`, `row_version` y las de su clase            |
| Fechas               | `timestamptz` en UTC; la interfaz muestra `America/Caracas`; los días sin hora usan `date`                        |
| Cantidades           | `numeric(18,4)` siempre con su unidad                                                                             |
| Dinero               | Precio unitario `numeric(20,6)`, total `numeric(18,2)`, siempre con moneda; redondeo mitad hacia arriba por línea |
| Estados              | `text` con `check`; las transiciones se validan en el servicio                                                    |
| Concurrencia         | `If-Match` con `row_version`; si cambió, 409                                                                      |
| Borrado              | No se borran hechos de negocio: se anulan con motivo o se compensan con un registro inverso                       |
| Nombres              | Tablas y columnas en inglés; interfaz y mensajes en español                                                       |

### 7.4 Garantías que viven en la base, no en el código

| Garantía                                                               | Mecanismo                                                      |
| ---------------------------------------------------------------------- | -------------------------------------------------------------- |
| Cantidad de cada HU = suma de su kardex                                | `wms.check_hu_balance` (comprobación diferida al confirmar)    |
| Reservas no superan lo disponible                                      | `wms.check_reservation_balance`                                |
| Segundo conteo por otra persona                                        | `wms.require_distinct_recount`                                 |
| Asiento contabilizado cuadra                                           | `erp.check_entry_balance`                                      |
| Período cerrado no admite cambios                                      | `erp.guard_period`, `erp.keep_closed_period`, `erp.guard_line` |
| Libro fiscal cerrado no cambia                                         | `fiscal.guard_book`                                            |
| Certificado emitido solo con dictamen                                  | `agd.require_opinion`                                          |
| Estiba aprobada no se modifica                                         | `tos.lock_stowage`                                             |
| Dos buques no comparten muelle, dos contenedores no comparten posición | Restricciones `exclude` con `btree_gist`                       |
| Bitácora y movimientos inalterables                                    | `core.make_append_only` + `core.reject_change`                 |
| Mandato vigente                                                        | `core.mandate_active()`                                        |
| Un cargo, una vez por hecho, concepto y período                        | Índice único sobre `source_id`                                 |

## 8. Aislamiento entre organizaciones

### 8.1 Por qué no basta un filtro

Un contrato de depósito pertenece a la vez al depositante y al AGD, y un expediente aduanero lo usan tres o más empresas. Por eso cada tabla se registra con una **clase de acceso**, y `core.register_table` crea sus cuatro políticas RLS (`leer`, `crear`, `cambiar`, `borrar`) y fuerza RLS incluso para el dueño.

| Clase        | Quién lee                                          | Quién escribe                                      | Ejemplo                          |
| ------------ | -------------------------------------------------- | -------------------------------------------------- | -------------------------------- |
| `catalogo`   | Todos                                              | Personal de plataforma                             | Monedas, tipos de documento      |
| `propia`     | La organización dueña                              | La organización dueña                              | Asientos contables               |
| `bilateral`  | La dueña y su contraparte                          | Solo la dueña                                      | Subpedido, existencias, facturas |
| `compartida` | La dueña y su contraparte                          | Ambas                                              | Tickets de soporte               |
| `delegada`   | Las anteriores y quien tenga una concesión vigente | La dueña y quien tenga concesión de escritura      | Expediente aduanero              |
| `publicable` | Todos si está publicada; si no, la dueña           | La dueña y moderación                              | Publicación del marketplace      |
| `usuario`    | El usuario dueño                                   | El usuario, el inicio de sesión y el worker        | Sesiones, avisos                 |
| `interna`    | Worker y plataforma                                | Cualquier transacción inserta; el worker actualiza | Outbox                           |
| `auditoria`  | La organización afectada y plataforma              | Solo inserción                                     | Bitácora                         |

`organization_id` identifica a quien **presta u opera**; `counterparty_org_id`, al **cliente**.

### 8.2 Contexto por petición

Cada petición abre una transacción y fija con `SET LOCAL` tres valores: `app.org_id`, `app.user_id` y `app.mode` (`public`, `auth`, `tenant`, `platform` o `worker`). Las políticas los leen con `core.current_org()`, `core.current_user_id()` y `core.access_mode()`. El rol de la aplicación no es dueño de las tablas y no puede saltarse las políticas.

### 8.3 Concesiones

Las concesiones viven en `core.access_grants`, siempre con alcance (`read` o `write`), recurso y vencimiento, y **solo valen si las otorgó la dueña del registro** (`core.has_grant`). Solo abren recursos de clase `delegada`: documentos, expedientes, mandatos, títulos y disputas. No abren pedidos, inventario, salidas ni contabilidad. Así entran el agente aduanal, el acreedor prendario y el revisor documental.

### 8.4 Escribir en nombre de otra organización: `withOrganization`

Algunos comandos deben escribir en datos de la contraparte (al confirmar un pedido, el cliente reserva capacidad del prestador). Para eso existe `withOrganization(orgId, motivo, función)`: cambia el contexto dentro de la misma transacción, lo restaura y lo anota en la bitácora. Solo lo usan los comandos de una **lista blanca** que la CI comprueba (`platform/db/context-switches.ts`):

| Comando                                                      | Contexto que toma                       |
| ------------------------------------------------------------ | --------------------------------------- |
| Confirmar o cancelar pedido                                  | Cada prestador del pedido               |
| Invitar a cotizar; aceptar cotización                        | Cada invitado; el que cotizó            |
| Responder una solicitud                                      | El cliente, solo para marcarla          |
| Aceptar u observar ejecución; abrir disputa                  | El prestador del subpedido              |
| Crear o cancelar ingreso, salida o servicio como depositante | El AGD del contrato                     |
| Otorgar un mandato                                           | El AGD elegido                          |
| Abrir o completar expediente como importador o agente        | El AGD dueño del expediente             |
| Cargar documento en un registro compartido                   | La dueña de ese registro                |
| Avisar o registrar un pago                                   | El emisor de la factura                 |
| Matricular personal                                          | La academia                             |
| Reservar cita de camión                                      | La terminal dueña de la franja          |
| Consumidores de eventos y trabajos programados               | La organización del evento, una por una |
| Abrir incidente por acceso ajeno                             | La organización `plataforma`            |

Dentro del contexto ajeno, el comando solo escribe lo que su fila nombra y **siempre en el estado inicial**: un depositante crea una salida `solicitada`, nunca `autorizada`.

### 8.5 El 404 uniforme y la detección de acceso cruzado

Si un registro no existe o pertenece a otra empresa, la respuesta es la misma: **404**. La API usa `core.owner_of` (función `security definer`) solo para anotar el intento en la bitácora de la dueña. Pedir 3 registros ajenos en 10 minutos abre un incidente (`identity.cross_access.detected`).

**Lo que protege y lo que no.** RLS evita que un filtro olvidado filtre datos; no protege si alguien controla el servidor de la API, porque el contexto lo fija la propia API. Por eso la autorización del servidor sigue siendo obligatoria.

## 9. Seguridad

### 9.1 Autenticación y sesión

| Control                 | Implementación                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| Contraseña              | Mínimo 12 caracteres, fuera de una lista local de contraseñas comunes; Argon2id 19 MiB, 2 iteraciones |
| Sesión                  | Token opaco guardado como hash; cookie `agd_session` `HttpOnly`, `Secure`, `SameSite=Lax`             |
| Vencimiento             | 30 minutos sin uso; 12 horas en total                                                                 |
| Revocación inmediata    | Al revocar una membresía, la siguiente petición responde 401 (Q03)                                    |
| CSRF                    | Token ligado a la sesión y comprobación de `Origin`; se rota al cambiar de contexto                   |
| Segundo factor          | TOTP; un código no se acepta dos veces; códigos de respaldo; obligatorio para roles críticos          |
| MFA reciente            | Autorizar una salida y autorizar un pago a terceros exigen MFA verificado en los últimos 15 minutos   |
| Fuerza bruta            | 5 fallos en 15 min bloquean la cuenta desde esa IP; 20 bloquean la cuenta; 50 bloquean la IP          |
| Recuperación sin correo | Código de respaldo, o aprobación interna de plataforma con código de un solo uso válido 30 minutos    |
| Proxy de la web         | `proxy.ts` redirige a `/conectarse?volver=...` cualquier `/app/*` sin cookie de sesión                |

### 9.2 Modelo de amenazas

| Amenaza                                | Control                                                                  | Prueba automática                            |
| -------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------- |
| Ver datos de otra empresa              | Permiso en servidor, RLS y 404                                           | Cada recurso se pide desde una empresa ajena |
| Aprobar lo propio siendo la otra parte | La contraparte solo lee; el permiso exige ser dueña (`NOT_RECORD_OWNER`) | Cada comando crítico desde la contraparte    |
| Robo de sesión                         | Cookie segura y token opaco con hash                                     | Revocar y repetir                            |
| Petición falsificada                   | CSRF + `Origin`                                                          | Envío sin token                              |
| Fuerza bruta                           | Límites por cuenta e IP                                                  | Sexto intento correcto rechazado             |
| Archivo malicioso                      | Lista de tipos, firma binaria, 25 MB, ClamAV, descarga como adjunto      | Ejecutable renombrado como PDF               |
| Autoaprobación                         | Quien registra no revisa; servicio + `check` en base                     | Misma persona intenta aprobar                |
| Manipular la bitácora                  | Solo inserción y sellos encadenados                                      | Intento de `UPDATE` y borrado como dueño     |
| Salida indebida de mercancía           | Ocho condiciones con bloqueos dentro de la transacción                   | Retención creada durante la entrega          |
| Abuso de soporte                       | Concesión temporal con motivo, visible para el cliente                   | Acceso tras el vencimiento                   |

### 9.3 Archivos

1. La API comprueba permiso y límite de **25 MB** antes de leer el cuerpo.
2. Escribe en `cuarentena/` calculando SHA-256 durante la escritura.
3. Compara la **firma binaria** con PDF, JPG, PNG, XML o XLSX; la extensión no cuenta.
4. ClamAV examina el archivo; si no responde, el documento queda en cuarentena y la API devuelve 503 (`ANTIVIRUS_UNAVAILABLE`).
5. Se mueve a `originales/{aaaa}/{mm}/{sha256}` y se copia a la segunda ubicación antes de confirmar.
6. Si el hash ya existe en la organización, se ofrece vincular el existente.

La descarga pasa siempre por la API, comprueba el permiso, **recalcula el hash** y queda en la bitácora. Un hash distinto bloquea la descarga y abre un incidente. El hash demuestra que el archivo no cambió; no demuestra autenticidad ni equivale a una firma legal.

### 9.4 Bitácora sellada

- Guarda usuario, organización, acción, resultado e identificador; nunca contraseñas, códigos ni contenido de archivos (`platform/audit/redact.ts`).
- El worker sella cada **15 minutos** (`ops.seal-audit`): cada sello resume un tramo e incluye la huella del anterior (`ops.audit_digest`, `ops.seal_audit`).
- Una verificación diaria a las **02:00** (`ops.verify-audit`, `ops.broken_audit_seals`) detecta filas cambiadas, agregadas o borradas, incluso por el dueño de la tabla.

## 10. Eventos, worker y trabajos programados

### 10.1 Outbox e inbox

```mermaid
sequenceDiagram
  participant S as Servicio
  participant DB as PostgreSQL
  participant W as Worker
  participant C as Consumidor
  S->>DB: cambio de negocio + fila en outbox (misma transacción)
  W->>DB: toma pendientes con SKIP LOCKED
  W->>C: entrega
  C->>DB: efecto + fila en inbox (misma transacción)
  Note over C,DB: Si la fila ya existe, no repite el efecto
```

- Nombre `dominio.entidad.hecho`, en pasado. La carga lleva `eventId`, `version`, `organizationId`, `occurredAt` y una copia de los datos de negocio que necesitan los consumidores; nunca datos personales.
- Entrega «al menos una vez». Reintentos a 10 s, 1 min, 10 min, 1 h y 6 h; después pasa a `fallido` y aparece en `/app/ti`, donde `ops.job.manage` puede reintentarlo.
- El orden se garantiza solo dentro de un mismo `aggregate_id`.

### 10.2 Eventos principales y su efecto

| Evento                                                                                                                                                             | Quién reacciona y qué hace                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `market.order.confirmed`                                                                                                                                           | AGD crea el borrador de contrato; LMS crea la solicitud de matrícula                                |
| `agd.contract.activated`                                                                                                                                           | El subpedido pasa a `en_ejecucion`                                                                  |
| `tos.transfer.departed`                                                                                                                                            | AGD prepara o vincula la orden de ingreso                                                           |
| `agd.reception.confirmed`                                                                                                                                          | Aduana concilia y propone vínculos; TOS concilia la transferencia; el worker genera el PDF del acta |
| `agd.reception.signed`                                                                                                                                             | Inicia la custodia y marca la visita TOS como entregada                                             |
| `agd.charge.approved`                                                                                                                                              | ERP queda listo para facturar                                                                       |
| `erp.invoice.issued`                                                                                                                                               | Marketplace calcula la comisión; fiscal alimenta libros                                             |
| `customs.hold.placed/lifted`, `docs.evidence.expired/revoked`, `fiscal.evidence.reviewed`, `customs.case.observed`, `wms.stock.quarantined`, `agd.pledge.released` | Liberación reevalúa las órdenes abiertas afectadas                                                  |
| `lms.enrollment.completed`                                                                                                                                         | Se genera la constancia y el subpedido del curso se cumple                                          |
| `lms.competency.revoked`                                                                                                                                           | La siguiente tarea crítica de esa persona se rechaza                                                |
| `ops.report.requested`                                                                                                                                             | El worker genera el reporte con fecha de corte                                                      |
| `identity.cross_access.detected`                                                                                                                                   | Se abre un incidente en la organización afectada                                                    |

El catálogo completo de eventos que aparecen en el código está en el Anexo J.

### 10.3 Calendario del worker (hora de Caracas)

| Frecuencia / hora | Trabajo                             | Qué hace                                                                    |
| ----------------- | ----------------------------------- | --------------------------------------------------------------------------- |
| Continuo          | Despachador de eventos              | Toma la outbox con `SKIP LOCKED` y entrega a consumidores                   |
| Cada 5 min        | `release.refresh`                   | Reevalúa órdenes de salida, vence autorizaciones, libera reservas tras 72 h |
| Cada 5 min        | `docs.rescan-quarantine`            | Reexamina archivos que quedaron en cuarentena                               |
| Cada 5 min        | Vencimiento de reservas de custodia | Libera reservas de más de 24 h                                              |
| Cada 15 min       | `ops.seal-audit`                    | Sella el último tramo de bitácora                                           |
| Cada hora         | `reports.expire`                    | Borra el contenido de reportes de más de 30 días                            |
| Cada hora         | `lms.certificates`                  | Recupera constancias pendientes de más de 10 minutos                        |
| 00:10             | `docs.expire-versions`              | Vence versiones documentales y avisa a 30, 15, 7 y 1 día                    |
| 00:20             | `fiscal.refresh`                    | Avisa obligaciones con 3 días de antelación y marca vencimientos            |
| 00:20             | `customs.remind`                    | Avisa cuentas In Bond a 30 días de vencer y tránsitos fuera de plazo        |
| 01:00             | Conciliación de custodia            | Compara por lote WMS frente a custodia; si difiere, abre incidente          |
| 02:00             | `ops.verify-audit`                  | Verifica la cadena de sellos                                                |
| 02:10             | `ops.reconcile`                     | Conciliaciones nocturnas entre dominios                                     |
| 03:00             | `identity.cleanup`                  | Borra sesiones, intentos de acceso y de recuperación de más de 30 días      |
| 03:15             | `docs.cleanup-orphans`              | Elimina archivos sin referencia de más de 24 h (nunca la segunda copia)     |

Cada trabajo se inserta en `ops.internal_jobs` con una clave única `tipo:instante`, de modo que dos workers no lo ejecutan dos veces.

## 11. Convenciones de la API

- Prefijo `/v1`. Recursos en plural y acciones como subruta: `POST /v1/agd/release-orders/{id}/authorize`.
- Los esquemas Zod de `@repo/contracts` validan en ambos extremos y generan `openapi.json`.
- Listados con cursor: `?cursor=&limit=`, 50 filas por defecto y 200 como máximo.
- Errores `application/problem+json` (RFC 9457) con `code` estable y `traceId`.

| Código | Cuándo                                                                                                             |
| -----: | ------------------------------------------------------------------------------------------------------------------ |
|    400 | El cuerpo no cumple el esquema                                                                                     |
|    401 | No hay sesión válida                                                                                               |
|    403 | Hay sesión, pero falta el permiso (o `NOT_RECORD_OWNER`)                                                           |
|    404 | No existe, o pertenece a otra organización. No se revela la diferencia                                             |
|    409 | Versión desactualizada, estado incompatible, idempotencia con otro contenido, `PRICE_CHANGED`, `CONCURRENT_UPDATE` |
|    413 | Archivo de más de 25 MB                                                                                            |
|    422 | Regla de negocio incumplida (`SAME_PERSON`, `CAPACITY_EXCEEDED`, `COMPETENCY_REQUIRED`, `ROLE_CONFLICT`...)        |
|    428 | Falta `If-Match` en una actualización                                                                              |
|    429 | Límite de intentos superado                                                                                        |
|    503 | Dependencia interna no disponible (`ANTIVIRUS_UNAVAILABLE`)                                                        |

**Idempotencia.** Obligatoria (`Idempotency-Key`) en confirmar pedido, registrar comprobante, confirmar recepción, contabilizar y entregar. Se guarda el hash del contenido 7 días en `ops.idempotency_keys`.

**Tamaño de la superficie.** 375 rutas en 38 controladores: 233 `POST`, 119 `GET`, 15 `PATCH`, 4 `PUT` y 4 `DELETE`. Catálogo completo en el Anexo A.

---

# Parte III · Identidad y gobierno

## 12. Identidad, organizaciones y acceso

**Módulo** `identity` · **Esquema** `core` · **Etapa** E1 · **Pantallas** `/registro`, `/conectarse`, `/app/configuracion`, `/app/organizacion`, `/app/administracion`

### 12.1 Qué responde

Antes de cada acción: quién es la persona, en nombre de qué organización actúa y qué puede hacer en ese recinto. También guarda los datos maestros que comparten todos los motores: terceros, recintos, unidades, monedas, tasas y feriados.

### 12.2 Conceptos

| Concepto     | Definición                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------- |
| Usuario      | Una persona; una sola cuenta aunque pertenezca a varias organizaciones                         |
| Organización | Empresa que presta o contrata servicios, con tipo y RIF                                        |
| Recinto      | Lugar físico autorizado donde opera una organización, con habilitación documentada             |
| Membresía    | Usuario + organización + rol + recinto, con vencimiento                                        |
| Tercero      | Persona o empresa que aparece en documentos sin tener cuenta (p. ej. un embarcador extranjero) |
| Concesión    | Acceso temporal de una organización a un recurso concreto de otra                              |

### 12.3 Estados

| Entidad      | Transición                               | Quién                         | Condición / efecto                                        |
| ------------ | ---------------------------------------- | ----------------------------- | --------------------------------------------------------- |
| Usuario      | `pendiente` → `activo`                   | El usuario o plataforma       | Invitación válida o activación                            |
| Usuario      | `activo` ↔ `bloqueado`                   | Administración, con motivo    | Revoca todas sus sesiones                                 |
| Organización | `borrador` → `en_revision`               | Quien la crea                 | Comprobante RIF cargado                                   |
| Organización | `en_revision` → `verificada`/`observada` | Revisor de plataforma         | Persona distinta de quien la envió; motivo si observa     |
| Organización | `verificada` ↔ `suspendida`              | Plataforma, con motivo        | Suspendida solo puede cerrar lo abierto                   |
| Organización | `verificada` → `borrador`                | Administrador de organización | Cambia RIF o razón social: debe revisarse de nuevo        |
| Membresía    | `activa` → `revocada`                    | Administrador de organización | No puede revocar al último administrador; cierra sesiones |

**Suspender no perjudica a terceros.** Un AGD suspendido sigue custodiando mercancía ajena: puede consultar, entregar, emitir notas de crédito, registrar y revisar pagos y responder solicitudes. No puede publicar, contratar, recibir mercancía ni abrir expedientes. Una organización sin verificar puede navegar y preparar borradores, pero no confirmar pedidos.

### 12.4 Reglas

1. El permiso efectivo es la **unión** de los roles activos del usuario en la organización y el recinto seleccionados.
2. No se asigna un rol que choque con otro según `core.role_conflicts` (422 `ROLE_CONFLICT`).
3. Los roles críticos exigen segundo factor; sin él, la sesión solo permite configurarlo.
4. Cambiar de organización vacía la caché del navegador (TanStack Query y almacenamiento local) y rota el token CSRF.
5. El RIF se valida por formato; su validez la confirma una persona con el comprobante, a través de una concesión `revision` que se crea al enviar.
6. Las invitaciones tienen código visible una sola vez, válido 72 horas, y solo ofrecen roles compatibles con el tipo de empresa.
7. Una habilitación de recinto vencida bloquea nuevas recepciones en ese recinto, no las salidas.
8. Una tasa de cambio necesita fecha, fuente y aprobación, y no se modifica después de usarse.

### 12.5 Comandos principales

| Comando                                       | Permiso                  | Regla                                                      |
| --------------------------------------------- | ------------------------ | ---------------------------------------------------------- |
| `POST /v1/auth/register`                      | Pública                  | Mensaje neutro si el usuario existe                        |
| `POST /v1/auth/login`                         | Pública                  | Mismo mensaje si falla usuario o contraseña; 429 al límite |
| `POST /v1/auth/mfa/verify`                    | Sesión parcial           | Un código TOTP no se acepta dos veces                      |
| `POST /v1/auth/context`                       | Sesión parcial           | Cambia organización y recinto; rota CSRF                   |
| `GET /v1/auth/me`                             | Sesión parcial           | Usuario, organizaciones y permisos efectivos               |
| `POST /v1/auth/recovery-requests`             | Pública                  | Responde igual exista o no la cuenta                       |
| `POST /v1/organizations/current/submit`       | `identity.org.manage`    | 422 si falta el RIF                                        |
| `POST /v1/platform/organizations/{id}/review` | `identity.org.verify`    | Otra persona                                               |
| `POST /v1/organizations/current/invitations`  | `identity.member.manage` | Código 72 h                                                |
| `POST /v1/memberships/{id}/revoke`            | `identity.member.manage` | Motivo; no el último administrador                         |
| `POST /v1/access-grants`                      | `identity.grant.manage`  | Solo sobre registros propios; máximo 30 días para soporte  |

**Historias cubiertas:** CU-005 a CU-009, CU-104, P-ID-01 a P-ID-04.

## 13. Roles, permisos y separación de funciones

### 13.1 Cómo se decide un acceso: cinco comprobaciones en orden

1. **Sesión** vigente, con segundo factor si el rol lo exige.
2. **Permiso** en alguno de los roles activos para la organización y el recinto seleccionados.
3. **Fila visible** según la clase de acceso de la tabla.
4. **Lado correcto**: la empresa activa actúa en el papel que el permiso exige (`acts_on`); si no, 403 `NOT_RECORD_OWNER`.
5. **Regla del registro**: estado correcto y persona distinta cuando la acción es una revisión.

El permiso dice **qué** puede hacer una persona; la clase de acceso dice **sobre qué datos**. Tener `customs.case.read` no abre los expedientes de otra empresa.

| `acts_on`      | Puede actuar                                                       |
| -------------- | ------------------------------------------------------------------ |
| `propia`       | Solo la empresa dueña del registro                                 |
| `revision`     | La dueña, o quien recibió de ella una concesión `revision`         |
| `plataforma`   | Personal de plataforma, en modo `platform`                         |
| `participante` | Cualquiera de las partes que ve el registro (permisos no críticos) |

### 13.2 Catálogo

- **35 perfiles** (Anexo E) y **117 permisos** (Anexo F), cargados desde CSV en la semilla. Cambiar la matriz es editar un archivo, no programar.
- Los permisos **críticos** exigen segundo factor activo.
- La matriz es una **propuesta**: las fuentes no traen una y debe validarla el cliente (decisión D14).
- Perfiles especiales: el administrador técnico (PR-033) no tiene ningún permiso financiero ni operativo; el superadministrador (PR-034) configura, pero no ve operaciones de clientes sin concesión temporal; `/app/soporte` muestra la vista de agente a PR-032 y la de solicitante al resto.

### 13.3 Primer nivel: roles incompatibles en la misma persona

| Rol A                     | No puede tener además                          | Motivo                                              |
| ------------------------- | ---------------------------------------------- | --------------------------------------------------- |
| 019 Despacho              | 011 Gerente, 012 Operaciones, 016 Jurídico     | Quien entrega no autoriza ni levanta retenciones    |
| 016 Jurídico              | 011 Gerente, 012 Operaciones                   | Quien justifica una condición no autoriza la salida |
| 027 Operario WMS          | 011, 012, 026 Supervisor WMS                   | Quien cuenta no aprueba el ajuste                   |
| 018 Finanzas              | 011 Gerente, 030 Administrador de organización | Quien prepara un pago no lo autoriza                |
| 005 Agente aduanal        | 028 Coordinador aduanero                       | Quien prepara el expediente no lo revisa            |
| 015 Certificados          | 016 Jurídico                                   | Quien prepara un título no lo emite                 |
| 021 Auditor AGD           | 011 a 020, 022, 026 a 029                      | La auditoría no participa en la operación           |
| 033 Administrador técnico | 031 Moderador, 034 Superadministrador          | Infraestructura separada del gobierno               |

### 13.4 Segundo nivel: acciones que exigen otra persona

Se comprueba en el servicio (422 `SAME_PERSON`) **y** con una restricción `check` en la base.

| Acción                                 | No puede ser quien…     |
| -------------------------------------- | ----------------------- |
| Verificar una empresa                  | la envió a revisión     |
| Revisar un documento                   | lo cargó                |
| Aprobar una recuperación de cuenta     | la pidió                |
| Autorizar una salida                   | la solicitó             |
| Justificar «no aplica»                 | pidió la justificación  |
| Revertir una entrega                   | entregó                 |
| Aprobar un contrato                    | lo redactó              |
| Aprobar vínculo custodia–expediente    | lo propuso              |
| Resolver una cuarentena                | la abrió                |
| Aceptar una ejecución                  | la registró             |
| Revisar evidencia fiscal o liquidación | la registró o calculó   |
| Aprobar una compra                     | la solicitó o preparó   |
| Levantar una retención                 | la registró             |
| Aprobar un ajuste de inventario        | lo solicitó             |
| Segundo conteo                         | hizo el primero         |
| Emitir un certificado                  | lo preparó              |
| Aprobar un pago recibido               | registró el comprobante |
| Autorizar un pago a terceros           | lo preparó              |
| Aprobar una regla tributaria           | la redactó              |
| Publicar un curso                      | lo escribió             |
| Aprobar un plan de muelle              | lo planificó            |
| Promover un lote del lago a Gold       | lo preparó              |

Una empresa pequeña sin dos personas invita a un externo como miembro con rol de revisión y vencimiento. La regla nunca se desactiva.

## 14. Documentos y evidencias

**Módulo** `documents` · **Esquema** `docs` · **Pantallas** `/app/documentos`, `/app/documentos/[id]`, `/app/revision-documental`

### 14.1 Por qué el documento es central

El sistema decide con evidencias. Un documento no es un adjunto: es la prueba de un hecho externo (un levante, un pago, un dictamen) y nada cambia de estado sin una evidencia revisada.

### 14.2 Ciclo de vida (por versión)

```mermaid
stateDiagram-v2
  [*] --> recibido: carga
  recibido --> cuarentena: archivo guardado aparte
  cuarentena --> rechazado: tipo, tamaño o virus
  cuarentena --> normalizado: controles técnicos correctos
  normalizado --> en_revision: metadatos completos
  en_revision --> observado: motivo obligatorio
  observado --> recibido: nueva versión
  en_revision --> aprobado: otra persona
  aprobado --> vencido: fecha de vigencia
  aprobado --> revocado: motivo obligatorio
  aprobado --> archivado: fin de retención activa
```

El estado pertenece a la **versión**. Corregir crea la versión siguiente y conserva la anterior. `document_links` evita duplicar originales: el mismo BL se vincula al expediente, al contenedor y a la orden de ingreso.

### 14.3 Reglas

1. Una evidencia sin revisión no cambia ningún estado de negocio.
2. Un trabajo nocturno vence versiones caducadas y avisa 30, 15, 7 y 1 día antes (`docs.evidence.expiring`, `docs.evidence.expired`).
3. Revocar publica `docs.evidence.revoked`, que invalida decisiones dependientes: el expediente vuelve a `observado` y las salidas abiertas se reevalúan.
4. No se elimina ningún archivo hasta que jurídico apruebe la política de retención (J2).
5. Los **144 tipos documentales** de las fuentes (18 por motor: MKT, AGD, WMS, TOS, LMS, ERP, SID, SEN) se cargan con su código original, sensibilidad y exigencia de vigencia (Anexo H). Las migraciones agregan tipos internos, como `AGD-AGD-DOC-JUR-001` (dictamen jurídico).
6. Concesiones de lectura temporales por documento (`document.grant.create` / `revoke`).

## 15. Bitácora, incidentes, soporte y ayuda

**Módulo** `audit-support` · **Esquema** `ops`

| Función                | Qué ofrece                                                                                                                      | Dónde                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Bitácora               | Línea de tiempo por operación, filtros por entidad, usuario, acción y fechas, exportación; sellos encadenados                   | `/app/agd/auditoria`               |
| Incidentes             | Registro, asignación y cierre; no se cierra sin acción correctiva; el crítico avisa a administración                            | `/app/incidentes`                  |
| Observaciones manuales | Lecturas con instrumento, hora de lectura y hora de carga; advertencia si la calibración venció                                 | Custodia, HSE, WMS                 |
| Soporte                | Tickets con plazo en horas hábiles (lunes a viernes 08:00–17:00 de Caracas, con feriados); notas internas invisibles al cliente | `/app/soporte`                     |
| Ayuda                  | Artículos con borrador, publicación y retiro; el centro público solo muestra publicados, con búsqueda por texto y etapa         | `/app/soporte/articulos`, `/ayuda` |
| Avisos                 | Notificaciones agrupadas por severidad, una sola vez por umbral, enlazadas al registro                                          | `/app/notificaciones`              |
| Técnica                | Eventos y trabajos fallidos con reintento, sellos de bitácora, espacio en disco, última restauración verificada                 | `/app/ti`                          |

Un ticket P1 creado el viernes a última hora vence en la primera hora hábil siguiente. La primera respuesta pública de soporte detiene el cómputo (`ops.support_response_due`).

---

# Parte IV · Los ocho motores

## 16. Marketplace

**Módulo** `marketplace` · **Esquema** `market` (25 tablas) · **Etapa** E2 (reputación y liquidación en E5)

### 16.1 Propósito

Es la **entrada comercial**: encontrar servicios, cotizar, contratar y seguir. Coordina a los demás motores sin ejecutar su trabajo.

### 16.2 Proceso

```mermaid
flowchart LR
  B[Buscar] --> F[Ficha]
  F -->|tarifa publicada| C[Carrito]
  F -->|necesita precio| R[RFQ]
  R --> Q[Cotización v1..n]
  Q -->|aceptada| C
  C --> V{Revalidar precio,<br/>moneda y vigencia}
  V -->|cambió| N[Nueva aceptación]
  N --> V
  V -->|igual| O[Pedido principal]
  O --> S1[Subpedido AGD]
  O --> S2[Subpedido terminal]
  O --> S3[Subpedido transporte]
  S1 -.evento.-> E1[Contrato y orden de ingreso]
```

### 16.3 Estados

| Entidad     | Ciclo                                                                                |
| ----------- | ------------------------------------------------------------------------------------ |
| Publicación | `borrador` → `en_moderacion` → `publicada` / `rechazada`; `publicada` ↔ `suspendida` |
| RFQ         | `abierta` → `respondida` → `adjudicada`; o `vencida`, `cancelada`                    |
| Cotización  | `emitida` → `aceptada` (congela la versión) o `reemplazada`                          |
| Subpedido   | `confirmado` → `en_ejecucion` → `cumplido`; o `cancelado` sin ejecución iniciada     |
| Pedido      | Calculado: `cumplido` cuando todos sus subpedidos están cumplidos o cancelados       |

### 16.4 Diseño anti-filtración

- El **pedido principal pertenece solo al cliente**. Cada prestador ve su `seller_order` y no sabe cuántos más participan.
- Al invitar a una RFQ se copia el requerimiento en `rfq_invitations`: ningún invitado ve a los otros.
- Una suspensión de un moderador solo la reanuda moderación; la del prestador, el prestador.

### 16.5 Cálculo del precio

| Base de cobro | Fórmula                  | Ejemplo                |
| ------------- | ------------------------ | ---------------------- |
| `unidad`      | cantidad × precio        | 98 × 1,50 = 147,00     |
| `unidad_dia`  | cantidad × días × precio | 98 × 3 × 0,80 = 235,20 |
| `servicio`    | precio fijo              | Transporte: 220,00     |
| `peso`        | kilogramos × precio      | —                      |

El pedido es una **estimación** cuando la cantidad final depende de la recepción: se contratan 100 pallets por 1.215,00, se reciben 98 y se facturan 1.207,20.

### 16.6 Confirmar un pedido, paso a paso

1. Busca la clave de idempotencia; si existe con el mismo contenido, devuelve el pedido anterior.
2. Bloquea el carrito y vuelve a leer precios, vigencias y disponibilidad.
3. Si algo cambió, responde 409 `PRICE_CHANGED` con precio anterior y actual, sin crear nada.
4. Crea el pedido y, con `withOrganization` para cada prestador, reserva su disponibilidad, numera su subpedido y copia las líneas.
5. Escribe un evento por subpedido y marca el carrito `convertido`.

### 16.7 Ejecución, comisión, reseñas y disputas

- Servicios **sin motor propio** (transporte; terminal antes de E6): el prestador registra la ejecución con evidencia y una persona del cliente la acepta. Sin conformidad no se factura.
- **Comisión**: cada factura, nota de crédito o débito emitida genera una línea de comisión con el importe del evento (`erp.invoice.issued`); la nota de crédito resta. La liquidación agrupa las líneas `calculada` del período y las pasa a `liquidada`. La tasa se registra como fracción (5 % = 0.05); no hay tarifa predeterminada.
- **Reseñas** verificadas: solo tras cumplirse el subpedido y una por autor.
- **Disputas**: mientras hay una abierta, la liquidación de ese subpedido se detiene; la resuelve moderación con una concesión `revision`.
- **Favoritos** del usuario, no de la empresa. Un carrito por moneda.

### 16.8 Directorio portuario

La migración `0034` añade `core.port_facilities` y la vista `core.market_facility_directory`, que alimentan el mapa de `/buscar`: empresas de servicios del puerto de Puerto Cabello (terminales, agencias aduanales, transporte) con dirección, tipo, coordenadas y la fuente pública de cada dato (capítulo 27).

**Historias:** CU-010 a CU-030, CU-105, P-MKT-01 a P-MKT-03. **Pantallas:** `/`, `/buscar`, `/categorias/[slug]`, `/servicios/[slug]`, `/agd/[slug]`, `/carrito`, `/app/compras`, `/app/ventas` (+ `/cotizaciones`, `/pedidos`), `/app/logistica`, `/app/moderacion`, `/app/favoritos`.

## 17. Almacén (WMS)

**Módulo** `wms` · **Esquema** `wms` (12 tablas) · **Etapa** E3 (preparación y despacho en E4)

### 17.1 Propósito

Única fuente de verdad sobre **qué hay, cuánto y dónde**. No sabe quién debe dinero ni si la aduana autorizó una salida: ejecuta órdenes que otros módulos ya validaron. La existencia física no implica propiedad del AGD: toda unidad tiene un dueño, que es la contraparte del registro.

### 17.2 Unidad de manejo y kardex

La pieza básica es la **unidad de manejo (HU)**: pallet, bulto o caja con etiqueta única **LPN** (Code 128) y un solo lote. Un pallet mixto es una HU padre con HU hijas. **Nadie edita un saldo**: cada cambio es un movimiento inalterable y la base comprueba, al confirmar la transacción, que la cantidad de la HU coincide con la suma de sus movimientos.

```mermaid
stateDiagram-v2
  [*] --> recepcion: conteo confirmado
  recepcion --> disponible: ubicación confirmada
  recepcion --> cuarentena: daño o duda
  disponible --> cuarentena: hallazgo
  cuarentena --> disponible: revisión por otra persona
  disponible --> preparado: picking confirmado
  preparado --> disponible: salida cancelada
  preparado --> despachado: entrega
  cuarentena --> baja: ajuste autorizado
  disponible --> baja: ajuste autorizado
```

Disponibilidad comercial = HU `disponible` − reservado.

### 17.3 Procesos

| Proceso               | Pasos clave                                                                                                                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recepción             | El AGD abre la recepción desde una orden autorizada; el operario **cuenta a ciegas** (la API no devuelve lo esperado); si hay diferencia o daño, otra persona recuenta; vale el segundo conteo; hasta 6 fotografías por conteo; máximo 10.000 HU por confirmación |
| Ubicación             | Por lector de código de barras o al confirmar; rechaza si la zona no admite la clase o excede unidades o peso, aun con dos operarios a la vez                                                                                                                     |
| Reserva               | HU `disponible` del lote, FEFO o FIFO, bloqueadas con `FOR UPDATE` por orden de `id`                                                                                                                                                                              |
| Preparación           | El picking pasa la HU a `preparado`; si se necesita una parte, se divide y la nueva HU hereda el lote                                                                                                                                                             |
| Cuarentena            | Libera sus reservas y avisa a las órdenes afectadas; la resuelve otra persona con evidencia                                                                                                                                                                       |
| Conteo y ajuste       | Se congela el saldo al abrir; una diferencia exige reconteo por otra persona; si persiste, ajuste con causa y evidencia aprobado por gerencia u operaciones                                                                                                       |
| Despacho y devolución | `dispatch` y `returnDispatch` los invoca `agd-release` en su transacción                                                                                                                                                                                          |

Operaciones internas sin ruta HTTP: `openReceipt`, `confirmReceipt`, `reserve`, `releaseReservations`, `dispatch`, `returnDispatch`.

### 17.4 Reglas

1. La suma del kardex es igual a la cantidad de cada HU (garantía de base).
2. Una HU ocupa como máximo una ubicación.
3. La cuarentena impide reservar, preparar y despachar.
4. Las clases peligrosa, refrigerada y sobredimensionada existen en el catálogo, pero la recepción las rechaza en el MVP.

> **Estado de implementación.** Están disponibles la configuración de almacenes y ubicaciones, los conteos ciegos de recepción y cíclicos, la ubicación por lector, las etiquetas y el kardex por unidad de manejo. La pantalla de operación permite dividir unidades, registrar un SSCC-18 externo y gestionar cuarentenas con revisión independiente. Los ajustes desde reconteos cerrados se aprueban con acta y concilian inventario, custodia y kardex. El picking confirma cada reserva por LPN o SSCC-18 antes de que Despacho pueda cerrar la preparación. Recepción, reserva, preparación, despacho y devolución emplean operaciones internas compartidas con AGD.

**Pantallas:** `/app/wms/supervisor` (mapa de ocupación, cuarentenas, conteos, ajustes), `/app/wms/operacion` (interfaz móvil con botones grandes y lector), `/app/wms/recepciones/[id]/etiquetas` (etiquetas Code 128 imprimibles), `/app/depositos` (vista del dueño). **Historias:** P-WMS-01 a P-WMS-12.

## 18. Depósito AGD: contrato, recepción, custodia y cargos

**Módulo** `agd-core` · **Esquema** `agd` (24 tablas, compartidas con títulos y liberación) · **Etapa** E3

### 18.1 Propósito

Gobierna la relación jurídica con el depositante: contrato, recepción, responsabilidad de custodia, inspecciones, servicios, reservas y cargos. El WMS responde «dónde está»; el AGD responde «a nombre de quién, bajo qué contrato y quién responde».

### 18.2 Proceso

```mermaid
flowchart TD
  P[Subpedido confirmado] --> K[Contrato de depósito]
  K -->|vigente| O[Orden de ingreso<br/>con lo esperado]
  O -->|autorizada| L[Llegada y verificación en puerta]
  L --> C[Conteo ciego en WMS]
  C --> A[Acta de recepción]
  A --> D{¿Diferencias?}
  D -->|sí| X[Discrepancias con responsable]
  D -->|no| U[Custodia activa]
  X --> U
  U --> S[Inspecciones y servicios]
  U --> T[Certificado, con dictamen jurídico]
  U --> F[Cargos por día y maniobra]
  U --> R[Solicitud de salida]
```

### 18.3 Estados

| Entidad          | Ciclo y condición                                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Contrato         | `borrador` → `en_revision` (datos completos) → `vigente` (firma revisada, otra persona) → `vencido` / `reemplazado` / `terminado` |
| Orden de ingreso | `borrador` → `autorizada` (contrato vigente, recinto habilitado, capacidad) → `en_recepcion` → `recibida` → `cerrada`             |
| Custodia         | `sin_ingreso` → `en_custodia` ↔ `en_proceso`; → `disponible` («Salida autorizada») → `liberado` (saldo cero)                      |
| Servicio         | `solicitada` → `programada` → `ejecutada` → `conforme` (solo lo conforme genera cargo); `cancelada` antes de ejecutar             |

Renovar un contrato crea la versión siguiente con `previous_id`; al aprobarla, la anterior pasa a `reemplazado` y las custodias abiertas se trasladan al contrato nuevo, sin alterar cargos ya calculados.

### 18.4 Confirmar una recepción: una sola transacción

1. Bloquea la orden y comprueba `en_recepcion`.
2. `wms.confirmReceipt` crea lotes, HU y movimientos por lo **contado**.
3. Crea una custodia por línea con cantidad mayor que cero.
4. Crea discrepancias por línea y clase: `faltante`, `sobrante` o `dano`.
5. Crea el acta y emite `agd.reception.confirmed`. El worker genera el PDF; la copia firmada se escanea y se vincula.

Cerrar el ingreso exige que cada discrepancia tenga responsable o resolución (con acta de diferencias cargada en Documentos).

### 18.5 Cargos

- `unidad_dia`: unidades × días cobrables × precio, por **tramos** (las unidades que salen dejan de contar desde el día siguiente).
- `unidad`: por evento de entrada, salida o maniobra, una vez por custodia.
- Cada cargo cita en `source_id` el hecho que lo origina: la base rechaza un segundo cargo por el mismo hecho, concepto y período. Repetir el cálculo devuelve los existentes; un solapamiento parcial responde conflicto.
- `calculation` guarda cada tramo para que el cliente pueda comprobarlo.
- Estados del cargo: `calculado` → `aprobado` (finanzas) → `facturado`, o `anulado`.

| Regla de días (por contrato)  | Entra día 1 a las 18:00 y sale día 3 a las 09:00 |
| ----------------------------- | ------------------------------------------------ |
| `calendario_entrada_incluida` | 3 días                                           |
| `periodos_24h`                | 2 días (39 h redondeadas a períodos completos)   |

### 18.6 Reservas, inspecciones y conciliación

- **Reservas** de custodia con motivo, sobre existencias en ubicaciones habilitadas; vencen a las 24 h y el worker las procesa cada 5 minutos.
- **Inspecciones** (custodio, HSE): exigen saldo positivo, conservan fotografías y autor; se consultan las últimas 50 por lote. Registrar una inspección no mueve unidades ni impone cuarentena: para escalar se registra un incidente.
- **Conciliación de custodia** cada noche a las 01:00: compara por lote existencias WMS (incluida la cuarentena) con el saldo de custodia y abre un incidente si difiere.

> **Estado de implementación.** Están construidos recintos y capacidad, contratos (borrador, revisión y aprobación), órdenes de ingreso, llegada, recepción con acta PDF y acta firmada, discrepancias y cierre, inspecciones, reservas, cargos y conciliación de custodia. **No existen todavía** la renovación y la terminación de contratos ni las órdenes de servicio adicional (P-AGD-06): no hay tabla `agd.service_orders` ni rutas para solicitarlas, programarlas, ejecutarlas o darles conformidad. Las lecturas manuales tienen tabla (`ops.local_observations`) pero no ruta `POST /v1/observations`.

**Pantallas:** `/app/agd/gerencia`, `/app/agd/operaciones`, `/app/agd/recepcion`, `/app/agd/custodia`, `/app/agd/comercial`, `/app/agd/reservas`, `/app/agd/conciliacion`, `/app/agd/hse`, `/app/agd/finanzas`, `/app/depositos`. **Historias:** CU-031, CU-032, P-AGD-01 a P-AGD-07.

## 19. Títulos y garantías

**Dentro de** `agd-core` (diseño: `agd-titles`) · **Etapa** E5 · **Pantallas** `/app/agd/titulos`, `/app/garantias`

- Las fuentes exigen validación jurídica y **prohíben que el sistema emita títulos por sí mismo**. La base impide el estado `emitido` sin dictamen jurídico aprobado y vigente (`agd.require_opinion`, tipo `AGD-AGD-DOC-JUR-001`) y sin una segunda persona.
- Certificado: `borrador` → `en_revision_juridica` → `emitido`; `emitido` → `cancelado`/`anulado` sin prenda vigente y con motivo.
- La cantidad certificada no supera el saldo en custodia menos lo ya certificado.
- Una **prenda vigente bloquea la condición J** de la liberación hasta que el acreedor documente su extinción (`agd.pledge.released`).
- Al crear una prenda, el acreedor recibe una concesión de lectura **solo** sobre ese certificado: no ve otros depósitos del mismo cliente.
- Toda pantalla de títulos lleva aviso de validez jurídica (decisión D10 y cuestión J4).

## 20. Aduana documental (SIDUNEA interno)

**Módulo** `customs` · **Esquema** `customs` (18 tablas) · **Etapa** E4 · **Pantallas** `/app/aduanas`, `/app/aduanas/coordinacion`

> **Actualizado.** El manifiesto, la DAI, la DUA y el cálculo de tributos se describen en [Motor aduanero interno](dominios/06a-motor-aduanero.md). Ese documento manda donde haya diferencias.

### 20.1 Propósito y límite

Reúne en un expediente los documentos, estados y revisiones aduaneras de una operación, para que el AGD sepa si puede entregar. **No se conecta con SIDUNEA**: registra manifiestos, DAI y DUA como control interno. Declaración y tributos muestran fijo «Control interno, sin validez oficial».

### 20.2 Participantes

| Actor                   | Relación con el expediente                                               |
| ----------------------- | ------------------------------------------------------------------------ |
| AGD                     | Dueño del registro                                                       |
| Importador o exportador | Contraparte                                                              |
| Agente aduanal          | Accede por concesión, que nace de un **mandato** aprobado y vence con él |
| Coordinador aduanero    | Empleado del AGD; revisa y valida                                        |
| Revisor documental      | Persona distinta de quien carga                                          |

### 20.3 Mandato

El depositante carga el poder (tipo `AGD-AGD-DOC-INF-002` o `AGD-SID-DOC-INF-001`), elige contrato vigente, agencia verificada, licencia, fechas y facultades. Jurídico lo aprueba o rechaza; al aprobar se crea la concesión. `core.mandate_active()` exige estado `vigente`, versión documental vigente y fecha dentro de la vigencia (hora de Caracas). Al vencer o revocarse, el agente pierde el acceso en la siguiente petición.

### 20.4 Estados del expediente

| Transición                   | Quién                 | Condición                                                                  |
| ---------------------------- | --------------------- | -------------------------------------------------------------------------- |
| `no_iniciado` → `en_tramite` | Agente o AGD          | Mandato vigente y régimen seleccionado; crea la lista de requisitos        |
| `en_tramite` → `observado`   | Coordinador o sistema | Documento observado, discrepancia abierta o retención activa               |
| `observado` → `en_tramite`   | Coordinador           | Observaciones resueltas                                                    |
| `en_tramite` → `aprobado`    | Coordinador           | Requisitos críticos conformes, declaración revisada y levante revisado     |
| `aprobado` → `observado`     | Sistema o coordinador | Evidencia vencida o revocada, o retención nueva; reevalúa salidas abiertas |
| `aprobado` → `cerrado`       | Coordinador           | Mercancía entregada y conciliada                                           |

`customs.reconcile_case` recalcula el estado: con discrepancias abiertas, retenciones activas u observaciones, el expediente queda `observado`. **El estado del expediente informa; no decide una salida.** Deciden las condiciones de cada custodia: un expediente puede estar observado por 2 bultos faltantes y aun así entregar los 60 de otro HBL con levante conforme. `aprobado` significa «revisión interna conforme».

### 20.5 Las siete fases

| Fase                      | Registro interno                           | Referencia oficial     |
| ------------------------- | ------------------------------------------ | ---------------------- |
| 1. Pre-arribo             | Manifiesto, MBL, HBL y aviso               | MODCAR, MODBRK         |
| 2. Arribo                 | Recepción, localización y discrepancias    | Interno: TOS, AGD, WMS |
| 3. Declaración            | Borrador referencial y acuse aportado      | MODBRK                 |
| 4. Selectividad           | Canal interno por matriz de riesgo         | MODSEL                 |
| 5. Reconocimiento y pago  | Actas, permisos, liquidación, comprobantes | MODCBR                 |
| 6. Liberación y egreso    | Evidencia de levante y salida              | Interno                |
| 7. Tránsito y exportación | Régimen, garantías y plazos                | MODTRB                 |

### 20.6 Vínculo custodia–expediente y saldo del levante

- `custody_dossiers` une cada custodia con **un** HBL de **un** expediente; lo revisa otra persona. La orden de salida no elige expediente: lo obtiene de la custodia.
- Al confirmarse una recepción se propone el vínculo si la referencia BL coincide con un HBL del mismo depositante; nunca se aprueba solo.
- Mercancía no sujeta a control aduanero: se declara `no_sujeta` con justificación, documento y revisión.
- Saldo del levante = cantidad del levante − consumos no revertidos (`clearance_usages`), en la **misma unidad**. Si difiere la unidad, C queda `desconocido`.
- Una retención puede recaer sobre el expediente o sobre una custodia concreta (incluso sin expediente). Una retención oficial exige documentos de colocación y levantamiento distintos.

### 20.7 Requisitos y conciliaciones

La lista de requisitos sale del régimen (`regime_requirements`), de los permisos cuyo prefijo arancelario coincide con cada partida y de altas manuales. «No aplica» lo pide una persona con justificación y lo aprueba otra. El expediente guarda la versión de reglas usada; publicar reglas nuevas no cambia expedientes abiertos.

| Comparación            | Regla                                     | Si no cuadra                                 |
| ---------------------- | ----------------------------------------- | -------------------------------------------- |
| MBL frente a HBL       | Bultos del MBL = suma de sus HBL vigentes | Discrepancia `mbl_hbl`; expediente observado |
| Manifiesto frente a BL | Bultos y peso = suma de MBL               | Discrepancia `manifiesto_bl`                 |
| BL frente a recepción  | Cantidad del HBL = contado en el AGD      | Discrepancia `bl_recepcion`                  |
| Declaración            | Suma de partidas = FOB + flete + seguro   | 422; no puede enviarse a revisión            |

Nunca se suman MBL y HBL (100 + 60 + 40 no son 200), ni TEU con bultos.

### 20.8 Aporte a la liberación

| Condición     | Se cumple cuando                                                                 |
| ------------- | -------------------------------------------------------------------------------- |
| C. Aduanera   | Vínculo vigente y saldo de levante suficiente en la misma unidad                 |
| P. Permisos   | Permisos exigidos a la mercancía conformes y vigentes                            |
| J. Jurídica   | Sin retenciones activas sobre expediente o custodia (títulos aporta las prendas) |
| V. Evidencias | Requisitos críticos de liberación conformes                                      |
| A. Actor      | Si interviene un agente, su mandato está vigente                                 |

**Historias:** CU-064 a CU-069, CU-111, P-SID-01 a P-SID-06.

## 21. Cumplimiento fiscal documental (SENIAT interno)

**Módulo** `tax-compliance` · **Esquema** `fiscal` (12 tablas) · **Etapa** E4–E5 · **Pantallas** pestaña fiscal en aduanas, `/app/erp/contabilidad`, `/app/agd/juridico`

### 21.1 Límite

Organiza obligaciones, reglas con vigencia, cálculos referenciales y evidencias. **No inventa tasas, no paga, no presenta declaraciones y no emite facturas fiscales.** Los tributos se calculan al validar la DUA y llevan «Control interno, sin validez oficial».

### 21.2 Estados

| Entidad    | Ciclo                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------- |
| Regla      | `borrador` → `vigente` → `reemplazada` (fuente legal; no la aprueba quien la redactó; sin solapes) |
| Obligación | `pendiente` → `documentada` → `cerrada`; o `vencida`                                               |
| Evidencia  | `pendiente` → `conforme`/`observada`; `conforme` → `revocada`                                      |

### 21.3 Cálculo referencial

| Paso | Concepto | Fórmula              | Ejemplo didáctico |
| ---: | -------- | -------------------- | ----------------: |
|    1 | CIF      | FOB + flete + seguro |         11.000,00 |
|    2 | Arancel  | CIF × 10 %           |          1.100,00 |
|    3 | Tasa     | Monto fijo           |             50,00 |
|    4 | Base IVA | CIF + arancel + tasa |         12.150,00 |
|    5 | IVA      | Base × 16 %          |          1.944,00 |
|      | Total    |                      |      **3.094,00** |

Los porcentajes son **hipotéticos** (solo prueba automática). La composición de la base forma parte de la regla versionada: otra lámina excluye la tasa y obtiene 3.036,00. `input_hash` resume datos y versiones: la misma entrada siempre da el mismo resultado. Errores: `RULE_EXPIRED`, `RULE_WITHOUT_SOURCE`, `MIXED_CURRENCY`.

### 21.4 Condición F

Se cumple cuando cada liquidación oficial aportada (SID-015) está conforme y sus comprobantes revisados (SEN-008 o SID-016) cubren el total. Si el régimen no genera tributos, el revisor marca «no aplica» con justificación. **Sin liquidación aportada el resultado es `desconocido`, nunca cumplido.** Un pago de tributos no habilita si un permiso sanitario está vencido (P no cumple). La deuda comercial con el AGD no forma parte de F (D7).

### 21.5 Libros y obligaciones

- Libros de compras y ventas generados desde facturas y notas del ERP; cada línea enlaza su documento; un libro cerrado no cambia (`fiscal.guard_book`).
- Retenciones de IVA e ISLR documentadas, conciliadas con la factura de origen.
- Calendario de obligaciones con aviso a 3 días (00:20) y marca de vencimiento; cierre solo con acuse conforme.
- Requerimientos: no se cierran sin respuesta adjunta.
- Referencia fiscal repetida en otra empresa: aviso solo a plataforma (`core.fiscal_reference_shared`).

**Historias:** CU-071, CU-072, P-SEN-01 a P-SEN-06.

## 22. Liberación y puerta: las ocho condiciones

**Módulo** `agd-release` (nivel 7) · **Esquema** `agd` · **Etapa** E4 · **Pantallas** `/app/depositos`, `/app/agd/juridico`, `/app/agd/despacho`, `/app/agd/gate`

Es la operación de mayor riesgo del sistema. Meta: **cero liberaciones críticas erróneas**. Autorizar aquí es una decisión interna del AGD; no equivale a un levante aduanero.

### 22.1 La fórmula

**E = A ∧ P ∧ C ∧ J ∧ F ∧ S ∧ V ∧ R** (lámina SID-INF-055)

| Letra | Significado                              | Quién responde         | Comprobación                                                                     |
| ----- | ---------------------------------------- | ---------------------- | -------------------------------------------------------------------------------- |
| A     | Actor identificado, habilitado y vigente | `identity`, `customs`  | Solicitante, depositante y receptor con membresía vigente; mandato si hay agente |
| P     | Permiso o licencia vigente               | `customs`              | Permisos exigidos a la mercancía conformes                                       |
| C     | Condición aduanera                       | `customs`              | Levante revisado que cubre la cantidad pendiente                                 |
| J     | Situación jurídica                       | `customs`, títulos     | Sin retenciones activas ni prendas sobre esa cantidad                            |
| F     | Obligaciones tributarias y documentales  | `tax-compliance`       | Evidencias fiscales conformes con cobertura completa                             |
| S     | Existencia y reserva                     | `wms`                  | Cantidad disponible, fuera de cuarentena, reservada para esta orden              |
| V     | Evidencias completas y vigentes          | `customs`, `documents` | Documentos críticos de salida conformes                                          |
| R     | Revisión interna                         | `agd-release`          | Aprobación vigente de una persona distinta del solicitante                       |

| Resultado     | Significado                                   | Efecto                                                                                    |
| ------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `cumple`      | Comprobado ahora                              | Continúa                                                                                  |
| `no_cumple`   | Comprobado y falso                            | Orden `bloqueada`, con motivo y responsable                                               |
| `desconocido` | Falta el dato o el módulo no respondió (>2 s) | Orden `pendiente`; si ya estaba autorizada, `bloqueada`. **Nunca** se trata como cumplido |
| `no_aplica`   | Justificación revisada por otra persona       | Continúa; aparece en el acta                                                              |

A, J, S y R no admiten `no_aplica`. C solo si la custodia es `no_sujeta`. P, F y V admiten una justificación **que cubre un dato que falta, nunca uno adverso**. Si dos módulos responden la misma condición, gana el peor: `no_cumple` > `desconocido` > `no_aplica` > `cumple`.

### 22.2 Estados de la orden de salida

```mermaid
stateDiagram-v2
  [*] --> solicitada
  solicitada --> pendiente: falta información
  solicitada --> bloqueada: alguna condición falsa
  solicitada --> elegible: siete condiciones sin R
  pendiente --> elegible
  pendiente --> bloqueada
  bloqueada --> elegible
  bloqueada --> pendiente
  elegible --> autorizada: R, otra persona, MFA ≤ 15 min
  autorizada --> preparada: picking, empaque y peso
  autorizada --> bloqueada: deja de cumplir
  preparada --> bloqueada: deja de cumplir
  autorizada --> vencida: pasa el plazo
  preparada --> vencida: pasa el plazo
  vencida --> elegible: nueva evaluación
  preparada --> entregada: revalidación final
  entregada --> revertida: no cruzó la puerta
```

Cualquier estado anterior a `entregada` puede pasar a `anulada`, con motivo.

### 22.3 Plazos

- La autorización vale **24 horas** por defecto, configurable por recinto (`release_validity_hours`).
- Al bloquearse, vencer o anularse, la misma transacción revoca la autorización.
- Reservas y preparado se **conservan 72 horas**; si la orden vuelve a autorizarse a tiempo, lo preparado pasa directo a `preparada`. Pasado el plazo, el worker libera reservas. `anulada` devuelve el saldo de inmediato.
- Una cuarentena libera la unidad afectada al instante.

### 22.4 Entregar: una sola transacción con orden de bloqueo fijo

1. Bloquear la orden; comprobar `preparada` y autorización sin vencer.
2. Obtener y bloquear los expedientes (por `id`) desde el vínculo vigente de cada custodia.
3. Bloquear custodias y certificados (por `id`). **Registrar una retención bloquea el mismo expediente o custodia**, así que ocurre antes o después de la entrega, nunca en medio. Si los vínculos cambiaron: 409 `CONCURRENT_UPDATE`.
4. Bloquear las HU reservadas (por `id`).
5. Ejecutar las ocho condiciones en modo `bloqueo` y guardar la **ronda** final.
6. Si alguna falla o es desconocida: ronda guardada, orden `bloqueada`, autorización revocada, 409. No sale nada.
7. Si todas cumplen: `wms.dispatch`, `agd-core.releaseCustody`, `customs.consumeClearance`, acta, pase de puerta y `agd.release.delivered`.

Orden universal de bloqueo: **orden → expediente → custodia → HU**. La entrega es completa por orden (una salida parcial es otra orden). Es idempotente: repetirla devuelve la misma acta.

### 22.5 Contrato `EligibilityCheck`

```text
EligibilityCheck {
  condition: 'A'|'P'|'C'|'J'|'F'|'S'|'V'
  evaluate(tx, { releaseOrderId, contractId, requesterId, receiver,
                 lines: [{ custodyId, lotId, quantity }] }, modo: 'consulta'|'bloqueo')
    → { result, code, message, refs[], responsibleRole }
}
```

Cada módulo registra su comprobación al arrancar; `agd-release` no conoce sus tablas. Cada ronda se guarda completa: meses después puede demostrarse qué se sabía al autorizar y qué se comprobó al entregar.

### 22.6 La puerta

Entre el acta y la puerta el camión sigue en el recinto, así que la puerta **vuelve a comprobar**: placa, conductor, bultos y ausencia de retención activa, con el mismo orden de bloqueos. Si algo falla, el pase queda `retenido`, responde 409 y avisa a operaciones y jurídico. El cruce confirmado es el cierre operativo; una retención posterior se registra con su fecha sin revertir la salida física.

**Revertir una entrega** (antes de cruzar, otra persona, con motivo): `wms.returnDispatch` devuelve las unidades a cuarentena para inspección, la custodia recupera saldo, se revierte el consumo del levante, el pase queda `anulado` y la orden `revertida`. El acta no se borra: `delivery_reversals` la anula y ambas se conservan.

### 22.7 Vigilancia por eventos

`customs.hold.placed`, `customs.hold.lifted`, `customs.evidence.reviewed`, `docs.evidence.expired`, `docs.evidence.revoked`, `fiscal.evidence.reviewed`, `customs.case.observed`, `wms.stock.quarantined` y `agd.pledge.released` reevalúan las órdenes abiertas. Es una ayuda para avisar pronto: **la seguridad depende de la revalidación final, no del evento.**

### 22.8 Deuda comercial

No es una de las ocho condiciones. Si el contrato activa `blocks_release_on_debt` (desde E5), `agd-release` consulta el saldo vencido a `payments` y responde 422 `COMMERCIAL_DEBT`, mostrado aparte. Desactivado hasta la decisión D7.

### 22.9 Pruebas obligatorias (todas automatizadas)

Las **256 combinaciones** verdadero/falso liberan solo una; cada condición en `desconocido` deja `pendiente`; retención durante la entrega; dos entregas simultáneas producen un acta; dos órdenes de 60 sobre 98 no reservan dos veces; levante de 60 no entrega 61; levante de X no entrega custodia de Y; reversión devuelve 60 a cuarentena con kardex cuadrado; revertir tras cruzar da 409; el depositante no autoriza lo suyo (403); la misma persona no solicita y autoriza (422 y `check` en base).

## 23. ERP y pagos

**Módulos** `erp-core`, `payments` · **Esquema** `erp` (22 tablas) · **Etapa** E5a y E5b · **Pantallas** `/app/agd/finanzas`, `/app/erp`, `/app/erp/contabilidad`, `/app/erp/abastecimiento`, `/app/compras`, `/app/ventas`

### 23.1 Límites

- La factura es **administrativa**; la fiscal, si existe, se adjunta como evidencia.
- Registra pagos hechos fuera del sistema: **no mueve dinero**.
- Cada organización lleva su propia contabilidad. Odoo es solo referencia funcional.
- Frontera: el marketplace calcula comisión y liquidación; el ERP factura, cobra y contabiliza.
- **Cobro directo** (D13): cada prestador cobra al cliente y la plataforma le factura la comisión; así no maneja fondos ajenos.

### 23.2 Dos ciclos

```mermaid
flowchart LR
  subgraph Cobro
    A[Cargo aprobado o ejecución aceptada] --> B[Factura] --> C[Comprobante aportado] --> D[Revisión de tesorería] --> E[Aplicación] --> F[Asiento]
  end
  subgraph Compra
    G[Requisición] --> H[Orden de compra] --> I[Recepción] --> J[Factura del proveedor] --> K[Orden de pago] --> L[Asiento]
  end
  F --> M[Conciliación bancaria]
  L --> M
  M --> N[Cierre del período]
```

### 23.3 Estados

| Entidad         | Ciclo                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------- |
| Factura         | `borrador` → `emitida` → `parcial` → `pagada`; `anulada` por nota de crédito total sin pagos |
| Pago            | `pendiente` → `en_verificacion` → `aprobado`/`rechazado` (otra persona)                      |
| Asiento         | `borrador` → `contabilizado` → `revertido` (otro asiento)                                    |
| Período         | `abierto` → `en_cierre` → `cerrado`                                                          |
| Orden de compra | `borrador` → `aprobada` → `recibida` → `cerrada`                                             |

### 23.4 Asientos automáticos (reglas `posting_rules` configurables)

| Hecho                         | Debe                         | Haber                 |
| ----------------------------- | ---------------------------- | --------------------- |
| Factura emitida               | Cuentas por cobrar           | Ingresos por servicio |
| Pago de cliente aprobado      | Banco                        | Cuentas por cobrar    |
| Comisión de la plataforma     | Cuentas por cobrar prestador | Ingresos por comisión |
| Factura de proveedor aprobada | Gasto o inventario propio    | Cuentas por pagar     |
| Pago a proveedor              | Cuentas por pagar            | Banco                 |
| Nota de crédito               | Ingresos por servicio        | Cuentas por cobrar    |

Si falta una regla, el asiento queda en borrador en una bandeja y no se pierde («Aplicar regla contable»). **La mercancía en custodia no entra en el balance**: no pertenece al AGD; su valor declarado se controla en cuentas de orden.

### 23.5 Garantías

Un asiento contabilizado cuadra; un cargo no está en dos facturas vivas; una referencia de pago no se repite por banco y prestador (sin distinguir mayúsculas): 409 `DUPLICATE_REFERENCE` (Q08). Un pago aprobado **no** cambia custodia, aduana ni liberación.

### 23.6 E5b: compras, pagos a terceros y presupuesto

Límites de aprobación por rol, moneda y operación (sin límite, se bloquea); requisición con justificación y centro de costo; orden aprobada por otra persona; recepciones con `AGD-ERP-DOC-INF-005`; factura del proveedor contrastada con lo recibido (`AGD-ERP-DOC-INF-006`); pagos parciales que reservan saldo, autorizados por otra persona con MFA de menos de 15 minutos y registrados con `AGD-ERP-DOC-INF-009`; presupuesto propuesto por contabilidad y aprobado por gerencia, con desviación por centro, cuenta, moneda y fechas. Pendiente de validar contra AGD-ERP-EBOOK-001.

### 23.7 Conciliación bancaria

CSV de hasta 500 movimientos con encabezado `fecha;referencia;importe`, fechas AAAA-MM-DD y punto decimal; vista previa, propuesta de coincidencias y confirmación humana; toda diferencia exige motivo. El cierre del período comprueba borradores y conciliaciones pendientes.

**Historias:** CU-026 a CU-028, CU-106, P-ERP-01 a P-ERP-09. Fuera del piloto: activos fijos, nómina y proyectos.

## 24. Terminal portuaria (TOS)

**Módulo** `tos` · **Esquema** `tos` (25 tablas) · **Etapa** E6 · **Pantallas** `/app/tos/plan`, `/app/tos/patio`, `/app/tos/gate`, `/app/transporte`, `/app/transferencias`

### 24.1 Límite

Planifica y registra buques, muelles, equipos, patio y puertas, y entrega contenedores al AGD con una transferencia conciliada. La naviera anuncia la escala y entrega sus listas dentro de la plataforma. No hay conexión con básculas, grúas ni lectores; BAPLIE es solo referencia. Refrigerados fuera del MVP. Solo opera en recintos terminal con habilitación vigente.

### 24.2 Proceso y estados

```mermaid
flowchart LR
  E[Escala anunciada] --> M[Plan de atraque]
  M --> T[Equipos y trabajos]
  T --> D[Descarga]
  D --> P[Posición en patio]
  P --> C[Cita de camión]
  C --> I[Gate-in]
  I --> R{Restricciones}
  R -->|libre| O[Pesaje, EIR y gate-out]
  R -->|bloqueado| P
  O --> X[Transferencia al AGD]
  X --> N[Recepción y conciliación]
```

| Entidad       | Ciclo                                                                            |
| ------------- | -------------------------------------------------------------------------------- |
| Escala        | `anunciada` → `planificada` → `atracada` → `operando` → `finalizada` → `zarpada` |
| Trabajo       | `programado` → `en_curso` → `terminado`                                          |
| Contenedor    | `anunciado` → `a_bordo` → `en_patio` → `en_transferencia` → `entregado`          |
| Cita          | `solicitada` → `confirmada` → `atendida`; o `vencida`, `cancelada`               |
| Transferencia | `preparada` → `en_transito` → `recibida` → `conciliada` o `con_discrepancia`     |

### 24.3 Reglas

1. Número de contenedor validado con el dígito de control **ISO 6346** (en `domain/`). El piloto admite longitudes 2, 4 y L (1, 2 y 2,25 TEU).
2. Un buque cabe en un muelle si eslora y calado no superan los del muelle.
3. No se coloca en nivel 2 sin apoyo, ni se retira una base con carga encima (se registra una remoción).
4. **Una cita reserva turno; no autoriza la salida.** Con cupo 1, dos solicitudes simultáneas confirman una.
5. El gate-out comprueba cita, conductor, placa, precinto, retenciones y EIR en una transacción.
6. TEU mide capacidad; nunca se suma con bultos ni con contenedores.
7. Un precinto distinto al recibir abre una discrepancia aunque la cantidad coincida.
8. Restricciones `exclude`: dos buques no comparten muelle, dos contenedores no comparten posición, un operador no está en dos trabajos a la vez.
9. Cambiar ETA o ETD invalida propuestas y aprobaciones, cancela trabajos programados y avisa (`tos.call.rescheduled`).
10. Cada inspección de equipo exige `AGD-TOS-DOC-INF-010`; las credenciales de operador `AGD-LMS-DOC-INF-014` (o competencia LMS desde E7).
11. Pesaje con bruto y tara en kg en báscula con inspección vigente; EIR con precinto, condición, daños y representante.
12. Retención de visita: quien retiene no levanta; bloquea salida por puerta y embarque.

### 24.4 Transferencia terminal → AGD

Al terminar la descarga, la terminal envía el COARRI a la naviera. Al completar un retiro, la puerta emite el CODECO. La transferencia, el acta y su PDF conservan ambas referencias, junto con la comparación entre el precinto informado y el observado.

1. La terminal prepara la transferencia y registra la salida (exige cruce de retiro con el mismo transportista, visita y precinto).
2. `tos.transfer.departed` prepara o vincula la orden de ingreso en el AGD.
3. El AGD recibe, cuenta y captura el precinto observado.
4. Coinciden cantidad y precinto: `conciliada`; si no: `con_discrepancia`, responsable `por_determinar`.

**La responsabilidad de custodia cambia con la firma del acta de recepción, no con el gate-out.**

**Historias:** CU-049 a CU-055, P-TOS-01 a P-TOS-04.

## 25. Formación y competencias (LMS)

**Módulo** `lms` · **Esquema** `lms` (17 tablas) · **Etapa** E7 · **Pantallas** `/cursos`, `/cursos/[slug]`, `/constancias`, `/constancias/[code]`, `/app/aprendizaje`, `/app/instructor`, `/app/academia`, pestaña de competencias en `/app/organizacion`

### 25.1 Dos funciones

1. Vender y dictar cursos a través del marketplace.
2. **Controlar que solo personal competente ejecute tareas críticas.**

Una constancia acredita formación interna; no es licencia ni autorización legal. SCORM queda fuera.

### 25.2 Proceso y estados

```mermaid
flowchart LR
  C[Curso versionado] --> P[Revisión y publicación]
  P --> M[Matrícula en cohorte]
  M --> L[Lecciones y progreso]
  L --> T[Evaluación teórica]
  T --> R[Evaluación práctica con rúbrica]
  R --> K[Constancia PDF con QR]
  K --> Q[Competencia vigente]
  Q --> V[Vencimiento y recertificación]
  Q -->|revocada o vencida| B[Bloquea tareas críticas]
```

| Entidad          | Ciclo                                                  |
| ---------------- | ------------------------------------------------------ |
| Versión de curso | `borrador` → `en_revision` → `publicada` → `retirada`  |
| Matrícula        | `solicitada` → `activa` → `completada` o `no_aprobada` |
| Intento          | `en_curso` → `enviado` → `calificado`                  |
| Constancia       | `vigente` → `vencida` o `revocada`                     |
| Competencia      | `vigente` → `por_vencer` → `vencida`; o `revocada`     |

### 25.3 Reglas clave

- El alumno conserva la versión del curso en la que se matriculó; publicar la v2 no la cambia.
- Matricular reserva el cupo y fija la versión en la misma transacción (`lms.reserve_course`); con un cupo libre, dos solicitudes simultáneas matriculan a una.
- Compra de plazas desde la ficha pública: `market.order.confirmed` crea la solicitud; cancelar el subpedido libera la plaza (`lms.cancel_course_order`).
- Progreso: última lección, avance máximo, posición de video y tiempo visible.
- Evaluación: dos intentos y 60 minutos por defecto, por parte; el servidor fija el plazo y guarda una copia privada de preguntas y claves (`snapshot`); **la clave nunca llega al navegador**; preguntas cerradas por coincidencia exacta; abiertas y prácticas las califica una persona (nunca a sí misma); la práctica exige evidencia `AGD-LMS-DOC-INF-013`.
- **La teoría no compensa la práctica**: cada parte alcanza por separado la nota mínima.
- Constancia: un PDF por matrícula con QR a `/constancias/[code]`; la consulta pública muestra iniciales y estado sin entregar el archivo (`lms.verify_certificate`). Revocar propaga a las competencias.
- Matriz de puestos: puesto → códigos de competencia → miembros, con brechas y aviso de vencimiento a 30 días.

### 25.4 Cómo bloquea una tarea crítica

1. La organización registra un requisito: el permiso X exige la competencia Y desde la fecha Z (`enforced_from`, para anunciar antes de aplicar).
2. Al ejecutar el comando, el módulo llama a `lms.assertCompetency(userId, permissionCode)`.
3. Sin registro vigente: 422 `COMPETENCY_REQUIRED` con el código faltante.

| Permiso             | Momento de comprobación                            |
| ------------------- | -------------------------------------------------- |
| `tos.job.manage`    | Asignar operador, descargar, cargar o cerrar turno |
| `tos.cargo.operate` | Descargar, cargar o cerrar turno                   |
| `tos.yard.operate`  | Ubicar en patio                                    |

No existe excepción de emergencia: se asigna a otra persona competente. El catálogo inicial de las fuentes (9 rutas, 24 cursos) se importa como borrador para revisión de una academia.

**Historias:** CU-075 a CU-080, CU-113, P-LMS-01 a P-LMS-03.

---

# Parte V · Inteligencia operativa

## 26. Paneles, reportes, conciliaciones, informe del piloto y lago de datos

**Módulo** `audit-support` (nivel 0) · **Esquema** `ops` · **Pantallas** `/app/paneles`, `/app/overview`, `/app/conciliaciones`, `/app/piloto`, bitácora en `/app/agd/auditoria`

`audit-support` no consulta a los demás módulos: cada uno le **registra** al arrancar sus definiciones de panel (`dashboard.ts`), de comparación nocturna (`comparisons.ts`) y de métricas del piloto (`pilot.ts`), igual que hace con `EligibilityCheck`. `audit-support` las ejecuta, guarda el resultado y controla permisos.

| Necesidad                           | Solución                   | Datos                            |
| ----------------------------------- | -------------------------- | -------------------------------- |
| «¿Qué hago ahora?»                  | Panel por rol              | Operativos, al momento           |
| «Necesito un informe que no cambie» | Reporte con fecha de corte | Copia fijada y con hash          |
| «Analizar tendencias y calidad»     | Lago de datos              | Copias aprobadas (no construido) |

### 26.1 Los diez paneles compartidos (`GET /v1/dashboards/{code}`)

Cada panel responde en este orden: **qué está bloqueado, qué vence, qué debo aprobar y cómo va la operación** (grupos «Bloqueos y alertas», «Agenda y vencimientos», «Por revisar o aprobar», «Estado de la operación»). Se calcula en una transacción de lectura repetible, indica la hora de los datos en Caracas, se actualiza cada minuto y cada cifra abre la lista que la compone. Sin denominador se muestra «Sin muestra».

| Panel           | Indicadores                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------ |
| Cliente         | Pedidos en curso, saldo por moneda; con permisos de depositante, custodia y documentos faltantes |
| Gerencia AGD    | Discrepancias abiertas, cargos sin facturar, ocupación, recepciones, permanencia media           |
| Operaciones AGD | Ingresos de hoy, capacidad libre a seis días, servicios pendientes de aceptación                 |
| Supervisor WMS  | Antigüedad de cuarentenas, ocupación por zona, coincidencia WMS–custodia por lote                |
| Aduana          | Requisitos críticos, retenciones, vencimientos y expedientes por fase                            |
| Despacho        | Motivos de bloqueo de la última ronda, salidas por estado, horas medias hasta entrega            |
| Finanzas        | Comprobantes, antigüedad de saldos, facturación neta y cobros aprobados por moneda               |
| Terminal TOS    | Rechazos, citas, escalas, ocupación en patio y capacidad en TEU                                  |
| Formación       | Brechas por puesto, vencimientos a 30 días y aprobaciones                                        |
| Tecnología      | Eventos y trabajos fallidos, retraso de pendientes y espacio libre del volumen documental        |

### 26.2 Reportes con fecha de corte

1. Se guardan definición, versión, parámetros y `cutoff_at` (fin del período en Caracas o el momento de la solicitud).
2. La API responde **202**; el worker procesa `ops.report.requested` en `REPEATABLE READ` con el contexto del solicitante, así que el aislamiento también aplica.
3. PDF, CSV y XLSX con las mismas filas; SHA-256 del informe (alcance, versión, parámetros, columnas y datos) y de cada archivo, verificado al descargar.
4. Celdas que empiezan por `=`, `+`, `-` o `@` se escapan (anti inyección de fórmulas).
5. Límite de 10.000 filas sin truncar; caducan a los 30 días. **Repetir el mismo corte produce el mismo hash** aunque haya operaciones posteriores (CU-118).

### 26.3 Conciliaciones nocturnas (02:10)

| Comparación       | Criterio                                                                 |
| ----------------- | ------------------------------------------------------------------------ |
| WMS y AGD         | Cantidad por lote y unidad frente al saldo en custodia                   |
| TOS y AGD         | Bultos y precinto previstos frente al acta de recepción                  |
| AGD y ERP         | Estado facturado, importe, moneda y subpedido frente a facturas vigentes |
| Marketplace y ERP | Aceptación, cantidad, importe y moneda de ejecuciones facturadas         |
| Fiscal y ERP      | Presencia, base e impuesto de facturas y notas en los libros             |
| Bitácora          | Tramos con sello inconsistente (organización de plataforma)              |

Explicar una diferencia (`ops.reconcile.manage`) exige de 3 a 1.500 caracteres y no modifica saldos. Una diferencia repetida deja una sola entrada; si deja de detectarse pasa a corregida.

### 26.4 Informe del piloto (`/app/piloto`)

Operaciones o gerencia propone un período futuro, recintos y versiones de requisitos y hechos; **jurídico confirma** el alcance antes del inicio. Al cierre se capturan los datos una sola vez; operaciones coteja con el conteo físico; al emitir se fija un JSON con SHA-256 y operaciones y jurídico registran por separado su aceptación o rechazo ligados a esa huella (`ops.pilot_decisions`, `ops.guard_pilot`).

| Indicador                        | Fórmula                                               |    Meta |
| -------------------------------- | ----------------------------------------------------- | ------: |
| Cobertura documental             | Requisitos con documento / requisitos exigidos        |  ≥ 95 % |
| Cobertura de críticos            | Igual, solo críticos                                  |   100 % |
| Conformidad documental           | Requisitos conformes / exigidos                       | Se mide |
| Trazabilidad                     | Hechos con evento, autor y documento / hechos totales |  ≥ 95 % |
| Discrepancias detectadas         | Detectadas por el sistema / reales                    |  ≥ 95 % |
| Falsos positivos                 | Alertas sin causa / alertas totales                   |   ≤ 5 % |
| Liberaciones críticas erróneas   | Entregas sin las ocho condiciones                     |       0 |
| Diferencias físicas sin explicar | Conteo − kardex, sin ajuste ni discrepancia           |       0 |

### 26.5 Lago de datos (diseñado, no construido)

Capas **Cuarentena → Bronze → Silver → Gold** en Parquet por fecha, consultables con DuckDB, con usuario `agd_lake` de solo lectura sobre vistas aprobadas y seudonimización antes de Silver. **El lago nunca escribe en la base operativa.** Se construirá cuando el cliente formule una pregunta que los reportes no respondan o exista un volumen real de históricos. No hay ruta `POST /v1/lake/batches/{id}/approve` todavía.

---

# Parte VI · Experiencia de usuario

## 27. Portal público

Grupo de rutas `app/(publico)/` con layout propio (cabecera con `AgdLogo`, pie con ayuda, cursos, verificación de constancias y estado del sistema).

| Ruta                                  | Contenido                                                                                                                                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/`                                   | Portada «Del pedido a la entrega, todos tus equipos conectados»: imagen de terminal, buscador destacado, servicios recientes, recorrido de la operación, directorio de módulos y de los 35 perfiles, accesos a «Abrir mi espacio» y «Explorar paneles» |
| `/buscar`                             | Catálogo con filtros en la dirección (texto con y sin acentos, categoría, recinto, precio, valoración) y **mapa de Puerto Cabello** (Leaflet + OpenStreetMap) con las empresas de servicios del puerto, al estilo de un directorio tipo Yelp/Airbnb    |
| `/categorias/[slug]`                  | Resultados de una categoría                                                                                                                                                                                                                            |
| `/servicios/[slug]`                   | Ficha: descripción, base de cobro, moneda y vigencia, requisitos, calculadora, reseñas, RFQ y agregar al carrito                                                                                                                                       |
| `/agd/[slug]`                         | Perfil público del prestador: servicios, habilitaciones verificadas, cobertura y valoración. Nunca expone RIF, expedientes ni contactos personales                                                                                                     |
| `/carrito`                            | Agrupado por prestador y separado por moneda; señala cambios de precio                                                                                                                                                                                 |
| `/ayuda`, `/ayuda/[slug]`             | Centro de ayuda con artículos publicados, búsqueda por texto y etapa                                                                                                                                                                                   |
| `/cursos`, `/cursos/[slug]`           | Catálogo de formación: programa, requisitos, modalidad, fechas, cupos e instructor (sin contenido privado)                                                                                                                                             |
| `/constancias`, `/constancias/[code]` | Verificación pública de constancias por código o QR (iniciales y estado)                                                                                                                                                                               |
| `/registro`                           | Alta en tres pasos: cuenta, empresa y comprobante RIF                                                                                                                                                                                                  |
| `/conectarse`                         | Acceso, segundo factor y solicitud de recuperación, en un marco visual de marca (`AccessFrame`)                                                                                                                                                        |

**Directorio portuario.** `components/market/puerto-cabello-directory.ts` define el centro del puerto (10.4783, −68.0083) y las empresas con nombre, tipo (terminal de contenedores, terminal portuario, aduana y logística, agencia aduanal, transporte y logística), dirección, coordenadas cuando se conocen y la **URL de la fuente pública** de cada dato. Los datos del directorio son públicos; no se publican como clientes de la plataforma.

**Imágenes de portada.** `public/portada/` contiene diez ilustraciones (`hero`, `port`, `terminal`, `warehouse`, `customs`, `finance`, `office`, `scanner`, `training`, `truck`), además de `terminal-logistica.webp`. Son ilustrativas, no fotos de instalaciones reales.

## 28. Espacio de trabajo y paneles por rol

### 28.1 Estructura

| Pieza                                                                                           | Función                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `proxy.ts`                                                                                      | Sin cookie `agd_session`, redirige `/app/*` a `/conectarse?volver=...`                                                                                                  |
| `components/shell/workspace.tsx`                                                                | Barra lateral por secciones (General, Operación, Módulos, Gestión), selector de organización y recinto, avisos, cierre de sesión, efecto de brillo que sigue al puntero |
| `components/shell/role-board.tsx`                                                               | Tablero del perfil: encabezado con código PR y recinto, KPIs animados, distribución por estado, tabla con búsqueda y filtro de prioridad, accesos del rol               |
| `components/shell/role-data.ts`                                                                 | Fuente de datos y acciones de cada panel                                                                                                                                |
| `components/shell/role-focus.ts`                                                                | Estados incluidos en el filtro de prioridad de cada perfil                                                                                                              |
| `components/shell/module-title.tsx`, `module-icons.ts`                                          | Título e icono uniforme de cada módulo                                                                                                                                  |
| `components/shell/distribution.tsx`, `buyer-insights.tsx`, `incident-desk.tsx`, `cargo-art.tsx` | Gráficos de distribución, analítica del comprador, mesa de incidentes y arte de carga                                                                                   |
| `components/portal/*`                                                                           | `AccessFrame`, directorio de módulos y de roles, recorrido de la operación, revelado al desplazarse                                                                     |
| `packages/contracts/src/identity/role-homes.ts`                                                 | Catálogo oficial de la ruta de inicio de cada rol                                                                                                                       |

**Mis roles** muestra las membresías de la organización y el recinto activos; seleccionar un perfil cambia la vista, nunca asigna un rol. La autorización de cada consulta y operación sigue dependiendo de los permisos que devuelve la API.

### 28.2 Lectura y operación de un tablero

- El **botón de prioridad** filtra los registros que cumplen la condición del perfil (p. ej. «Salidas bloqueadas» para despacho).
- Las barras agrupan por estado; la búsqueda se combina con el filtro; **Limpiar filtros** restablece.
- **Actualizar panel** vuelve a consultar; el panel se refresca cada minuto mientras está activo.
- Las consultas paginadas muestran la primera página y avisan si hay más; la tabla agrupa de cinco en cinco; los recuentos se limitan a la muestra.
- Debajo del tablero, los formularios del módulo con sus validaciones, permisos y controles de estado.

### 28.3 Matriz de trabajo de los 35 perfiles

| Perfil | Ruta                        | Filtro de prioridad         | Trabajo principal                                                          |
| ------ | --------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| PR-001 | `/app/compras`              | Pedidos en curso            | Cotiza, confirma pedidos y revisa la ejecución de cada prestador           |
| PR-002 | `/app/depositos`            | Contratos vigentes          | Contratos, ingresos, mercancía, cargos y solicitud de salida               |
| PR-003 | `/app/ventas`               | Requieren corrección        | Publica servicios, define tarifas, responde RFQ                            |
| PR-004 | `/app/transporte`           | Citas por atender           | Reserva ventanas y revisa viajes                                           |
| PR-005 | `/app/aduanas`              | Expedientes observados      | Expedientes por mandato y evidencias                                       |
| PR-006 | `/app/logistica`            | Por ejecutar                | Compara propuestas y coordina pedidos con cada prestador                   |
| PR-007 | `/app/garantias`            | Prendas vigentes            | Importes, vencimientos y estado de sus prendas                             |
| PR-008 | `/app/aprendizaje`          | Cursos por completar        | Lecciones, evaluaciones y constancias                                      |
| PR-009 | `/app/instructor`           | Versiones en preparación    | Contenido, banco de preguntas y calificaciones                             |
| PR-010 | `/app/academia`             | Solicitudes de matrícula    | Revisión, publicación, cohortes y avance                                   |
| PR-011 | `/app/agd/gerencia`         | Recintos por habilitar      | Ocupación y capacidad; aprueba contratos y autoriza salidas                |
| PR-012 | `/app/agd/operaciones`      | Por autorizar               | Ingresos del recinto y discrepancias                                       |
| PR-013 | `/app/agd/recepcion`        | Esperando recepción         | Llegadas, daños y confirmación física                                      |
| PR-014 | `/app/agd/custodia`         | Lotes con reserva           | Lotes, saldos e inspecciones                                               |
| PR-015 | `/app/agd/titulos`          | Certificados en preparación | Certificados y prendas contra saldos                                       |
| PR-016 | `/app/agd/juridico`         | Pendientes de revisión      | Contratos, mandatos, evidencias, retenciones, justificaciones y dictámenes |
| PR-017 | `/app/agd/comercial`        | Contratos por completar     | Convierte pedidos en contratos                                             |
| PR-018 | `/app/agd/finanzas`         | Facturas con saldo          | Cargos, facturas, cobros y comprobantes                                    |
| PR-019 | `/app/agd/despacho`         | Salidas bloqueadas          | Ocho condiciones, preparación y entrega                                    |
| PR-020 | `/app/agd/gate`             | Pases retenidos             | Contrasta pase, vehículo y conductor; registra la salida                   |
| PR-021 | `/app/agd/auditoria`        | Errores y denegaciones      | Reconstruye operaciones desde la bitácora                                  |
| PR-022 | `/app/agd/hse`              | Sin resolver                | Riesgos HSE, inspecciones y medidas correctivas                            |
| PR-023 | `/app/tos/plan`             | Escalas por planificar      | Escalas, muelles, equipos y plan de atraque                                |
| PR-024 | `/app/tos/patio`            | Trabajos en curso           | Descarga, ubicación y movimientos                                          |
| PR-025 | `/app/tos/gate`             | Citas confirmadas           | Citas, pesajes, EIR, entradas y salidas                                    |
| PR-026 | `/app/wms/supervisor`       | Unidades en cuarentena      | Distribución del almacén y estado del inventario                           |
| PR-027 | `/app/wms/operacion`        | Pendientes de ubicación     | Conteo ciego y ubicación por LPN                                           |
| PR-028 | `/app/aduanas/coordinacion` | Expedientes en trámite      | Revisión de expedientes, retenciones y evidencias fiscales                 |
| PR-029 | `/app/erp/contabilidad`     | Asientos en borrador        | Cuentas, asientos, conciliación bancaria y cierre                          |
| PR-030 | `/app/organizacion`         | Membresías activas          | Miembros, roles, recintos, habilitaciones, concesiones y competencias      |
| PR-031 | `/app/moderacion`           | En moderación               | Publicaciones, reseñas y disputas                                          |
| PR-032 | `/app/soporte`              | Solicitudes sin cerrar      | Prioriza, asigna y responde tickets                                        |
| PR-033 | `/app/ti`                   | Fallos por revisar          | Eventos y trabajos fallidos, sellos y copias                               |
| PR-034 | `/app/administracion`       | Cuentas por activar         | Verifica organizaciones, activa cuentas, recuperaciones y catálogos        |
| PR-035 | `/app/revision-documental`  | Pendientes de dictamen      | Visor del documento y dictamen aprobar/observar                            |

Rutas comunes a todos: `/app`, `/app/overview`, `/app/paneles`, `/app/notificaciones`, `/app/documentos`, `/app/favoritos`, `/app/soporte`, `/app/configuracion`. Rutas de apoyo: `/app/agd/reservas`, `/app/agd/conciliacion`, `/app/conciliaciones`, `/app/transferencias`, `/app/incidentes`, `/app/piloto`, `/app/erp`, `/app/erp/abastecimiento`, `/app/ventas/cotizaciones`, `/app/ventas/pedidos`, `/app/carrito`, `/app/perfiles/[code]`, `/app/soporte/articulos`, `/app/wms/recepciones/[id]/etiquetas`.

### 28.4 Lenguaje visual

| Elemento            | Detalle                                                                                                                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Marca               | `components/brand/agd-logo.tsx` (`AgdMark`, `AgdLogo`) y `app/icon.svg`; azul `#083D91` como variable de tema hasta resolver D6                                                                                                                                                        |
| Biblioteca          | `@repo/ui`: shadcn/ui (`button`, `card`) + **Magic UI** (`BlurFade`, `BorderBeam`, `DotPattern`, `MagicCard`, `Marquee`, `NumberTicker`, `ShimmerButton`, `AnimatedShinyText`) + **Aceternity UI** (`BackgroundBeams`, `BentoGrid`, `CardHoverEffect`, `Spotlight`) + iconos de portal |
| Acceso              | `AccessFrame`: haces de fondo en colores de marca, borde animado, foco de luz, patrón de puntos y marquesina de módulos; botón de acceso brillante                                                                                                                                     |
| Capa común          | `@layer components` en `globals.css` aplica el mismo nivel visual a todas las secciones de módulo; 43 títulos de módulo unificados                                                                                                                                                     |
| Tipografía          | Geist                                                                                                                                                                                                                                                                                  |
| Accesibilidad       | Funciona a 360 px y con teclado (criterio de terminado de cada historia); las condiciones de liberación se muestran con icono y texto, no solo color; prueba e2e `accesibilidad.spec.ts`                                                                                               |
| Marcas obligatorias | «NO OFICIAL» en aduana y fiscal; «SIMULACIÓN — NO OFICIAL» en liquidaciones; aviso de validez jurídica en títulos                                                                                                                                                                      |

---

# Parte VII · Calidad y operación

## 29. Estrategia de pruebas e integración continua

### 29.1 Capas

| Capa                    | Herramienta                                  | Qué cubre                                                                                                     |
| ----------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Dominio puro            | Vitest                                       | Tarifas, ocho condiciones (256 combinaciones), ISO 6346, contabilidad                                         |
| Integración             | Vitest + Testcontainers (PostgreSQL 18 real) | 32 archivos de prueba en `apps/api/test`                                                                      |
| Límites de arquitectura | dependency-cruiser + fixtures                | Ciclos, interior de otro módulo, plataforma importando módulos, nivel incorrecto, dominio con infraestructura |
| Navegador               | Playwright (Chromium)                        | 14 especificaciones en `apps/web/e2e` con base desechable, ClamAV local, API 4400 y web 3300                  |
| Carga                   | Vitest en modo `load` y `delivery-load`      | Consultas, movimientos, cargas de 2 MB y entrega concurrente                                                  |

### 29.2 Suites de integración de la API

| Carpeta        | Archivos                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `platform/`    | `audit-seals`, `bootstrap-admin`, `command-runner`, `config`, `health`, `limits`, `migrate`, `outbox`, `problem`, `rls`, `schema-drift`, `tenant-http`, `zod-pipe` |
| `security/`    | `cross-tenant` (cada recurso pedido desde una empresa ajena)                                                                                                       |
| `identity/`    | `auth`, `mfa`, `organizations`, `session`                                                                                                                          |
| `documents/`   | `documents`, `recovery`                                                                                                                                            |
| `marketplace/` | `catalog`, `purchasing`                                                                                                                                            |
| `deposit/`     | `inbound-setup`, `reception` (recorrido integrado de custodia, aduana, salida, facturación, terminal y formación), `release` (matriz de condiciones)               |
| `lms/`         | `courses`                                                                                                                                                          |
| `support/`     | `support`                                                                                                                                                          |
| `flows/`       | `organization-verification`, `pilot-metrics`, `recovery`, `report-files`                                                                                           |
| `load/`        | `workload` (+ `delivery.ts`, `fixture.ts`)                                                                                                                         |

`rls.test.ts` y `schema-drift.test.ts` hacen fallar la CI si una tabla nueva no tiene aislamiento o si el esquema se desvía de las migraciones.

### 29.3 Especificaciones de navegador

`accesibilidad`, `alta-empresa`, `deposit`, `equipo-documentos`, `health`, `home-panels`, `lms`, `marketplace`, `pilot`, `reconciliation`, `reports`, `role-boards` (una cuenta aislada por perfil y dispositivo, escritorio y móvil), `support` y `yard`.

### 29.4 Integración continua (`.github/workflows/ci.yml`)

1. **verify**: `pnpm install --frozen-lockfile` y `pnpm verify` (lint con cero advertencias, `check-deps`, pruebas, compilación, tipos y formato Prettier).
2. **e2e**: instala Chromium, copia `.env.example`, levanta PostgreSQL y ClamAV con `pnpm db:up` y ejecuta `turbo run test:e2e`.

### 29.5 Definición de terminado

Una historia está terminada cuando cumple su criterio con una prueba automática, tiene una prueba de acceso desde otra empresa, registra sus acciones en la bitácora y su pantalla funciona a 360 px y con teclado.

## 30. Entornos, semillas y demostración del flujo completo

### 30.1 Arranque desde cero

```powershell
Copy-Item .env.example .env
Copy-Item apps/api/.env.api.example apps/api/.env.api
Copy-Item apps/api/.env.worker.example apps/api/.env.worker
# generar MFA_ENCRYPTION_KEY (32 bytes base64) en .env.api
pnpm install --frozen-lockfile
pnpm db:up
pnpm --filter @repo/contracts build
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Cuentas iniciales: `pnpm --filter api cli create-platform-admin`, `create-market-moderator` y `create-support-agent` (contraseña temporal mostrada una vez; el primer acceso exige cambiarla).

### 30.2 Semillas

| Semilla                         | Contenido                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `db:seed`                       | 35 roles, 117 permisos, conflictos de roles y 144 tipos documentales (CSV de `apps/api/seeds`)                                                         |
| `db:demo` (`dev/seed-demo.mjs`) | Diez cuentas `demo.*` (cliente, gerencia, operaciones, wms, aduana, despacho, finanzas, terminal, formación, ti) con datos sintéticos para los paneles |
| `db:demo:workflow`              | Base aislada `agd_demo_<hex>` con el flujo integrado completo y **35 cuentas `flujo.*`**                                                               |

### 30.3 La demostración del flujo integrado

`pnpm --filter api db:demo:workflow` ejecuta Vitest con `vitest.demo.config.ts`:

1. `dev/workflow-setup.ts` (globalSetup) crea una base nueva `agd_demo_<hex>`, la migra y la siembra.
2. `test/deposit/reception.test.ts` se ejecuta en **modo demostración** (`inject("workflowDemo")`): recorre pedido, contrato, transferencia de terminal, recepción con diferencias, custodia, mandato, expediente, retenciones, ocho condiciones, entrega, puerta, facturación, cobro, comisión y formación.
3. `completeWorkflowDemo()` (`dev/workflow-data.ts`) crea las 35 cuentas `flujo.*`, bloquea los demás usuarios y escribe `var/demos/<base>/accesos.json` y `var/demos/latest.json`.

`pnpm --filter api dev:demo:workflow` (`dev/workflow-start.mjs`) sirve la última generación: API en 4100, worker y web en 3100. La base normal no se toca.

**Ajustes para que el ciclo quede completo en pantalla** (21 de diciembre de 2026):

- La prueba normal verifica revocación y vencimiento del mandato, y una reprobación jurídica; en modo demostración esos escenarios destructivos se omiten para que el **mandato siga vigente** y el agente aduanal vea sus expedientes.
- Se añade una **segunda entrega con pase pendiente**, para que la puerta AGD tenga un vehículo que validar, y tras levantar las retenciones jurídico **vuelve a aprobar** el expediente EXP-01.
- `completeWorkflowDemo()` extiende mandatos y contratos 180 días, crea un pedido del operador logístico (`ORD-OPL-001`, 180 USD) y deja un contenedor (`MSKU7319021`) en el patio de la terminal.
- En la base aislada se desactiva el segundo factor de todos los roles, para poder recorrer los 35 perfiles sin autenticador.

Estado resultante verificado: mandato vigente hasta junio de 2027; EXP-01 `aprobado`; EXP-DIF `observado` **a propósito** (diferencia real de 90 entre MBL y HBL); salidas: 2 entregadas, 1 revertida y 2 anuladas; pases: uno salido, uno emitido y pendiente, uno anulado; 35 de 35 perfiles entran a su panel sin errores.

**Video narrado del ciclo.** `var/videos/ciclo-completo-ecosistema-agd.mp4` (6 min 30 s, H.264 + AAC) recorre las diez estaciones y los 35 perfiles con subtítulo de etapa y paso. La narración se generó **sin conexión** con una voz sintética Piper en español de México, para no enviar textos del proyecto a servicios externos.

> **Importante.** Las credenciales de demostración viven en `var/` (ignorado por Git) y nunca deben publicarse. El segundo factor se desactivó en las bases locales `agd` y de demostración, pero el catálogo `apps/api/seeds/roles.csv` conserva los 18 roles con MFA: cualquier base nueva lo exige de nuevo.

## 31. Copias, continuidad y recuperación

| Objetivo       | Valor                                     |
| -------------- | ----------------------------------------- |
| RPO            | 15 minutos, también para archivos         |
| RTO            | 4 horas para operar; simulacro trimestral |
| Disponibilidad | 99,5 % mensual en horario operativo       |

- **Base:** archivado continuo de WAL (`archive_timeout` 300 s), copia física con manifiesto SHA-256 y `pg_verifybackup`; puntos de recuperación cada 10 minutos; alarma si el último punto supera 900 s.
- **Archivos:** como nunca cambian y su nombre es su hash, cada publicación crea la segunda copia en `FILES_BACKUP_DIR` **antes** de confirmar; si falta el original, el servicio lee la copia; un archivo local alterado sigue fallando la comprobación.
- **CLI `pnpm recovery`:** `up` (PostgreSQL con archivado), `base`, `point`, `status`, `drill` (restaura en un contenedor sin red y verifica todas las versiones documentales y actas PDF por hash; escribe `last-verified.json`) y `restore [ID]`.
- **Cron sugerido:** base diaria 01:00, punto cada 10 min, estado cada 5 min, simulacro trimestral.
- **Ensayo local del 17 de diciembre de 2026:** 32 migraciones, recuperación vía WAL y verificación en 12 s; la alteración de un archivo se detectó sin sustituir la evidencia; recuperación persistente en 9 s. No certifica el volumen anual ni el RTO del piloto.
- **Sin red en el puerto:** sin sistema no se entrega mercancía; llegadas y conteos se anotan en planilla numerada y se cargan después con su hora real.

## 32. Rendimiento y prueba de carga

**Supuestos de diseño (D11, por confirmar):** 200 usuarios simultáneos en 50 organizaciones; consultas p95 < 500 ms; comandos p95 < 1 s; entrega p95 < 2 s; 5.000 movimientos y 2.000 documentos (≈ 2 MB) por día, unos 1,4 TB al año.

### 32.1 Resultados locales (18 de diciembre de 2026, una sola máquina Windows con Docker Desktop y 8 CPU)

| Operación              | Solicitudes |  p95 medido |   Objetivo | Fallos |
| ---------------------- | ----------: | ----------: | ---------: | -----: |
| Consulta WMS           |       5.000 |  3.496,4 ms |   < 500 ms |     36 |
| Consulta de documentos |       2.000 |  3.814,6 ms |   < 500 ms |     39 |
| Ubicación de pallets   |       5.000 |  3.454,4 ms | < 1.000 ms |     33 |
| Carga documental       |       2.000 | 14.614,9 ms | < 1.000 ms |  1.971 |

| Entrega bajo carga          | Entregados | Errores                 | p95 entregas |
| --------------------------- | ---------: | ----------------------- | -----------: |
| `smoke`                     |     6 de 6 | 0                       |     647,7 ms |
| `design`, primera ejecución |   57 de 60 | 3 HTTP 500              |   4.099,7 ms |
| `design`, confirmación      |   54 de 60 | 3 HTTP 500 y 3 HTTP 409 |   4.761,7 ms |

**Lectura honesta:** el perfil corto pasa; el perfil de diseño **no cumple** los objetivos. La carga documental falló sobre todo por `ANTIVIRUS_UNAVAILABLE` (ClamAV saturado en la misma máquina). Incluso con errores, cada entrega conciliada produjo exactamente un acta, un pase, un movimiento, una reserva consumida y un consumo de levante, y el saldo físico coincidió con custodia: **la integridad se mantuvo; el rendimiento queda pendiente** de repetirse en la infraestructura del piloto.

---

# Parte VIII · Negocio y hoja de ruta

## 33. Etapas E0 a E8 y su estado

```mermaid
flowchart LR
  E0[E0 Base técnica] --> E1[E1 Identidad y documentos]
  E1 --> E2[E2 Marketplace]
  E2 --> E3[E3 Depósito y almacén]
  E3 --> E4[E4 Aduana, fiscal y liberación]
  E4 --> E5[E5 ERP y pagos]
  E3 --> E6[E6 Terminal]
  E1 --> E7[E7 Formación]
  E5 --> E8[E8 Reportes y piloto]
  E6 --> E8
  E7 --> E8
```

Orden elegido (opción A): E1 → E2 → E3 → E4, con identidad y documentos primero, aduana y fiscal antes que ERP y TOS (sin esas evidencias el AGD no puede liberar) y TOS al final (la llegada puede registrarse a mano mientras tanto).

| Etapa | Resultado                                                          | Código                                                           | Criterios de salida marcados en `docs/03-etapas.md`                     |
| ----- | ------------------------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| E0    | Proyecto que arranca, se prueba y rechaza código que rompa límites | Sí                                                               | 3 de 4 (falta: una persona nueva levanta el entorno solo con el README) |
| E1    | Registro, verificación, invitaciones y documentos con revisión     | Sí                                                               | 5 de 6 (falta: matriz de permisos validada por el cliente, D14)         |
| E2    | Encontrar, cotizar y confirmar con varios prestadores              | Sí                                                               | 4 de 4                                                                  |
| E3    | Recibir, ubicar, contar y responder por la mercancía               | Sí, con brechas WMS (cap. 17)                                    | 4 de 4                                                                  |
| E4    | Decidir y ejecutar salidas con evidencia completa                  | Sí                                                               | 8 de 8 (ensayo físico de puerta queda para el piloto)                   |
| E5    | Facturar, cobrar y contabilizar; compras y presupuesto             | Sí (E5a y piloto de E5b)                                         | 5 de 5                                                                  |
| E6    | Buques, patio, puertas y transferencia al AGD                      | Sí (E6.1 a E6.4)                                                 | 0 de 3 marcados                                                         |
| E7    | Solo personal competente en tareas críticas                        | Sí (E7.1 a E7.5)                                                 | 0 de 3 marcados                                                         |
| E8    | Piloto con operaciones reales y medidas acordadas                  | Reportes, paneles, conciliaciones, informe, recuperación y carga | 0 de 6 marcados                                                         |

En E6, E7 y E8 la funcionalidad está construida y probada en integración (el recorrido de `reception.test.ts` incluye transferencia de terminal y competencias), pero los criterios de salida del documento de etapas **no se han marcado como verificados**. E8 depende además del piloto real, de la prueba de carga en la infraestructura definitiva y del visto bueno jurídico.

## 34. Decisiones pendientes, validación jurídica y documentos faltantes

### 34.1 Decisiones

| N.º | Decisión                              | Recomendación                                                   | Mientras tanto                              |
| --- | ------------------------------------- | --------------------------------------------------------------- | ------------------------------------------- |
| D1  | Orden de etapas                       | A (marketplace primero) o B (depósito primero) según clientes   | Opción A                                    |
| D2  | Next.js o React sin framework         | Cerrada: Next.js                                                | —                                           |
| D3  | Acceso a datos                        | Cerrada: Drizzle + SQL                                          | —                                           |
| D4  | Versión de Node                       | Node 24 LTS                                                     | La terminal por defecto aún reporta Node 20 |
| D5  | Dónde se instalará                    | Servidor del cliente con segunda ubicación de copias            | Entorno local                               |
| D6  | Identidad visual                      | Elegir familia de color y entregar logotipo original            | Azul `#083D91` y logo AGD provisional       |
| D7  | ¿La deuda comercial impide la salida? | Veto comercial separado de F, por contrato                      | Desactivada                                 |
| D8  | ¿Cuentas para autoridades?            | No en el piloto; perfil PR-035 con autorización                 | Sin cuentas                                 |
| D9  | Monedas, tasas y redondeo             | Tasa manual con fecha, fuente y aprobación                      | Mitad hacia arriba por línea                |
| D10 | Validez de certificados y garantías   | Borrador hasta dictamen                                         | La base impide emitir sin dictamen          |
| D11 | Volúmenes y continuidad               | Confirmar usuarios, movimientos y documentos por día            | Supuestos del capítulo 32                   |
| D12 | Cómputo de días de almacenaje         | Elegir por contrato                                             | Calendario con entrada y salida             |
| D13 | ¿Quién recibe el dinero del cliente?  | Cobro directo de cada prestador; la plataforma factura comisión | Cobro directo                               |
| D14 | Matriz de permisos                    | Validar con responsables de cada área                           | Propuesta cargada desde CSV                 |
| D15 | PDF originales y Git                  | Guardarlos fuera de Git (uno ocupa 73 MB)                       | Sin confirmar en Git                        |

### 34.2 Validación jurídica

| N.º | Asunto                                                               | Afecta a              |
| --- | -------------------------------------------------------------------- | --------------------- |
| J1  | Plazos de manifiesto, DAI, DUA y canales                             | E4                    |
| J2  | Conservación de documentos 10 años y condiciones para eliminarlos    | E8                    |
| J3  | Códigos de recaudo de la DUA, tributos, retenciones y sanciones      | E4                    |
| J4  | Efecto legal de certificados de depósito y bonos de prenda           | E5                    |
| J5  | Datos personales: base legal, consentimiento, acceso y rectificación | Antes de datos reales |
| J6  | Valor probatorio de bitácora, acuses y aceptaciones                  | Piloto                |

### 34.3 Documentos que faltan

| Prioridad | Documento                        | Aporta                                                                    |
| --------: | -------------------------------- | ------------------------------------------------------------------------- |
|         1 | AGD-MKT-TD-001 R01               | Tesis rectora: 204 tablas conceptuales, 120 historias, permisos y pruebas |
|         2 | AGD-ERP-EBOOK-001                | Módulos, tablas y 41 ampliaciones del ERP                                 |
|         3 | AGD-GOB-TD-001                   | Gobernanza y ciclo aduanero completo                                      |
|         4 | AGD-LEV-EBOOK-001                | Plan de levantamiento y fichas documentales                               |
|         5 | AGD-DL-001 y AGD-DL-EBOOK-001    | Diseño del lago de datos                                                  |
|         6 | Manual de gobernanza y tesis R00 | Contexto original                                                         |
|         7 | AGD-CAT-INF-001                  | Catálogo de 289 infografías                                               |

La cifra de 204 tablas de esta implementación coincide con la de R01 por casualidad: la lista original no se entregó y no puede compararse.

### 34.4 Diferencias con las fuentes

Las láminas nombran 84 tablas y 80 conservan su nombre. Cambian: `agd.service_tariffs` (→ `market.price_lists`, `market.offers` y `agd.contract_rates`), `agd.authorizations` (→ `core.org_authorizations`), `customs.customs_catalog_versions` (→ `customs.catalog_versions`) y `customs.customs_valuation_scenarios` (→ versiones de declaración y `fiscal`). Contradicciones resueltas: PostgreSQL en vez de MySQL/Odoo; AGD = «Almacén General de Depósito»; sin cuentas de autoridades; solo registro documental aduanero; LMS = formación.

## 35. Estrategia comercial

El documento completo está en `docs/comercial/Estrategia de ventas del Ecosistema AGD.pdf` (11 páginas, tamaño carta), exportado del documento de trabajo en Claude. Sus secciones:

1. Resumen ejecutivo.
2. Cómo se opera hoy: papeles, hojas de cálculo y mensajes entre AGD, terminal, importador, agente, transportista y finanzas.
3. Propuesta de valor: una sola fuente de verdad entre pedido, carga, documento y pago; salidas decididas con ocho condiciones; evidencia con hash y bitácora sellada; aislamiento entre empresas.
4. Por qué cada actor debería mudarse: tabla actor por actor con su dolor actual y el beneficio concreto.
5. Antes y después: con las cifras del caso GOB-DEMO-001 y las metas de cobertura, trazabilidad y cero liberaciones erróneas.
6. Modelo de ingresos: comisión del 5 % sobre lo facturado por los prestadores (diseño D13, cobro directo); el resto de precios son propuestas por validar.
7. Entrada al mercado: cinco fases con criterios de paso.
8. Objeciones previstas y respuestas.
9. Plan de 90 días.
10. Supuestos por validar.

## 36. Riesgos y limitaciones conocidas

### 36.1 Brechas entre diseño e implementación

Resultado de contrastar automáticamente los comandos de `docs/dominios/` con las rutas reales:

| Área          | Diseñado y no implementado como ruta                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| AGD           | Renovación y terminación de contratos; órdenes de servicio adicional (solicitar, programar, ejecutar, aceptar) |
| Observaciones | `POST /v1/observations` (la tabla `ops.local_observations` existe)                                             |
| Aduana        | `GET custody-candidates` (cubierto por `cases/{id}/operations`)                                                |
| ERP           | Edición de cuentas contables (`PATCH /v1/erp/accounts/{id}`)                                                   |
| Lago          | Todo el lago de datos (diferido por diseño)                                                                    |

### 36.2 Riesgos

| Riesgo                                      | Probabilidad   | Impacto                    | Mitigación                                                                       |
| ------------------------------------------- | -------------- | -------------------------- | -------------------------------------------------------------------------------- |
| Faltan la tesis R01 y sus historias         | Cierta         | Alto                       | Historias propuestas `P-`, contrastar al recibirla                               |
| Reglas legales incorrectas                  | Alta           | Alto                       | Ningún plazo, tasa o sanción programado: datos con fuente y aprobación           |
| Confundir el sistema con uno oficial        | Media          | Alto                       | Marca fija «NO OFICIAL», sin logotipos de organismos                             |
| Rendimiento por debajo del objetivo         | Medida         | Alto                       | Repetir la carga en la infraestructura real; ClamAV dedicado; réplica de lectura |
| Cortes de red en el puerto                  | Alta           | Medio                      | Sin sistema no se entrega; planilla para llegadas                                |
| El personal no usa el sistema en el almacén | Media          | Alto                       | Validar recepción y despacho con operarios reales; completar brechas WMS         |
| Matriz de permisos sin validar              | Cierta         | Medio                      | D14 antes del piloto                                                             |
| Segundo factor desactivado en bases locales | Cierta (local) | Alto si llega a producción | El catálogo lo mantiene; nunca usar esas bases fuera de desarrollo               |
| Credenciales de demostración en disco       | Cierta (local) | Medio                      | `var/` ignorado por Git; no compartir                                            |

### 36.3 Lo que el sistema nunca hará (por diseño)

Transmitir a SIDUNEA o SENIAT, emitir levantes o facturas fiscales, mover dinero, emitir títulos sin dictamen y segunda persona, tratar un dato desconocido como cumplido, borrar un hecho de negocio o permitir que una misma persona registre y apruebe.

---

# Anexos

## Anexo A. Catálogo de endpoints de la API

Generado a partir de los 38 controladores de `apps/api/src`. Todas las rutas llevan el prefijo `/v1`. La columna **Permiso** indica el permiso que exige el decorador `@Requires`; `pública` significa que la ruta no exige sesión, y `sesión` que basta con una sesión válida (la comprobación fina se hace dentro del servicio).

**Total: 375 rutas** — POST 233, GET 119, PATCH 15, DELETE 4, PUT 4.

### A.1 Módulo `agd-core`

| Método | Ruta                                       | Permiso                   |
| ------ | ------------------------------------------ | ------------------------- |
| GET    | `/v1/agd/sites`                            | `agd.contract.read`       |
| POST   | `/v1/agd/sites`                            | `agd.site.manage`         |
| PATCH  | `/v1/agd/sites/:id`                        | `agd.site.manage`         |
| GET    | `/v1/agd/contract-sources`                 | `agd.contract.draft`      |
| GET    | `/v1/agd/contract-evidence`                | `agd.contract.draft`      |
| GET    | `/v1/agd/contracts`                        | `agd.contract.read`       |
| GET    | `/v1/agd/contracts/:id`                    | `agd.contract.read`       |
| POST   | `/v1/agd/contracts`                        | `agd.contract.draft`      |
| PATCH  | `/v1/agd/contracts/:id`                    | `agd.contract.draft`      |
| POST   | `/v1/agd/contracts/:id/submit`             | `agd.contract.draft`      |
| POST   | `/v1/agd/contracts/:id/approve`            | `agd.contract.approve`    |
| GET    | `/v1/agd/inbound-orders`                   | `agd.contract.read`       |
| GET    | `/v1/agd/inbound-orders/:id`               | `agd.contract.read`       |
| POST   | `/v1/agd/inbound-orders`                   | `agd.inbound.create`      |
| PATCH  | `/v1/agd/inbound-orders/:id`               | `agd.inbound.create`      |
| POST   | `/v1/agd/inbound-orders/:id/authorize`     | `agd.inbound.authorize`   |
| GET    | `/v1/agd/inspections`                      | `agd.custody.read`        |
| POST   | `/v1/agd/inspections`                      | `agd.inspection.create`   |
| GET    | `/v1/agd/custody-stock`                    | `agd.custody.read`        |
| GET    | `/v1/agd/custody-reservations`             | `agd.release.authorize`   |
| POST   | `/v1/agd/custody-reservations`             | `agd.release.authorize`   |
| POST   | `/v1/agd/custody-reservations/:id/release` | `agd.release.authorize`   |
| GET    | `/v1/agd/contracts/:id/charge-rates`       | `agd.contract.read`       |
| GET    | `/v1/agd/contracts/:id/charges`            | `agd.contract.read`       |
| POST   | `/v1/agd/charges/calculate`                | `agd.charge.manage`       |
| POST   | `/v1/agd/charges/:id/approve`              | `agd.charge.manage`       |
| GET    | `/v1/agd/inbound-orders/:id/follow-up`     | `agd.custody.read`        |
| GET    | `/v1/agd/discrepancy-evidence`             | `agd.discrepancy.resolve` |
| PATCH  | `/v1/agd/discrepancies/:id`                | `agd.discrepancy.resolve` |
| POST   | `/v1/agd/discrepancies/:id/resolve`        | `agd.discrepancy.resolve` |
| POST   | `/v1/agd/inbound-orders/:id/close`         | `agd.inbound.authorize`   |
| GET    | `/v1/agd/custody-reconciliation`           | `ops.reconcile.manage`    |
| GET    | `/v1/agd/reception-queue`                  | `agd.gate.operate`        |
| GET    | `/v1/agd/inbound-orders/:id/reception`     | `agd.custody.read`        |
| POST   | `/v1/agd/inbound-orders/:id/arrive`        | `agd.gate.operate`        |
| POST   | `/v1/agd/inbound-orders/:id/confirm`       | `agd.reception.confirm`   |
| PATCH  | `/v1/agd/inbound-orders/:id/signed-act`    | `agd.reception.confirm`   |
| GET    | `/v1/agd/reception-signatures`             | `agd.reception.confirm`   |
| GET    | `/v1/agd/inbound-orders/:id/reception/pdf` | `agd.custody.read`        |

### A.2 Módulo `agd-release`

| Método | Ruta                                   | Permiso                 |
| ------ | -------------------------------------- | ----------------------- |
| POST   | `/v1/agd/non-subject/declare`          | `customs.case.edit`     |
| POST   | `/v1/agd/non-subject/review`           | `customs.case.review`   |
| GET    | `/v1/agd/release-orders`               | `agd.release.read`      |
| GET    | `/v1/agd/gate-passes`                  | `agd.gate.operate`      |
| POST   | `/v1/agd/release-orders`               | `agd.release.request`   |
| POST   | `/v1/agd/release-orders/:id/evaluate`  | `agd.release.read`      |
| POST   | `/v1/agd/release-orders/:id/waivers`   | `agd.release.request`   |
| POST   | `/v1/agd/release-waivers/:id/approve`  | `agd.release.waive`     |
| POST   | `/v1/agd/release-orders/:id/authorize` | `agd.release.authorize` |
| POST   | `/v1/agd/release-orders/:id/prepare`   | `agd.dispatch.execute`  |
| POST   | `/v1/agd/release-orders/:id/deliver`   | `agd.dispatch.execute`  |
| POST   | `/v1/agd/gate-passes/:id/exit`         | `agd.gate.operate`      |
| POST   | `/v1/agd/release-orders/:id/revert`    | `agd.release.authorize` |
| POST   | `/v1/agd/release-orders/:id/cancel`    | `agd.release.request`   |

### A.3 Módulo `audit-support`

| Método | Ruta                                   | Permiso                |
| ------ | -------------------------------------- | ---------------------- |
| GET    | `/v1/dashboards/:code`                 | `sesión`               |
| GET    | `/v1/health`                           | `pública`              |
| GET    | `/v1/audit-events`                     | `ops.audit.read`       |
| GET    | `/v1/notifications`                    | `sesión`               |
| POST   | `/v1/notifications/:id/read`           | `sesión`               |
| GET    | `/v1/incidents`                        | `ops.incident.create`  |
| POST   | `/v1/incidents`                        | `ops.incident.create`  |
| PATCH  | `/v1/incidents/:id`                    | `ops.incident.manage`  |
| GET    | `/v1/platform/events`                  | `sesión`               |
| POST   | `/v1/platform/events/:id/retry`        | `sesión`               |
| GET    | `/v1/platform/jobs`                    | `sesión`               |
| POST   | `/v1/platform/jobs/:id/retry`          | `sesión`               |
| GET    | `/v1/platform/audit-seals`             | `sesión`               |
| GET    | `/v1/pilots`                           | `agd.custody.read`     |
| POST   | `/v1/pilots`                           | `agd.custody.read`     |
| GET    | `/v1/pilots/:id`                       | `agd.custody.read`     |
| POST   | `/v1/pilots/:id`                       | `agd.custody.read`     |
| GET    | `/v1/pilots/:id/report`                | `agd.custody.read`     |
| GET    | `/v1/reconciliation-items`             | `ops.reconcile.manage` |
| POST   | `/v1/reconciliation-items/:id/explain` | `ops.reconcile.manage` |
| POST   | `/v1/reports/runs`                     | `ops.audit.read`       |
| GET    | `/v1/reports/runs`                     | `ops.audit.read`       |
| GET    | `/v1/reports/exports/:id/content`      | `ops.audit.read`       |
| GET    | `/v1/support/tickets`                  | `sesión`               |
| GET    | `/v1/platform/support/tickets`         | `sesión`               |
| GET    | `/v1/platform/support/agents`          | `sesión`               |
| GET    | `/v1/support/tickets/:id`              | `sesión`               |
| POST   | `/v1/support/tickets`                  | `sesión`               |
| POST   | `/v1/support/tickets/:id/messages`     | `sesión`               |
| PATCH  | `/v1/support/tickets/:id`              | `sesión`               |
| GET    | `/v1/help-articles`                    | `pública`              |
| GET    | `/v1/help-articles/:slug`              | `pública`              |
| GET    | `/v1/platform/help-articles`           | `sesión`               |
| POST   | `/v1/help-articles`                    | `sesión`               |
| PATCH  | `/v1/help-articles/:slug`              | `sesión`               |

### A.4 Módulo `customs`

| Método | Ruta                                          | Permiso                   |
| ------ | --------------------------------------------- | ------------------------- |
| GET    | `/v1/customs/mandate-options`                 | `customs.mandate.create`  |
| GET    | `/v1/customs/cases`                           | `customs.case.read`       |
| POST   | `/v1/customs/mandates`                        | `customs.mandate.create`  |
| POST   | `/v1/customs/mandates/:id/review`             | `customs.mandate.review`  |
| POST   | `/v1/customs/cases`                           | `customs.case.create`     |
| POST   | `/v1/customs/cases/:id/bills-of-lading`       | `customs.case.edit`       |
| POST   | `/v1/customs/custody-dossiers`                | `customs.case.edit`       |
| POST   | `/v1/customs/custody-dossiers/:id/review`     | `customs.case.review`     |
| GET    | `/v1/customs/catalog`                         | `customs.case.read`       |
| GET    | `/v1/customs/cases/:id/operations`            | `customs.case.read`       |
| POST   | `/v1/customs/regimes`                         | `customs.catalog.manage`  |
| POST   | `/v1/customs/permit-requirements`             | `customs.catalog.manage`  |
| POST   | `/v1/customs/regimes/:id/approve`             | `customs.catalog.manage`  |
| POST   | `/v1/customs/permit-requirements/:id/approve` | `customs.catalog.manage`  |
| POST   | `/v1/customs/cases/:id/regime`                | `customs.case.edit`       |
| POST   | `/v1/customs/cases/:id/manifests`             | `customs.case.edit`       |
| POST   | `/v1/customs/cases/:id/master-bills`          | `customs.case.edit`       |
| POST   | `/v1/customs/cases/:id/attach-hbl`            | `customs.case.edit`       |
| POST   | `/v1/customs/cases/:id/declarations`          | `customs.case.edit`       |
| POST   | `/v1/customs/declarations/:id/submit`         | `customs.case.edit`       |
| POST   | `/v1/customs/declarations/:id/review`         | `customs.case.review`     |
| POST   | `/v1/customs/cases/:id/requirements`          | `customs.case.edit`       |
| POST   | `/v1/customs/requirements/:id/document`       | `customs.case.edit`       |
| POST   | `/v1/customs/requirements/:id/waiver`         | `customs.case.edit`       |
| POST   | `/v1/customs/requirements/:id/waiver/approve` | `customs.case.review`     |
| POST   | `/v1/customs/cases/:id/official-events`       | `customs.evidence.record` |
| POST   | `/v1/customs/official-events/:id/review`      | `customs.case.review`     |
| POST   | `/v1/customs/holds`                           | `customs.hold.place`      |
| POST   | `/v1/customs/holds/:id/lift`                  | `customs.hold.lift`       |
| POST   | `/v1/customs/discrepancies/:id/resolve`       | `customs.case.review`     |
| POST   | `/v1/customs/cases/:id/approve`               | `customs.case.review`     |

### A.5 Módulo `documents`

| Método | Ruta                                         | Permiso                   |
| ------ | -------------------------------------------- | ------------------------- |
| GET    | `/v1/org-authorizations`                     | `identity.recinto.manage` |
| POST   | `/v1/org-authorizations`                     | `identity.recinto.manage` |
| GET    | `/v1/platform/org-authorizations`            | `sesión`                  |
| POST   | `/v1/org-authorizations/:id/submit`          | `identity.recinto.manage` |
| POST   | `/v1/platform/org-authorizations/:id/review` | `sesión`                  |
| GET    | `/v1/access-grants`                          | `identity.grant.manage`   |
| POST   | `/v1/access-grants`                          | `identity.grant.manage`   |
| POST   | `/v1/access-grants/:id/revoke`               | `identity.grant.manage`   |
| POST   | `/v1/documents`                              | `docs.document.create`    |
| POST   | `/v1/documents/:id/versions`                 | `docs.document.create`    |
| GET    | `/v1/documents`                              | `docs.document.read`      |
| GET    | `/v1/documents/:id`                          | `docs.document.read`      |
| POST   | `/v1/documents/:id/links`                    | `docs.document.create`    |
| GET    | `/v1/document-versions/:id/content`          | `docs.document.read`      |
| POST   | `/v1/document-versions/:id/review`           | `docs.evidence.review`    |
| POST   | `/v1/document-versions/:id/revoke`           | `docs.evidence.review`    |
| GET    | `/v1/document-types`                         | `sesión`                  |
| PATCH  | `/v1/document-types/:code`                   | `sesión`                  |
| POST   | `/v1/organizations/current/submit`           | `identity.org.manage`     |
| GET    | `/v1/platform/organizations`                 | `sesión`                  |
| POST   | `/v1/platform/organizations/:id/review`      | `sesión`                  |
| POST   | `/v1/platform/organizations/:id/suspend`     | `sesión`                  |
| POST   | `/v1/platform/organizations/:id/reactivate`  | `sesión`                  |

### A.6 Módulo `erp-core`

| Método | Ruta                                      | Permiso                     |
| ------ | ----------------------------------------- | --------------------------- |
| GET    | `/v1/agd/title-workspace`                 | `sesión`                    |
| GET    | `/v1/market/finance-moderation`           | `sesión`                    |
| POST   | `/v1/fiscal/withholdings`                 | `sesión`                    |
| POST   | `/v1/fiscal/books`                        | `sesión`                    |
| POST   | `/v1/fiscal/books/:id/close`              | `sesión`                    |
| POST   | `/v1/fiscal/returns`                      | `sesión`                    |
| POST   | `/v1/agd/certificates`                    | `sesión`                    |
| POST   | `/v1/agd/certificates/:id/issue`          | `agd.title.approve`         |
| POST   | `/v1/agd/pledges`                         | `sesión`                    |
| POST   | `/v1/agd/pledges/:id/activate`            | `sesión`                    |
| POST   | `/v1/agd/pledges/:id/release`             | `sesión`                    |
| POST   | `/v1/market/seller-orders/:id/reviews`    | `market.review.create`      |
| POST   | `/v1/market/seller-orders/:id/disputes`   | `market.order.cancel`       |
| POST   | `/v1/market/disputes/:id/resolve`         | `sesión`                    |
| POST   | `/v1/market/reviews/:id/moderate`         | `sesión`                    |
| GET    | `/v1/erp/workspace`                       | `erp.account.manage`        |
| POST   | `/v1/erp/periods`                         | `sesión`                    |
| POST   | `/v1/erp/accounts`                        | `sesión`                    |
| POST   | `/v1/erp/cost-centers`                    | `sesión`                    |
| POST   | `/v1/erp/posting-rules`                   | `sesión`                    |
| POST   | `/v1/erp/bank-accounts`                   | `sesión`                    |
| POST   | `/v1/market/commission-rules`             | `sesión`                    |
| POST   | `/v1/market/seller-orders/:id/executions` | `market.execution.register` |
| POST   | `/v1/market/executions/:id/accept`        | `market.execution.accept`   |
| POST   | `/v1/erp/invoices/from-charges`           | `sesión`                    |
| POST   | `/v1/erp/invoices/from-executions`        | `erp.invoice.create`        |
| POST   | `/v1/erp/invoices/:id/issue`              | `sesión`                    |
| POST   | `/v1/erp/invoices/:id/credit-notes`       | `sesión`                    |
| POST   | `/v1/erp/invoices/:id/debit-notes`        | `sesión`                    |
| POST   | `/v1/erp/payment-evidence`                | `sesión`                    |
| POST   | `/v1/erp/payments/:id/review`             | `sesión`                    |
| POST   | `/v1/erp/bank-statements`                 | `sesión`                    |
| POST   | `/v1/erp/reconciliations`                 | `sesión`                    |
| POST   | `/v1/erp/journal-entries/:id/post`        | `sesión`                    |
| POST   | `/v1/erp/journal-entries/:id/reverse`     | `sesión`                    |
| POST   | `/v1/erp/periods/:id/close`               | `sesión`                    |
| POST   | `/v1/market/settlements`                  | `sesión`                    |
| POST   | `/v1/market/settlements/:id/review`       | `market.settlement.review`  |
| GET    | `/v1/erp/procurement`                     | `erp.ledger.read`           |
| GET    | `/v1/erp/purchase-requests`               | `erp.purchase.request`      |
| POST   | `/v1/erp/approval-limits`                 | `erp.account.manage`        |
| POST   | `/v1/erp/suppliers`                       | `payments.order.prepare`    |
| POST   | `/v1/erp/purchase-requests`               | `erp.purchase.request`      |
| POST   | `/v1/erp/purchase-orders`                 | `payments.order.prepare`    |
| POST   | `/v1/erp/purchase-orders/:id/approve`     | `erp.purchase.approve`      |
| POST   | `/v1/erp/purchase-orders/:id/acceptances` | `erp.purchase.request`      |
| POST   | `/v1/erp/vendor-bills`                    | `payments.order.prepare`    |
| POST   | `/v1/erp/vendor-bills/:id/approve`        | `erp.purchase.approve`      |
| POST   | `/v1/erp/payment-orders`                  | `payments.order.prepare`    |
| POST   | `/v1/erp/payment-orders/:id/authorize`    | `payments.order.authorize`  |
| POST   | `/v1/erp/payment-orders/:id/execute`      | `payments.order.prepare`    |
| POST   | `/v1/erp/budgets`                         | `erp.account.manage`        |
| POST   | `/v1/erp/budgets/:id/approve`             | `erp.purchase.approve`      |

### A.7 Módulo `identity`

| Método | Ruta                                         | Permiso                   |
| ------ | -------------------------------------------- | ------------------------- |
| POST   | `/v1/auth/register`                          | `pública`                 |
| POST   | `/v1/auth/login`                             | `pública`                 |
| POST   | `/v1/auth/mfa/setup`                         | `sesión`                  |
| POST   | `/v1/auth/mfa/confirm`                       | `sesión`                  |
| POST   | `/v1/auth/mfa/verify`                        | `sesión`                  |
| POST   | `/v1/auth/password`                          | `sesión`                  |
| POST   | `/v1/auth/context`                           | `sesión`                  |
| GET    | `/v1/auth/me`                                | `sesión`                  |
| GET    | `/v1/auth/sessions`                          | `sesión`                  |
| DELETE | `/v1/auth/sessions/:id`                      | `sesión`                  |
| POST   | `/v1/auth/logout`                            | `sesión`                  |
| GET    | `/v1/catalogs/:catalog`                      | `sesión`                  |
| POST   | `/v1/catalogs/exchange-rates`                | `sesión`                  |
| POST   | `/v1/catalogs/exchange-rates/:id/approve`    | `sesión`                  |
| GET    | `/v1/platform/users`                         | `sesión`                  |
| POST   | `/v1/platform/users/:id/activate`            | `sesión`                  |
| POST   | `/v1/platform/users/:id/block`               | `sesión`                  |
| GET    | `/v1/organizations/current/members`          | `identity.member.read`    |
| GET    | `/v1/roles`                                  | `identity.member.read`    |
| POST   | `/v1/organizations/current/invitations`      | `identity.member.manage`  |
| GET    | `/v1/organizations/current/invitations`      | `identity.member.manage`  |
| DELETE | `/v1/organizations/current/invitations/:id`  | `identity.member.manage`  |
| POST   | `/v1/invitations/accept`                     | `sesión`                  |
| POST   | `/v1/memberships/:id/revoke`                 | `identity.member.manage`  |
| POST   | `/v1/organizations`                          | `sesión`                  |
| GET    | `/v1/organizations/current`                  | `sesión`                  |
| PATCH  | `/v1/organizations/current`                  | `identity.org.manage`     |
| GET    | `/v1/recintos`                               | `sesión`                  |
| GET    | `/v1/recintos/:id`                           | `sesión`                  |
| POST   | `/v1/recintos`                               | `identity.recinto.manage` |
| PATCH  | `/v1/recintos/:id`                           | `identity.recinto.manage` |
| POST   | `/v1/auth/recovery-requests`                 | `pública`                 |
| POST   | `/v1/auth/recovery/complete`                 | `pública`                 |
| GET    | `/v1/platform/recovery-requests`             | `sesión`                  |
| POST   | `/v1/platform/recovery-requests/:id/approve` | `sesión`                  |
| POST   | `/v1/platform/recovery-requests/:id/reject`  | `sesión`                  |

### A.8 Módulo `lms`

| Método | Ruta                                    | Permiso                   |
| ------ | --------------------------------------- | ------------------------- |
| GET    | `/v1/lms/verify/:code`                  | `pública`                 |
| GET    | `/v1/lms/certificates`                  | `sesión`                  |
| GET    | `/v1/lms/academy/certificates`          | `lms.certificate.revoke`  |
| GET    | `/v1/lms/certificates/:id/pdf`          | `sesión`                  |
| POST   | `/v1/lms/certificates/:id/revoke`       | `lms.certificate.revoke`  |
| GET    | `/v1/lms/competencies/records`          | `lms.competency.validate` |
| POST   | `/v1/lms/competencies/matrix`           | `lms.competency.validate` |
| POST   | `/v1/lms/competencies/records`          | `lms.competency.validate` |
| GET    | `/v1/lms/course-versions/:id/questions` | `sesión`                  |
| POST   | `/v1/lms/course-versions/:id/questions` | `sesión`                  |
| GET    | `/v1/lms/enrollments/:id/assessments`   | `sesión`                  |
| POST   | `/v1/lms/assessments/:id/attempts`      | `sesión`                  |
| POST   | `/v1/lms/attempts/:id/submit`           | `sesión`                  |
| GET    | `/v1/lms/grading`                       | `lms.attempt.grade`       |
| POST   | `/v1/lms/attempts/:id/grade`            | `sesión`                  |
| GET    | `/v1/lms/studio`                        | `lms.course.publish`      |
| GET    | `/v1/lms/academy`                       | `sesión`                  |
| GET    | `/v1/lms/learning`                      | `sesión`                  |
| PUT    | `/v1/lms/enrollments/:id/progress`      | `sesión`                  |
| POST   | `/v1/lms/enrollments/:id/activate`      | `lms.enrollment.manage`   |
| GET    | `/v1/lms/courses`                       | `lms.course.author`       |
| POST   | `/v1/lms/courses`                       | `pública`                 |
| POST   | `/v1/lms/catalog/import`                | `sesión`                  |
| POST   | `/v1/lms/courses/:id/versions`          | `sesión`                  |
| POST   | `/v1/lms/course-versions/:id/content`   | `sesión`                  |
| POST   | `/v1/lms/course-versions/:id/submit`    | `sesión`                  |
| POST   | `/v1/lms/course-versions/:id/publish`   | `sesión`                  |
| POST   | `/v1/lms/course-versions/:id/return`    | `lms.course.publish`      |
| POST   | `/v1/lms/course-versions/:id/retire`    | `sesión`                  |
| POST   | `/v1/lms/cohorts`                       | `sesión`                  |
| POST   | `/v1/lms/enrollments`                   | `sesión`                  |

### A.9 Módulo `marketplace`

| Método | Ruta                                        | Permiso                   |
| ------ | ------------------------------------------- | ------------------------- |
| GET    | `/v1/market/search`                         | `pública`                 |
| GET    | `/v1/market/services/:slug`                 | `pública`                 |
| GET    | `/v1/market/sellers/:slug`                  | `pública`                 |
| GET    | `/v1/market/categories`                     | `pública`                 |
| POST   | `/v1/market/categories`                     | `sesión`                  |
| PATCH  | `/v1/market/categories/:id`                 | `sesión`                  |
| GET    | `/v1/market/seller-profile`                 | `sesión`                  |
| POST   | `/v1/market/seller-profile`                 | `sesión`                  |
| PATCH  | `/v1/market/seller-profile`                 | `sesión`                  |
| GET    | `/v1/market/listings`                       | `sesión`                  |
| POST   | `/v1/market/listings`                       | `sesión`                  |
| PATCH  | `/v1/market/listings/:id`                   | `sesión`                  |
| POST   | `/v1/market/listings/:id/submit`            | `sesión`                  |
| GET    | `/v1/market/moderation`                     | `sesión`                  |
| POST   | `/v1/market/listings/:id/moderate`          | `sesión`                  |
| POST   | `/v1/market/listings/:id/suspend`           | `sesión`                  |
| POST   | `/v1/market/listings/:id/resume`            | `sesión`                  |
| POST   | `/v1/market/listings/:id/price-lists`       | `sesión`                  |
| POST   | `/v1/market/price-lists/:id/activate`       | `sesión`                  |
| GET    | `/v1/market/listings/:id/availability`      | `sesión`                  |
| PUT    | `/v1/market/listings/:id/availability`      | `sesión`                  |
| GET    | `/v1/market/favorites`                      | `sesión`                  |
| PUT    | `/v1/market/favorites/:slug`                | `sesión`                  |
| DELETE | `/v1/market/favorites/:slug`                | `sesión`                  |
| GET    | `/v1/market/quote-suppliers`                | `sesión`                  |
| GET    | `/v1/market/rfqs`                           | `sesión`                  |
| POST   | `/v1/market/rfqs`                           | `sesión`                  |
| GET    | `/v1/market/rfqs/:id`                       | `sesión`                  |
| POST   | `/v1/market/rfqs/:id/cancel`                | `sesión`                  |
| GET    | `/v1/market/rfq-invitations`                | `sesión`                  |
| GET    | `/v1/market/rfq-invitations/:id`            | `sesión`                  |
| POST   | `/v1/market/rfq-invitations/:id/quotations` | `sesión`                  |
| POST   | `/v1/market/quotations/:id/accept`          | `market.quotation.accept` |
| GET    | `/v1/market/cart`                           | `sesión`                  |
| POST   | `/v1/market/cart/items`                     | `sesión`                  |
| PUT    | `/v1/market/cart/items/:id`                 | `sesión`                  |
| DELETE | `/v1/market/cart/items/:id`                 | `sesión`                  |
| POST   | `/v1/market/orders/confirm`                 | `market.order.confirm`    |
| GET    | `/v1/market/orders`                         | `sesión`                  |
| GET    | `/v1/market/orders/:id`                     | `sesión`                  |
| GET    | `/v1/market/seller-orders`                  | `sesión`                  |
| GET    | `/v1/market/seller-orders/:id`              | `sesión`                  |
| POST   | `/v1/market/seller-orders/:id/cancel`       | `market.order.cancel`     |

### A.10 Módulo `tax-compliance`

| Método | Ruta                                        | Permiso                  |
| ------ | ------------------------------------------- | ------------------------ |
| GET    | `/v1/fiscal/workspace`                      | `fiscal.record.read`     |
| GET    | `/v1/fiscal/inputs`                         | `fiscal.liquidation.run` |
| POST   | `/v1/fiscal/rules`                          | `fiscal.rule.draft`      |
| POST   | `/v1/fiscal/rules/:id/approve`              | `fiscal.rule.approve`    |
| POST   | `/v1/fiscal/liquidations`                   | `fiscal.liquidation.run` |
| POST   | `/v1/fiscal/liquidations/:id/review`        | `fiscal.evidence.review` |
| POST   | `/v1/fiscal/evidence`                       | `fiscal.evidence.record` |
| POST   | `/v1/fiscal/evidence/:id/review`            | `fiscal.evidence.review` |
| POST   | `/v1/fiscal/evidence/:id/revoke`            | `fiscal.evidence.review` |
| POST   | `/v1/fiscal/cases/:id/exemption`            | `fiscal.evidence.review` |
| POST   | `/v1/fiscal/obligations`                    | `fiscal.evidence.record` |
| POST   | `/v1/fiscal/obligations/:id/close`          | `fiscal.evidence.review` |
| POST   | `/v1/fiscal/authority-requests`             | `fiscal.rule.approve`    |
| POST   | `/v1/fiscal/authority-requests/:id/respond` | `fiscal.rule.approve`    |
| POST   | `/v1/fiscal/authority-requests/:id/close`   | `fiscal.rule.approve`    |

### A.11 Módulo `tos`

| Método | Ruta                                     | Permiso              |
| ------ | ---------------------------------------- | -------------------- |
| GET    | `/v1/tos/gate`                           | `tos.gate.operate`   |
| GET    | `/v1/tos/gate/agenda`                    | `tos.gate.book`      |
| GET    | `/v1/tos/gate/controls`                  | `tos.hold.place`     |
| POST   | `/v1/tos/gate-windows`                   | `tos.call.manage`    |
| POST   | `/v1/tos/gate-assignments`               | `tos.call.manage`    |
| POST   | `/v1/tos/gate-deliveries`                | `tos.call.manage`    |
| POST   | `/v1/tos/gate-appointments`              | `tos.gate.book`      |
| POST   | `/v1/tos/gate-appointments/:id/cancel`   | `tos.gate.book`      |
| POST   | `/v1/tos/gate/in`                        | `tos.gate.operate`   |
| POST   | `/v1/tos/gate/out`                       | `tos.gate.operate`   |
| POST   | `/v1/tos/weighings`                      | `tos.gate.operate`   |
| POST   | `/v1/tos/eir-records`                    | `tos.gate.operate`   |
| POST   | `/v1/tos/container-visits/:id/holds`     | `tos.hold.place`     |
| POST   | `/v1/tos/container-holds/:id/lift`       | `tos.hold.place`     |
| GET    | `/v1/tos/transfer-orders`                | `tos.gate.operate`   |
| GET    | `/v1/agd/terminal-intakes`               | `agd.inbound.create` |
| POST   | `/v1/agd/terminal-intakes`               | `agd.inbound.create` |
| POST   | `/v1/tos/transfer-orders`                | `tos.gate.operate`   |
| POST   | `/v1/tos/transfer-orders/:id/depart`     | `tos.gate.operate`   |
| GET    | `/v1/tos/yard`                           | `tos.yard.operate`   |
| GET    | `/v1/tos/yard/planning`                  | `tos.call.manage`    |
| GET    | `/v1/tos/yard/approvals`                 | `tos.berth.approve`  |
| POST   | `/v1/tos/yard-blocks`                    | `tos.berth.plan`     |
| POST   | `/v1/tos/vessel-calls/:id/stowage-plans` | `tos.call.manage`    |
| POST   | `/v1/tos/stowage-plans/:id/approve`      | `tos.berth.approve`  |
| POST   | `/v1/tos/vessel-calls/:id/dock`          | `tos.call.manage`    |
| POST   | `/v1/tos/container-visits/:id/discharge` | `tos.cargo.operate`  |
| POST   | `/v1/tos/container-visits/:id/place`     | `tos.yard.operate`   |
| POST   | `/v1/tos/container-visits/:id/load`      | `tos.cargo.operate`  |
| POST   | `/v1/tos/equipment-jobs/:id/finish`      | `tos.cargo.operate`  |
| GET    | `/v1/tos/plan`                           | `tos.call.manage`    |
| GET    | `/v1/tos/approvals`                      | `tos.berth.approve`  |
| POST   | `/v1/tos/qualifications`                 | `tos.berth.approve`  |
| POST   | `/v1/tos/terminals`                      | `tos.call.manage`    |
| POST   | `/v1/tos/berths`                         | `tos.berth.plan`     |
| POST   | `/v1/tos/vessel-calls`                   | `tos.call.manage`    |
| POST   | `/v1/tos/vessel-calls/:id/schedule`      | `tos.call.manage`    |
| POST   | `/v1/tos/vessel-calls/:id/berth-plans`   | `tos.berth.plan`     |
| POST   | `/v1/tos/berth-plans/:id/approve`        | `tos.berth.approve`  |
| POST   | `/v1/tos/equipment`                      | `tos.job.manage`     |
| POST   | `/v1/tos/equipment/:id/inspections`      | `tos.job.manage`     |
| POST   | `/v1/tos/equipment-jobs`                 | `tos.job.manage`     |

### A.12 Módulo `wms`

| Método | Ruta                                 | Permiso             |
| ------ | ------------------------------------ | ------------------- |
| GET    | `/v1/wms/layout`                     | `wms.stock.read`    |
| POST   | `/v1/wms/warehouses`                 | `wms.layout.manage` |
| POST   | `/v1/wms/zones`                      | `wms.layout.manage` |
| POST   | `/v1/wms/locations`                  | `wms.layout.manage` |
| PATCH  | `/v1/wms/locations/:id`              | `wms.layout.manage` |
| GET    | `/v1/wms/receipts`                   | `wms.receipt.count` |
| GET    | `/v1/wms/receipts/:id`               | `wms.receipt.count` |
| POST   | `/v1/wms/receipts/:id/count`         | `wms.receipt.count` |
| POST   | `/v1/wms/receipts/:id/photos`        | `wms.receipt.count` |
| GET    | `/v1/wms/warehouses/:id/placements`  | `wms.stock.read`    |
| GET    | `/v1/wms/handling-units`             | `wms.stock.read`    |
| POST   | `/v1/wms/handling-units/:id/putaway` | `wms.stock.move`    |

### A.13 OpenAPI

| Método | Ruta               | Permiso   |
| ------ | ------------------ | --------- |
| GET    | `/v1/openapi.json` | `pública` |

## Anexo B. Tablas por esquema

Inventario leído de una base migrada con las 34 migraciones: **204 tablas** en 11 esquemas; **203** con RLS activo y forzado. La excepción es `core.port_facilities`, que no tiene privilegios para `agd_app` y solo se lee a través de la vista `core.market_facility_directory`.

En la columna de campos se omiten las columnas automáticas que añade `core.register_table` (`created_at`, `created_by`, `updated_at`, `row_version`) y las de organización (`organization_id`, `counterparty_org_id`, `is_public`) cuando existen; la columna **Clase** las resume. «Pol.» es el número de políticas RLS.

### B.1 Esquema `core` · Identidad, organización y catálogos (24 tablas)

| Tabla                | Org.  | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ----- | --- | ---: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access_grants`      | dueña | sí  |    3 | `id` uuid, `grantee_org_id` uuid, `resource_type` text, `resource_id` uuid, `scope` text, `reason` text, `source_type` text, `source_id` uuid, `valid_from` timestamptz, `valid_until` timestamptz, `revoked_at` timestamptz, `revoked_by` uuid                                                                                                       |
| `currencies`         | —     | sí  |    4 | `code` text, `name` text, `decimals` int2                                                                                                                                                                                                                                                                                                             |
| `exchange_rates`     | —     | sí  |    4 | `id` uuid, `from_currency` text, `to_currency` text, `rate` numeric, `valid_on` date, `source` text, `document_id` uuid, `approved_by` uuid                                                                                                                                                                                                           |
| `holidays`           | —     | sí  |    4 | `day` date, `name` text                                                                                                                                                                                                                                                                                                                               |
| `invitations`        | dueña | sí  |    5 | `id` uuid, `login` text, `role_id` uuid, `recinto_id` uuid, `code_hash` bytea, `expires_at` timestamptz, `membership_valid_until` timestamptz, `accepted_at` timestamptz, `accepted_by` uuid, `revoked_at` timestamptz                                                                                                                                |
| `login_attempts`     | —     | sí  |    5 | `id` uuid, `login` text, `ip` inet, `succeeded` bool, `attempted_at` timestamptz                                                                                                                                                                                                                                                                      |
| `memberships`        | dueña | sí  |    3 | `id` uuid, `user_id` uuid, `role_id` uuid, `recinto_id` uuid, `status` text, `valid_until` timestamptz, `revoked_by` uuid, `revoked_reason` text                                                                                                                                                                                                      |
| `mfa_factors`        | —     | sí  |    4 | `id` uuid, `user_id` uuid, `secret_encrypted` bytea, `confirmed_at` timestamptz, `last_used_step` int8                                                                                                                                                                                                                                                |
| `number_sequences`   | dueña | sí  |    4 | `kind` text, `year` int4, `last_value` int8                                                                                                                                                                                                                                                                                                           |
| `org_authorizations` | dueña | sí  |    5 | `id` uuid, `recinto_id` uuid, `kind` text, `number` text, `issued_by` text, `valid_from` date, `valid_until` date, `document_id` uuid, `status` text, `reviewed_by` uuid, `document_version_id` uuid, `replaces_id` uuid                                                                                                                              |
| `organizations`      | —     | sí  |    3 | `id` uuid, `legal_name` text, `trade_name` text, `tax_id` text, `kind` text, `status` text, `submitted_by` uuid, `submitted_rif_version_id` uuid, `verified_by` uuid, `verified_at` timestamptz, `status_reason` text                                                                                                                                 |
| `parties`            | dueña | sí  |    4 | `id` uuid, `name` text, `tax_id` text, `country` bpchar, `linked_org_id` uuid, `address` text                                                                                                                                                                                                                                                         |
| `permissions`        | —     | sí  |    4 | `code` text, `module` text, `description` text, `is_critical` bool, `acts_on` text                                                                                                                                                                                                                                                                    |
| `port_facilities`    | —     | no  |    0 | `facility_id` uuid, `terminal_id` uuid                                                                                                                                                                                                                                                                                                                |
| `recintos`           | dueña | sí  |    4 | `id` uuid, `code` text, `name` text, `address` text, `kind` text, `timezone` text, `active` bool                                                                                                                                                                                                                                                      |
| `recovery_attempts`  | —     | sí  |    5 | `id` uuid, `ip` inet, `attempted_at` timestamptz                                                                                                                                                                                                                                                                                                      |
| `recovery_codes`     | —     | sí  |    4 | `id` uuid, `user_id` uuid, `code_hash` bytea, `used_at` timestamptz                                                                                                                                                                                                                                                                                   |
| `recovery_requests`  | —     | sí  |    5 | `id` uuid, `user_id` uuid, `reason` text, `status` text, `reviewed_by` uuid, `temp_code_hash` bytea, `reset_mfa` bool, `expires_at` timestamptz, `ip` inet, `review_reason` text                                                                                                                                                                      |
| `role_conflicts`     | —     | sí  |    4 | `role_a` uuid, `role_b` uuid, `reason` text                                                                                                                                                                                                                                                                                                           |
| `role_permissions`   | —     | sí  |    4 | `role_id` uuid, `permission_code` text                                                                                                                                                                                                                                                                                                                |
| `roles`              | —     | sí  |    4 | `id` uuid, `code` text, `name` text, `profile_code` text, `org_kinds` _text, `requires_mfa` bool, `scope` text                                                                                                                                                                                                                                        |
| `sessions`           | —     | sí  |    4 | `id` uuid, `user_id` uuid, `token_hash` bytea, `csrf_hash` bytea, `active_org_id` uuid, `active_recinto_id` uuid, `mfa_verified_at` timestamptz, `mfa_failed_attempts` int4, `mfa_failure_window_at` timestamptz, `ip` inet, `user_agent` text, `last_seen_at` timestamptz, `expires_at` timestamptz, `revoked_at` timestamptz, `revoked_reason` text |
| `uom`                | —     | sí  |    4 | `code` text, `name` text, `dimension` text, `factor_to_base` numeric                                                                                                                                                                                                                                                                                  |
| `users`              | —     | sí  |    3 | `id` uuid, `login` text, `full_name` text, `national_id` text, `password_hash` text, `must_change_password` bool, `status` text                                                                                                                                                                                                                       |

### B.2 Esquema `docs` · Documentos y evidencias (6 tablas)

| Tabla                | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                     |
| -------------------- | ------------------- | --- | ---: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `document_links`     | dueña + contraparte | sí  |    4 | `id` uuid, `document_id` uuid, `entity_type` text, `entity_id` uuid, `purpose` text, `is_required` bool                                                                                                                                                                            |
| `document_types`     | —                   | sí  |    4 | `code` text, `engine` text, `name` text, `sensitivity` text, `requires_expiry` bool, `requires_issuer` bool, `default_retention_code` text                                                                                                                                         |
| `document_versions`  | dueña + contraparte | sí  |    4 | `id` uuid, `document_id` uuid, `version_no` int4, `sha256` bpchar, `mime_type` text, `size_bytes` int8, `storage_ref` text, `original_name` text, `issued_on` date, `valid_from` date, `valid_until` date, `fields` jsonb, `status` text, `uploaded_by` uuid, `status_reason` text |
| `documents`          | dueña + contraparte | sí  |    4 | `id` uuid, `code` text, `type_code` text, `title` text, `issuer_name` text, `issuer_party_id` uuid, `external_number` text, `current_version_id` uuid, `retention_code` text, `retain_until` date                                                                                  |
| `evidence_reviews`   | dueña + contraparte | sí  |    4 | `id` uuid, `document_version_id` uuid, `document_id` uuid, `reviewer_id` uuid, `uploaded_by` uuid, `result` text, `reason` text, `reviewed_at` timestamptz                                                                                                                         |
| `retention_policies` | —                   | sí  |    4 | `code` text, `name` text, `years` int4, `legal_basis` text, `approved_by` uuid                                                                                                                                                                                                     |

### B.3 Esquema `ops` · Operación técnica, bitácora, soporte y reportes (19 tablas)

| Tabla                   | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                      |
| ----------------------- | ------------------- | --- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit_events`          | dueña               | sí  |    4 | `id` uuid, `user_id` uuid, `session_id` uuid, `recinto_id` uuid, `action` text, `entity_type` text, `entity_id` uuid, `result` text, `reason` text, `changes` jsonb, `access_mode` text, `ip` inet, `trace_id` text, `occurred_at` timestamptz                                                      |
| `audit_seals`           | —                   | sí  |    4 | `seq` int8, `from_at` timestamptz, `to_at` timestamptz, `row_count` int8, `prev_digest` bpchar, `digest` bpchar, `sealed_at` timestamptz                                                                                                                                                            |
| `help_articles`         | —                   | sí  |    4 | `id` uuid, `slug` text, `category` text, `title` text, `body` text, `status` text, `stage` text                                                                                                                                                                                                     |
| `idempotency_keys`      | dueña               | sí  |    4 | `operation` text, `key` text, `request_hash` bpchar, `response_status` int4, `response_body` jsonb, `expires_at` timestamptz                                                                                                                                                                        |
| `inbox_events`          | —                   | sí  |    4 | `event_id` uuid, `consumer_code` text, `processed_at` timestamptz                                                                                                                                                                                                                                   |
| `incident_reports`      | dueña               | sí  |    4 | `id` uuid, `code` text, `kind` text, `severity` text, `summary` text, `status` text, `corrective_action` text, `owner_id` uuid, `dedupe_key` text                                                                                                                                                   |
| `internal_jobs`         | —                   | sí  |    4 | `id` uuid, `kind` text, `payload` jsonb, `run_at` timestamptz, `status` text, `attempts` int4, `locked_until` timestamptz, `last_error` text, `unique_key` text                                                                                                                                     |
| `local_observations`    | dueña               | sí  |    4 | `id` uuid, `recinto_id` uuid, `entity_type` text, `entity_id` uuid, `metric` text, `value` numeric, `unit` text, `note` text, `instrument` text, `instrument_calibrated_until` date, `observed_at` timestamptz, `observed_by` uuid, `recorded_offline` bool                                         |
| `notifications`         | dueña               | sí  |    4 | `id` uuid, `user_id` uuid, `severity` text, `title` text, `body` text, `entity_type` text, `entity_id` uuid, `dedupe_key` text, `read_at` timestamptz                                                                                                                                               |
| `outbox_events`         | dueña               | sí  |    4 | `id` uuid, `name` text, `version` int4, `aggregate_type` text, `aggregate_id` uuid, `payload` jsonb, `status` text, `attempts` int4, `next_attempt_at` timestamptz, `last_error` text                                                                                                               |
| `pilot_decisions`       | dueña               | sí  |    4 | `id` uuid, `pilot_id` uuid, `responsibility` text, `digest` text, `accepted` bool, `reason` text                                                                                                                                                                                                    |
| `pilots`                | dueña               | sí  |    3 | `id` uuid, `plan` jsonb, `legal_by` uuid, `agreed_at` timestamptz, `snapshot` jsonb, `captured_at` timestamptz, `report` text, `digest` text                                                                                                                                                        |
| `reconciliation_checks` | dueña               | sí  |    4 | `id` uuid, `kind` text, `checked_at` timestamptz                                                                                                                                                                                                                                                    |
| `reconciliation_items`  | dueña               | sí  |    3 | `id` uuid, `recinto_id` uuid, `kind` text, `entity_type` text, `entity_id` uuid, `reference` text, `expected` text, `found` text, `detected_at` timestamptz, `last_seen` timestamptz, `status` text, `explanation` text, `resolved_by` uuid, `explained_at` timestamptz, `corrected_at` timestamptz |
| `report_exports`        | dueña               | sí  |    5 | `id` uuid, `run_id` uuid, `format` text, `content` text, `sha256` text, `expires_at` timestamptz, `downloads` int4                                                                                                                                                                                  |
| `report_runs`           | dueña               | sí  |    4 | `id` uuid, `requested_by` uuid, `recinto_id` uuid, `definition_code` text, `definition_version` int4, `parameters` jsonb, `cutoff_at` timestamptz, `status` text, `row_count` int4, `data_hash` text, `error` text                                                                                  |
| `sla_policies`          | —                   | sí  |    4 | `priority` text, `first_response_minutes` int4                                                                                                                                                                                                                                                      |
| `support_tickets`       | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `subject` text, `category` text, `priority` text, `status` text, `requester_id` uuid, `assignee_id` uuid, `first_response_due` timestamptz, `first_response_at` timestamptz, `entity_type` text, `entity_id` uuid, `resolution` text                                        |
| `ticket_messages`       | dueña + contraparte | sí  |    2 | `id` uuid, `ticket_id` uuid, `author_id` uuid, `body` text, `is_internal` bool                                                                                                                                                                                                                      |

### B.4 Esquema `market` · Marketplace (25 tablas)

| Tabla                | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                         |
| -------------------- | ------------------- | --- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `availability_slots` | dueña · publicable  | sí  |    5 | `id` uuid, `listing_id` uuid, `period` tstzrange, `capacity` numeric, `committed` numeric                                                                                                                                                              |
| `cart_items`         | dueña               | sí  |    5 | `id` uuid, `cart_id` uuid, `listing_id` uuid, `offer_id` uuid, `quotation_id` uuid, `slot_id` uuid, `seller_id` uuid, `seller_name` text, `description` text, `quantity` numeric, `days` int4, `price` jsonb                                           |
| `carts`              | dueña               | sí  |    5 | `id` uuid, `user_id` uuid, `currency` text, `status` text                                                                                                                                                                                              |
| `catalog_items`      | dueña · publicable  | sí  |    5 | `id` uuid, `code` text, `name` text, `description` text, `kind` text, `executor` text, `specs` jsonb                                                                                                                                                   |
| `catalog_variants`   | dueña · publicable  | sí  |    5 | `id` uuid, `catalog_item_id` uuid, `sku` text, `name` text, `uom_code` text                                                                                                                                                                            |
| `categories`         | —                   | sí  |    4 | `id` uuid, `slug` text, `name` text, `parent_id` uuid, `engine` text, `sort` int4                                                                                                                                                                      |
| `commission_rules`   | dueña               | sí  |    3 | `id` uuid, `name` text, `rate` numeric, `version_no` int4, `valid_from` date, `valid_until` date, `approved_by` uuid                                                                                                                                   |
| `commissions`        | dueña               | sí  |    3 | `id` uuid, `seller_order_id` uuid, `rule_id` uuid, `source_kind` text, `source_id` uuid, `settlement_id` uuid, `currency` text, `base_amount` numeric, `rate` numeric, `amount` numeric, `status` text                                                 |
| `disputes`           | dueña + contraparte | sí  |    4 | `id` uuid, `seller_order_id` uuid, `resolved_by` uuid, `reason` text, `amount` numeric, `status` text, `resolution` text                                                                                                                               |
| `executions`         | dueña + contraparte | sí  |    3 | `id` uuid, `order_item_id` uuid, `version_id` uuid, `executed_qty` numeric, `executed_on` date, `amount` numeric, `document_id` uuid, `registered_by` uuid, `accepted_by` uuid, `accepted_at` timestamptz, `status` text, `remarks` text               |
| `favorites`          | —                   | sí  |    4 | `user_id` uuid, `listing_id` uuid                                                                                                                                                                                                                      |
| `listing_categories` | dueña · publicable  | sí  |    5 | `listing_id` uuid, `category_id` uuid                                                                                                                                                                                                                  |
| `listings`           | dueña · publicable  | sí  |    5 | `id` uuid, `catalog_item_id` uuid, `slug` text, `title` text, `recinto_id` uuid, `mode` text, `status` text, `suspended_by_org` uuid, `moderation_reason` text, `moderated_by` uuid, `search_text` text                                                |
| `offers`             | dueña · publicable  | sí  |    5 | `id` uuid, `price_list_id` uuid, `listing_id` uuid, `variant_id` uuid, `charge_basis` text, `unit_price` numeric, `min_quantity` numeric                                                                                                               |
| `order_items`        | dueña + contraparte | sí  |    4 | `id` uuid, `seller_order_id` uuid, `listing_id` uuid, `quotation_line_id` uuid, `slot_id` uuid, `executor` text, `description` text, `charge_basis` text, `quantity` numeric, `days` int4, `uom_code` text, `unit_price` numeric, `line_total` numeric |
| `orders`             | dueña               | sí  |    4 | `id` uuid, `cart_id` uuid, `code` text, `currency` text, `total` numeric, `status` text, `confirmed_by` uuid, `confirmed_at` timestamptz, `terms_hash` bpchar                                                                                          |
| `price_lists`        | dueña · publicable  | sí  |    5 | `id` uuid, `listing_id` uuid, `name` text, `currency` text, `version_no` int4, `valid_from` date, `valid_until` date, `status` text                                                                                                                    |
| `quotation_lines`    | dueña + contraparte | sí  |    4 | `id` uuid, `quotation_id` uuid, `line_no` int4, `description` text, `charge_basis` text, `quantity` numeric, `days` int4, `unit_price` numeric, `line_total` numeric                                                                                   |
| `quotations`         | dueña + contraparte | sí  |    4 | `id` uuid, `rfq_id` uuid, `rfq_invitation_id` uuid, `code` text, `version_no` int4, `previous_id` uuid, `currency` text, `total` numeric, `valid_until` timestamptz, `terms` text, `status` text, `accepted_by` uuid, `accepted_at` timestamptz        |
| `reviews`            | dueña · publicable  | sí  |    3 | `id` uuid, `seller_order_id` uuid, `author_id` uuid, `rating` int2, `body` text, `status` text, `moderated_by` uuid                                                                                                                                    |
| `rfq_invitations`    | dueña + contraparte | sí  |    4 | `id` uuid, `rfq_id` uuid, `code` text, `subject` text, `requirements` text, `respond_by` timestamptz, `status` text                                                                                                                                    |
| `rfqs`               | dueña               | sí  |    4 | `id` uuid, `code` text, `subject` text, `requirements` text, `respond_by` timestamptz, `status` text                                                                                                                                                   |
| `seller_orders`      | dueña + contraparte | sí  |    4 | `id` uuid, `order_id` uuid, `code` text, `seller_name` text, `customer_name` text, `currency` text, `total` numeric, `status` text, `cancel_reason` text, `fulfilled_at` timestamptz                                                                   |
| `seller_profiles`    | dueña · publicable  | sí  |    5 | `id` uuid, `slug` text, `headline` text, `description` text, `coverage` _text, `rating_avg` numeric, `rating_count` int4                                                                                                                               |
| `settlements`        | dueña               | sí  |    3 | `id` uuid, `code` text, `period` daterange, `currency` text, `gross` numeric, `commission` numeric, `net` numeric, `status` text, `prepared_by` uuid, `reviewed_by` uuid, `document_id` uuid                                                           |

### B.5 Esquema `wms` · Almacén (WMS) (12 tablas)

| Tabla              | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                              |
| ------------------ | ------------------- | --- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `handling_units`   | dueña + contraparte | sí  |    3 | `id` uuid, `lpn` text, `lot_id` uuid, `quantity` numeric, `reserved` numeric, `gross_weight_kg` numeric, `stock_status` text, `location_id` uuid                                                                                                                            |
| `items`            | dueña + contraparte | sí  |    3 | `id` uuid, `sku` text, `name` text, `uom_code` text, `cargo_class` text                                                                                                                                                                                                     |
| `locations`        | dueña               | sí  |    4 | `id` uuid, `zone_id` uuid, `code` text, `max_handling_units` int4, `max_weight_kg` numeric, `blocked_reason` text                                                                                                                                                           |
| `lots`             | dueña + contraparte | sí  |    3 | `id` uuid, `item_id` uuid, `code` text, `receipt_line_id` uuid, `external_ref` text, `received_at` timestamptz                                                                                                                                                              |
| `quarantine_cases` | dueña + contraparte | sí  |    3 | `id` uuid, `handling_unit_id` uuid, `reason` text, `opened_by` uuid, `resolved_by` uuid, `resolved_at` timestamptz                                                                                                                                                          |
| `receipt_counts`   | dueña + contraparte | sí  |    3 | `id` uuid, `receipt_line_id` uuid, `attempt` int2, `quantity` numeric, `damaged` numeric, `counted_by` uuid, `counted_at` timestamptz, `photo_version_ids` _uuid                                                                                                            |
| `receipt_lines`    | dueña + contraparte | sí  |    3 | `id` uuid, `receipt_id` uuid, `source_line_id` uuid, `line_no` int4, `item_id` uuid, `expected_qty` numeric                                                                                                                                                                 |
| `receipts`         | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `warehouse_id` uuid, `source_id` uuid, `status` text, `started_at` timestamptz, `confirmed_at` timestamptz, `confirmed_by` uuid                                                                                                                     |
| `reservations`     | dueña + contraparte | sí  |    3 | `id` uuid, `handling_unit_id` uuid, `quantity` numeric, `source_type` text, `source_id` uuid, `status` text, `expires_at` timestamptz                                                                                                                                       |
| `stock_moves`      | dueña + contraparte | sí  |    3 | `id` uuid, `handling_unit_id` uuid, `lot_id` uuid, `kind` text, `delta` numeric, `from_location_id` uuid, `to_location_id` uuid, `from_status` text, `to_status` text, `source_type` text, `source_id` uuid, `reason` text, `performed_by` uuid, `performed_at` timestamptz |
| `warehouses`       | dueña               | sí  |    4 | `id` uuid, `recinto_id` uuid, `code` text, `name` text                                                                                                                                                                                                                      |
| `zones`            | dueña               | sí  |    4 | `id` uuid, `warehouse_id` uuid, `code` text, `kind` text, `allowed_cargo_classes` _text                                                                                                                                                                                     |

### B.6 Esquema `agd` · Depósito, custodia, títulos y liberación (24 tablas)

| Tabla                     | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------- | --- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `agd_sites`               | dueña               | sí  |    4 | `id` uuid, `recinto_id` uuid, `capacity_units` numeric, `capacity_uom` text, `allowed_cargo_classes` _text, `release_validity_hours` int4                                                                                                                                                                                                                                                                                                                                                                          |
| `contract_rates`          | dueña + contraparte | sí  |    4 | `id` uuid, `contract_id` uuid, `source_item_id` uuid, `concept` text, `charge_basis` text, `unit_price` numeric, `uom_code` text                                                                                                                                                                                                                                                                                                                                                                                   |
| `custody_charges`         | dueña + contraparte | sí  |    3 | `id` uuid, `contract_id` uuid, `custody_id` uuid, `rate_id` uuid, `source_id` uuid, `concept` text, `charge_basis` text, `period` daterange, `quantity` numeric, `days` int4, `unit_price` numeric, `currency` text, `amount` numeric, `calculation` jsonb, `status` text, `approved_by` uuid, `approved_at` timestamptz                                                                                                                                                                                           |
| `custody_inspections`     | dueña               | sí  |    2 | `id` uuid, `custody_id` uuid, `result` text, `notes` text                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `custody_reconciliations` | dueña               | sí  |    3 | `id` uuid, `site_id` uuid, `local_day` date, `checked_lots` int4, `differences` jsonb, `incident_id` uuid                                                                                                                                                                                                                                                                                                                                                                                                          |
| `custody_records`         | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `contract_id` uuid, `inbound_line_id` uuid, `lot_id` uuid, `received_qty` numeric, `released_qty` numeric, `adjusted_qty` numeric, `uom_code` text, `status` text, `custodian_id` uuid, `started_at` timestamptz, `ended_at` timestamptz                                                                                                                                                                                                                                                   |
| `custody_reservations`    | dueña + contraparte | sí  |    3 | `id` uuid, `request_id` uuid, `custody_id` uuid, `quantity` numeric, `reason` text, `status` text, `expires_at` timestamptz, `ended_at` timestamptz                                                                                                                                                                                                                                                                                                                                                                |
| `delivery_acts`           | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `release_order_id` uuid, `authorization_id` uuid, `final_round` int4, `delivered_by` uuid, `received_by_name` text, `received_by_national_id` text, `seal_number` text, `delivered_at` timestamptz                                                                                                                                                                                                                                                                                         |
| `delivery_reversals`      | dueña + contraparte | sí  |    3 | `id` uuid, `delivery_act_id` uuid, `delivered_by` uuid, `reversed_by` uuid, `reason` text, `document_id` uuid, `reversed_at` timestamptz                                                                                                                                                                                                                                                                                                                                                                           |
| `deposit_certificates`    | dueña + contraparte | sí  |    3 | `id` uuid, `folio` text, `custody_id` uuid, `quantity` numeric, `declared_value` numeric, `holder_org_id` uuid, `status` text, `valid_until` date, `prepared_by` uuid, `approved_by` uuid, `legal_version_id` uuid, `legal_document_id` uuid, `document_id` uuid                                                                                                                                                                                                                                                   |
| `deposit_contracts`       | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `site_id` uuid, `site_name` text, `capacity_uom` text, `seller_order_id` uuid, `version_no` int4, `previous_id` uuid, `goods_description` text, `cargo_class` text, `declared_value` numeric, `currency` text, `starts_on` date, `ends_on` date, `day_count_rule` text, `source_terms` jsonb, `signed_document_id` uuid, `signed_document_version_id` uuid, `status` text, `drafted_by` uuid, `approved_by` uuid                                                                           |
| `discrepancies`           | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `inbound_line_id` uuid, `custody_id` uuid, `kind` text, `expected_qty` numeric, `found_qty` numeric, `quantity` numeric, `description` text, `responsible` text, `status` text, `resolution` text, `resolved_by` uuid, `evidence_version_id` uuid                                                                                                                                                                                                                                          |
| `eligibility_checks`      | dueña + contraparte | sí  |    3 | `id` uuid, `release_order_id` uuid, `round` int4, `trigger` text, `condition` bpchar, `result` text, `code` text, `message` text, `refs` jsonb, `responsible_role` text, `checked_at` timestamptz                                                                                                                                                                                                                                                                                                                  |
| `gate_passes`             | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `release_order_id` uuid, `vehicle_plate` text, `driver_national_id` text, `packages` int4, `issued_at` timestamptz, `status` text, `exited_at` timestamptz, `checked_by` uuid, `observations` text                                                                                                                                                                                                                                                                                         |
| `inbound_lines`           | dueña + contraparte | sí  |    3 | `id` uuid, `inbound_order_id` uuid, `line_no` int4, `bl_reference` text, `description` text, `uom_code` text, `expected_qty` numeric, `cargo_class` text                                                                                                                                                                                                                                                                                                                                                           |
| `inbound_orders`          | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `contract_id` uuid, `expected_at` timestamptz, `origin` text, `status` text, `authorized_by` uuid, `authorized_at` timestamptz, `authorization_id` uuid, `arrived_at` timestamptz, `arrived_by` uuid, `vehicle_plate` text, `driver_name` text, `driver_national_id` text, `transport_document` text, `closed_by` uuid, `closed_at` timestamptz                                                                                                                                            |
| `pledges`                 | dueña + contraparte | sí  |    4 | `id` uuid, `certificate_id` uuid, `creditor_org_id` uuid, `secured_amount` numeric, `currency` text, `quantity` numeric, `due_on` date, `status` text, `release_version_id` uuid, `release_document_id` uuid                                                                                                                                                                                                                                                                                                       |
| `reception_acts`          | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `inbound_order_id` uuid, `receipt_id` uuid, `received_by` uuid, `carrier_representative` text, `remarks` text, `confirmed_at` timestamptz, `snapshot` jsonb, `pdf_version_id` uuid, `pdf_ref` text, `pdf_sha256` bpchar, `signed_version_id` uuid                                                                                                                                                                                                                                          |
| `release_authorizations`  | dueña + contraparte | sí  |    3 | `id` uuid, `release_order_id` uuid, `check_round` int4, `authorized_by` uuid, `requested_by` uuid, `valid_until` timestamptz, `revoked_at` timestamptz, `revoked_reason` text                                                                                                                                                                                                                                                                                                                                      |
| `release_lines`           | dueña + contraparte | sí  |    3 | `id` uuid, `release_order_id` uuid, `custody_id` uuid, `quantity` numeric, `uom_code` text, `delivered_qty` numeric                                                                                                                                                                                                                                                                                                                                                                                                |
| `release_orders`          | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `contract_id` uuid, `receiver_name` text, `receiver_national_id` text, `receiver_document_id` uuid, `carrier_org_id` uuid, `vehicle_plate` text, `driver_name` text, `driver_national_id` text, `requested_by` uuid, `requested_at` timestamptz, `scheduled_for` timestamptz, `status` text, `status_reason` text, `keep_until` timestamptz, `prepared_at` timestamptz, `packages` int4, `weight_kg` numeric, `receiver_user_id` uuid, `receiver_version_id` uuid, `requester_org_id` uuid |
| `release_waivers`         | dueña + contraparte | sí  |    3 | `id` uuid, `release_order_id` uuid, `condition` bpchar, `justification` text, `version_id` uuid, `document_id` uuid, `requested_by` uuid, `approved_by` uuid                                                                                                                                                                                                                                                                                                                                                       |
| `title_events`            | dueña + contraparte | sí  |    3 | `id` uuid, `certificate_id` uuid, `kind` text, `from_org_id` uuid, `to_org_id` uuid, `document_id` uuid, `performed_by` uuid, `occurred_at` timestamptz                                                                                                                                                                                                                                                                                                                                                            |
| `transfer_intakes`        | dueña + contraparte | sí  |    3 | `id` uuid, `contract_id` uuid, `container_number` text, `uom_code` text, `expected_at` timestamptz, `inbound_order_id` uuid, `linked_at` timestamptz                                                                                                                                                                                                                                                                                                                                                               |

### B.7 Esquema `customs` · Aduana documental (18 tablas)

| Tabla                      | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------- | ------------------- | --- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bills_of_lading`          | dueña + contraparte | sí  |    5 | `id` uuid, `case_id` uuid, `kind` text, `number` text, `version_no` int4, `issuer_name` text, `issued_on` date, `port_of_loading` bpchar, `port_of_discharge` bpchar, `goods_description` text, `packages` numeric, `uom_code` text, `gross_weight_kg` numeric, `manifest_id` uuid, `parent_id` uuid                                                                                    |
| `case_discrepancies`       | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `kind` text, `expected` text, `found` text, `status` text, `resolution` text, `resolved_by` uuid, `resource_id` uuid                                                                                                                                                                                                                                         |
| `case_history`             | dueña + contraparte | sí  |    5 | `id` uuid, `case_id` uuid, `action` text, `resource_id` uuid                                                                                                                                                                                                                                                                                                                            |
| `case_requirements`        | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `document_type_code` text, `origin` text, `is_critical` bool, `needed_for` text, `document_id` uuid, `status` text, `waiver_reason` text, `waiver_requested_by` uuid, `waived_by` uuid, `version_id` uuid, `permit_id` uuid                                                                                                                                  |
| `clearance_evidence`       | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `status_event_id` uuid, `bl_id` uuid, `quantity` numeric, `uom_code` text, `valid_until` timestamptz, `status` text, `reason` text                                                                                                                                                                                                                           |
| `clearance_usages`         | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `clearance_id` uuid, `release_line_id` uuid, `quantity` numeric, `reversed_at` timestamptz                                                                                                                                                                                                                                                                   |
| `custody_dossiers`         | dueña + contraparte | sí  |    5 | `id` uuid, `custody_id` uuid, `case_id` uuid, `bl_id` uuid, `custody_code` text, `version_no` int4, `proposed_by` uuid, `reviewed_by` uuid, `reviewed_at` timestamptz, `status` text                                                                                                                                                                                                    |
| `customs_cases`            | dueña + contraparte | sí  |    5 | `id` uuid, `mandate_id` uuid, `contract_id` uuid, `recinto_id` uuid, `agent_org_id` uuid, `code` text, `phase` int2, `status` text, `regime_rule_id` uuid                                                                                                                                                                                                                               |
| `customs_declaration_refs` | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `code` text, `version_no` int4, `invoice_number` text, `origin_country` bpchar, `provenance_country` bpchar, `currency` text, `fob` numeric, `freight` numeric, `insurance` numeric, `cif` numeric, `official_number` text, `official_document_id` uuid, `status` text, `prepared_by` uuid, `reviewed_by` uuid                                               |
| `customs_holds`            | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `custody_id` uuid, `origin` text, `reason` text, `quantity` numeric, `document_id` uuid, `placed_by` uuid, `placed_at` timestamptz, `lifted_by` uuid, `lifted_at` timestamptz, `lift_document_id` uuid, `version_id` uuid, `lift_version_id` uuid                                                                                                            |
| `declaration_lines`        | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `declaration_id` uuid, `line_no` int4, `description` text, `quantity` numeric, `uom_code` text, `weight_kg` numeric, `tariff_code` text, `tariff_proposed_by` uuid, `tariff_reviewed_by` uuid, `fob` numeric, `freight` numeric, `insurance` numeric                                                                                                         |
| `mandates`                 | dueña + contraparte | sí  |    5 | `id` uuid, `contract_id` uuid, `recinto_id` uuid, `contract_code` text, `agent_org_id` uuid, `agent_name` text, `agent_license` text, `powers` _text, `document_id` uuid, `version_id` uuid, `valid_from` date, `valid_until` date, `status` text, `reviewed_by` uuid                                                                                                                   |
| `manifests`                | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `number` text, `version_no` int4, `voyage` text, `issued_on` date, `carrier_name` text, `vessel_name` text, `flag` bpchar, `master_name` text, `port_of_origin` bpchar, `port_of_destination` bpchar, `eta` timestamptz, `etd` timestamptz, `declared_packages` numeric, `gross_weight_kg` numeric, `document_id` uuid, `remarks` text, `review_status` text |
| `non_subject_declarations` | dueña + contraparte | sí  |    3 | `id` uuid, `custody_id` uuid, `justification` text, `version_id` uuid, `proposed_by` uuid, `reviewed_by` uuid, `reviewed_at` timestamptz                                                                                                                                                                                                                                                |
| `official_status_events`   | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `kind` text, `channel` text, `official_reference` text, `occurred_at` timestamptz, `document_id` uuid, `recorded_by` uuid, `reviewed_by` uuid, `reviewed_at` timestamptz, `version_id` uuid, `status` text                                                                                                                                                   |
| `permit_requirements`      | dueña · publicable  | sí  |    3 | `id` uuid, `code` text, `version_no` int4, `tariff_prefix` text, `regime_code` text, `document_type_code` text, `legal_source` text, `valid_from` date, `valid_until` date, `approved_by` uuid, `drafted_by` uuid                                                                                                                                                                       |
| `regime_requirements`      | dueña · publicable  | sí  |    3 | `id` uuid, `regime_rule_id` uuid, `document_type_code` text, `is_critical` bool, `needed_for` text, `condition` jsonb                                                                                                                                                                                                                                                                   |
| `regime_rule_versions`     | dueña · publicable  | sí  |    3 | `id` uuid, `regime_code` text, `name` text, `version_no` int4, `direction` text, `legal_source` text, `valid_from` date, `valid_until` date, `status` text, `drafted_by` uuid, `approved_by` uuid                                                                                                                                                                                       |

### B.8 Esquema `fiscal` · Fiscal documental (12 tablas)

| Tabla                | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                             |
| -------------------- | ------------------- | --- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `authority_requests` | dueña               | sí  |    3 | `id` uuid, `reference` text, `received_on` date, `due_on` date, `subject` text, `document_id` uuid, `response_document_id` uuid, `status` text, `response_version_id` uuid, `version_id` uuid                                                                                              |
| `exemptions`         | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `justification` text, `reviewed_by` uuid                                                                                                                                                                                                                        |
| `fiscal_evidence`    | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `obligation_id` uuid, `kind` text, `official_reference` text, `amount` numeric, `currency` text, `issued_on` date, `document_id` uuid, `recorded_by` uuid, `reviewed_by` uuid, `status` text, `version_id` uuid, `review_note` text, `revoked_by` uuid          |
| `liquidation_lines`  | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `run_id` uuid, `rule_id` uuid, `sequence` int4, `base_amount` numeric, `rate` numeric, `amount` numeric                                                                                                                                                         |
| `liquidation_runs`   | dueña + contraparte | sí  |    4 | `id` uuid, `code` text, `case_id` uuid, `declaration_id` uuid, `currency` text, `calculated_on` date, `cif` numeric, `total` numeric, `input_hash` bpchar, `status` text, `calculated_by` uuid, `reviewed_by` uuid, `review_note` text                                                     |
| `obligations`        | dueña               | sí  |    3 | `id` uuid, `code` text, `concept` text, `period` daterange, `due_on` date, `status` text, `owner_id` uuid, `reminded_at` timestamptz, `closed_by` uuid                                                                                                                                     |
| `tax_book_entries`   | dueña               | sí  |    3 | `id` uuid, `book_id` uuid, `line_no` int4, `source_type` text, `source_id` uuid, `party_name` text, `party_tax_id` text, `document_number` text, `issued_on` date, `taxable` numeric, `exempt` numeric, `tax` numeric                                                                      |
| `tax_books`          | dueña               | sí  |    3 | `id` uuid, `kind` text, `period` daterange, `status` text, `difference_reason` text, `closed_by` uuid                                                                                                                                                                                      |
| `tax_payment_links`  | dueña + contraparte | sí  |    4 | `id` uuid, `case_id` uuid, `assessment_id` uuid, `payment_evidence_id` uuid, `amount` numeric                                                                                                                                                                                              |
| `tax_returns`        | dueña               | sí  |    3 | `id` uuid, `obligation_id` uuid, `book_id` uuid, `version_id` uuid, `internal_total` numeric, `filed_total` numeric, `receipt_document_id` uuid, `filed_on` date                                                                                                                           |
| `tax_rule_versions`  | dueña · publicable  | sí  |    3 | `id` uuid, `code` text, `version_no` int4, `name` text, `concept` text, `base_formula` text, `rate` numeric, `fixed_amount` numeric, `currency` text, `applies_to` jsonb, `legal_source` text, `valid_from` date, `valid_until` date, `drafted_by` uuid, `approved_by` uuid, `status` text |
| `withholdings`       | dueña               | sí  |    3 | `id` uuid, `number` text, `concept` text, `direction` text, `invoice_id` uuid, `version_id` uuid, `base_amount` numeric, `rate` numeric, `amount` numeric, `rule_id` uuid, `document_id` uuid, `withheld_on` date                                                                          |

### B.9 Esquema `erp` · ERP, pagos y compras (22 tablas)

| Tabla                  | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ------------------- | --- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `acceptances`          | dueña               | sí  |    3 | `id` uuid, `purchase_order_line_id` uuid, `quantity` numeric, `accepted_by` uuid, `accepted_on` date, `version_id` uuid, `document_id` uuid                                                                                                                                                                                                                         |
| `accounting_periods`   | dueña               | sí  |    3 | `id` uuid, `period` daterange, `status` text, `closed_by` uuid, `closed_at` timestamptz                                                                                                                                                                                                                                                                             |
| `accounts`             | dueña               | sí  |    3 | `id` uuid, `code` text, `name` text, `kind` text, `parent_id` uuid, `accepts_entries` bool, `active` bool                                                                                                                                                                                                                                                           |
| `approval_limits`      | dueña               | sí  |    3 | `id` uuid, `role_id` uuid, `operation` text, `currency` text, `max_amount` numeric                                                                                                                                                                                                                                                                                  |
| `bank_accounts`        | dueña               | sí  |    3 | `id` uuid, `name` text, `bank_name` text, `masked_number` text, `currency` text, `account_id` uuid, `active` bool                                                                                                                                                                                                                                                   |
| `bank_statement_lines` | dueña               | sí  |    3 | `id` uuid, `bank_account_id` uuid, `document_id` uuid, `line_no` int4, `booked_on` date, `reference` text, `description` text, `amount` numeric                                                                                                                                                                                                                     |
| `budgets`              | dueña               | sí  |    3 | `id` uuid, `cost_center_id` uuid, `account_id` uuid, `currency` text, `period` daterange, `amount` numeric, `approved_by` uuid                                                                                                                                                                                                                                      |
| `cost_centers`         | dueña               | sí  |    3 | `id` uuid, `code` text, `name` text, `recinto_id` uuid                                                                                                                                                                                                                                                                                                              |
| `invoice_lines`        | dueña + contraparte | sí  |    3 | `id` uuid, `invoice_id` uuid, `line_no` int4, `description` text, `execution_id` uuid, `charge_id` uuid, `order_item_id` uuid, `quantity` numeric, `days` int4, `unit_price` numeric, `amount` numeric, `voided_at` timestamptz                                                                                                                                     |
| `invoices`             | dueña + contraparte | sí  |    3 | `id` uuid, `number` text, `kind` text, `related_invoice_id` uuid, `seller_order_id` uuid, `currency` text, `issued_on` date, `due_on` date, `subtotal` numeric, `tax` numeric, `total` numeric, `paid` numeric, `credited` numeric, `status` text, `reason` text, `fiscal_document_id` uuid                                                                         |
| `journal_entries`      | dueña               | sí  |    3 | `id` uuid, `code` text, `entry_date` date, `period_id` uuid, `description` text, `functional_currency` text, `amount` numeric, `source_type` text, `source_id` uuid, `status` text, `reverses_id` uuid, `posted_by` uuid, `posted_at` timestamptz                                                                                                                   |
| `journal_lines`        | dueña               | sí  |    3 | `id` uuid, `entry_id` uuid, `line_no` int4, `account_id` uuid, `cost_center_id` uuid, `party_org_id` uuid, `debit` numeric, `credit` numeric, `original_currency` text, `original_amount` numeric, `exchange_rate_id` uuid                                                                                                                                          |
| `payment_allocations`  | dueña + contraparte | sí  |    3 | `id` uuid, `payment_id` uuid, `invoice_id` uuid, `amount` numeric, `allocated_by` uuid                                                                                                                                                                                                                                                                              |
| `payment_intents`      | dueña + contraparte | sí  |    3 | `id` uuid, `invoice_id` uuid, `amount` numeric, `expected_on` date, `status` text                                                                                                                                                                                                                                                                                   |
| `payment_orders`       | dueña               | sí  |    3 | `id` uuid, `code` text, `vendor_bill_id` uuid, `amount` numeric, `status` text, `prepared_by` uuid, `authorized_by` uuid, `payment_id` uuid                                                                                                                                                                                                                         |
| `payments`             | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `direction` text, `bank_account_id` uuid, `version_id` uuid, `invoice_id` uuid, `request_id` uuid, `payer_bank` text, `reference` text, `currency` text, `amount` numeric, `allocated` numeric, `paid_on` date, `document_id` uuid, `status` text, `registered_by` uuid, `reviewed_by` uuid, `rejection_reason` text, `vendor_bill_id` uuid |
| `posting_rules`        | dueña               | sí  |    3 | `id` uuid, `event_kind` text, `cost_center_id` uuid, `debit_account_id` uuid, `credit_account_id` uuid                                                                                                                                                                                                                                                              |
| `purchase_order_lines` | dueña               | sí  |    3 | `id` uuid, `purchase_order_id` uuid, `line_no` int4, `description` text, `quantity` numeric, `received_qty` numeric, `unit_price` numeric, `amount` numeric                                                                                                                                                                                                         |
| `purchase_orders`      | dueña               | sí  |    3 | `id` uuid, `code` text, `request_id` uuid, `supplier_party_id` uuid, `currency` text, `total` numeric, `status` text, `prepared_by` uuid, `approved_by` uuid                                                                                                                                                                                                        |
| `purchase_requests`    | dueña               | sí  |    3 | `id` uuid, `code` text, `justification` text, `currency` text, `lines` jsonb, `cost_center_id` uuid, `status` text, `requested_by` uuid, `approved_by` uuid, `rejection_reason` text                                                                                                                                                                                |
| `reconciliation_lines` | dueña               | sí  |    3 | `id` uuid, `statement_line_id` uuid, `payment_id` uuid, `amount` numeric, `difference` numeric, `difference_reason` text, `reconciled_by` uuid                                                                                                                                                                                                                      |
| `vendor_bills`         | dueña               | sí  |    3 | `id` uuid, `supplier_party_id` uuid, `purchase_order_id` uuid, `settlement_id` uuid, `number` text, `currency` text, `subtotal` numeric, `tax` numeric, `due_on` date, `version_id` uuid, `approved_by` uuid, `paid` numeric, `status` text, `document_id` uuid                                                                                                     |

### B.10 Esquema `tos` · Terminal portuaria (25 tablas)

| Tabla                    | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------- | --- | ---: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `berth_plans`            | dueña               | sí  |    3 | `id` uuid, `vessel_call_id` uuid, `berth_id` uuid, `version_no` int4, `period` tstzrange, `status` text, `approved_by` uuid                                                                                                                                                                                                                                                 |
| `berths`                 | dueña               | sí  |    3 | `id` uuid, `terminal_id` uuid, `code` text, `length_m` numeric, `draft_m` numeric, `active` bool                                                                                                                                                                                                                                                                            |
| `cargo_operations`       | dueña + contraparte | sí  |    3 | `id` uuid, `visit_id` uuid, `job_id` uuid, `kind` text, `performed_by` uuid, `performed_at` timestamptz, `remarks` text                                                                                                                                                                                                                                                     |
| `container_holds`        | dueña + contraparte | sí  |    3 | `id` uuid, `visit_id` uuid, `origin` text, `reason` text, `document_id` uuid, `placed_by` uuid, `lift_reason` text, `lifted_by` uuid, `lifted_at` timestamptz                                                                                                                                                                                                               |
| `container_visits`       | dueña + contraparte | sí  |    3 | `id` uuid, `terminal_id` uuid, `container_id` uuid, `inbound_call_id` uuid, `outbound_call_id` uuid, `cargo_class` text, `seal_number` text, `gross_weight_kg` numeric, `bl_number` text, `status` text, `condition` text, `entered_at` timestamptz, `left_at` timestamptz                                                                                                  |
| `containers`             | dueña               | sí  |    3 | `id` uuid, `number` text, `iso_type` bpchar, `teu` numeric, `tare_kg` numeric, `max_gross_kg` numeric, `shipping_line` text                                                                                                                                                                                                                                                 |
| `eir_records`            | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `visit_id` uuid, `gate_event_id` uuid, `appointment_id` uuid, `direction` text, `condition` text, `damages` jsonb, `seal_number` text, `inspected_by` uuid, `carrier_representative` text, `document_id` uuid                                                                                                                                       |
| `equipment`              | dueña               | sí  |    3 | `id` uuid, `terminal_id` uuid, `code` text, `kind` text, `max_load_kg` numeric, `status` text                                                                                                                                                                                                                                                                               |
| `equipment_inspections`  | dueña               | sí  |    3 | `id` uuid, `equipment_id` uuid, `result` text, `findings` text, `inspected_by` uuid, `inspected_at` timestamptz, `valid_until` timestamptz, `document_id` uuid, `version_id` uuid                                                                                                                                                                                           |
| `equipment_jobs`         | dueña               | sí  |    3 | `id` uuid, `vessel_call_id` uuid, `equipment_id` uuid, `operator_id` uuid, `period` tstzrange, `credential_id` uuid, `kind` text, `status` text                                                                                                                                                                                                                             |
| `gate_appointments`      | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `window_id` uuid, `visit_id` uuid, `purpose` text, `vehicle_plate` text, `driver_name` text, `driver_national_id` text, `status` text                                                                                                                                                                                                               |
| `gate_assignments`       | dueña + contraparte | sí  |    3 | `id` uuid, `terminal_id` uuid, `visit_id` uuid, `number` text, `purpose` text, `completed_at` timestamptz                                                                                                                                                                                                                                                                   |
| `gate_events`            | dueña + contraparte | sí  |    3 | `id` uuid, `terminal_id` uuid, `appointment_id` uuid, `visit_id` uuid, `kind` text, `vehicle_plate` text, `driver_national_id` text, `seal_number` text, `reason` text, `recorded_by` uuid, `occurred_at` timestamptz                                                                                                                                                       |
| `gate_windows`           | dueña · publicable  | sí  |    3 | `id` uuid, `terminal_name` text, `terminal_id` uuid, `period` tstzrange, `capacity` int4, `booked` int4                                                                                                                                                                                                                                                                     |
| `qualifications`         | dueña               | sí  |    3 | `id` uuid, `operator_id` uuid, `kind` text, `version_id` uuid                                                                                                                                                                                                                                                                                                               |
| `stowage_plans`          | dueña               | sí  |    3 | `id` uuid, `vessel_call_id` uuid, `version_no` int4, `positions` jsonb, `document_id` uuid, `approved_by` uuid, `approved_at` timestamptz                                                                                                                                                                                                                                   |
| `terminals`              | dueña               | sí  |    3 | `id` uuid, `recinto_id` uuid, `name` text, `teu_capacity` int4                                                                                                                                                                                                                                                                                                              |
| `transfer_discrepancies` | dueña + contraparte | sí  |    3 | `id` uuid, `transfer_id` uuid, `difference` numeric, `seal_mismatch` bool, `responsible` text, `status` text                                                                                                                                                                                                                                                                |
| `transfer_orders`        | dueña + contraparte | sí  |    3 | `id` uuid, `code` text, `intake_id` uuid, `visit_id` uuid, `gate_event_id` uuid, `carrier_org_id` uuid, `expected_packages` numeric, `seal_number` text, `status` text, `departed_at` timestamptz, `received_at` timestamptz, `received_packages` numeric, `received_seal` text, `act_id` uuid, `signed_version_id` uuid, `custody_at` timestamptz, `inbound_order_id` uuid |
| `vessel_calls`           | dueña               | sí  |    3 | `id` uuid, `code` text, `terminal_id` uuid, `vessel_id` uuid, `voyage` text, `eta` timestamptz, `etd` timestamptz, `ata` timestamptz, `atd` timestamptz, `status` text                                                                                                                                                                                                      |
| `vessels`                | dueña               | sí  |    3 | `id` uuid, `imo_number` bpchar, `name` text, `flag` bpchar, `length_m` numeric, `draft_m` numeric                                                                                                                                                                                                                                                                           |
| `weighings`              | dueña + contraparte | sí  |    3 | `id` uuid, `visit_id` uuid, `appointment_id` uuid, `gross_kg` numeric, `tare_kg` numeric, `equipment_id` uuid, `weighed_by` uuid, `weighed_at` timestamptz                                                                                                                                                                                                                  |
| `yard_blocks`            | dueña               | sí  |    3 | `id` uuid, `terminal_id` uuid, `code` text, `allowed_cargo_classes` _text                                                                                                                                                                                                                                                                                                   |
| `yard_placements`        | dueña               | sí  |    3 | `id` uuid, `visit_id` uuid, `slot_id` uuid, `period` tstzrange, `kind` text, `placed_by` uuid                                                                                                                                                                                                                                                                               |
| `yard_slots`             | dueña               | sí  |    3 | `id` uuid, `block_id` uuid, `bay` int4, `row_no` int4, `tier` int4, `max_teu` numeric, `blocked_reason` text                                                                                                                                                                                                                                                                |

### B.11 Esquema `lms` · Formación y competencias (17 tablas)

| Tabla                   | Org.                | RLS | Pol. | Campos propios                                                                                                                                                                                                                                                                                                                                    |
| ----------------------- | ------------------- | --- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assessments`           | dueña + contraparte | sí  |    4 | `id` uuid, `course_version_id` uuid, `kind` text, `title` text, `rubric` text                                                                                                                                                                                                                                                                     |
| `attempts`              | dueña               | sí  |    3 | `id` uuid, `course_version_id` uuid, `assessment_id` uuid, `enrollment_id` uuid, `attempt_no` int4, `snapshot` jsonb, `answers` jsonb, `marks` jsonb, `score` numeric, `passed` bool, `status` text, `started_at` timestamptz, `deadline` timestamptz, `submitted_at` timestamptz, `graded_by` uuid, `evidence_version_id` uuid, `feedback` text  |
| `cohorts`               | dueña · publicable  | sí  |    3 | `id` uuid, `course_version_id` uuid, `code` text, `starts_on` date, `ends_on` date, `capacity` int4, `enrolled` int4, `listing_id` uuid                                                                                                                                                                                                           |
| `competency_records`    | dueña + contraparte | sí  |    3 | `id` uuid, `user_id` uuid, `competency_code` text, `certificate_id` uuid, `valid_from` date, `valid_until` date, `validated_by` uuid, `status` text, `revoked_reason` text                                                                                                                                                                        |
| `course_versions`       | dueña · publicable  | sí  |    5 | `id` uuid, `course_id` uuid, `version_no` int4, `program` jsonb, `objectives` text, `requirements` text, `hours` numeric, `pass_score` numeric, `requires_practical` bool, `authored_by` uuid, `approved_by` uuid, `instructor` text, `status` text, `max_attempts` int4, `time_limit_minutes` int4, `validity_months` int4, `competencies` jsonb |
| `courses`               | dueña · publicable  | sí  |    5 | `id` uuid, `code` text, `slug` text, `title` text, `category` text, `modality` text                                                                                                                                                                                                                                                               |
| `enrollments`           | dueña + contraparte | sí  |    4 | `id` uuid, `course_version_id` uuid, `cohort_id` uuid, `user_id` uuid, `status` text, `agreement` text, `seller_order_id` uuid, `completed_at` timestamptz                                                                                                                                                                                        |
| `job_positions`         | dueña               | sí  |    4 | `id` uuid, `code` text, `name` text                                                                                                                                                                                                                                                                                                               |
| `learning_progress`     | dueña + contraparte | sí  |    3 | `id` uuid, `course_version_id` uuid, `enrollment_id` uuid, `lesson_id` uuid, `seconds` int4, `completed_at` timestamptz                                                                                                                                                                                                                           |
| `learning_routes`       | dueña · publicable  | sí  |    3 | `id` uuid, `code` text, `title` text                                                                                                                                                                                                                                                                                                              |
| `lessons`               | dueña + contraparte | sí  |    6 | `id` uuid, `course_version_id` uuid, `position` int4, `title` text, `kind` text, `body` text, `minutes` int4, `rights_note` text                                                                                                                                                                                                                  |
| `position_assignments`  | dueña               | sí  |    4 | `id` uuid, `position_id` uuid, `user_id` uuid, `since` date                                                                                                                                                                                                                                                                                       |
| `position_competencies` | dueña               | sí  |    4 | `id` uuid, `position_id` uuid, `competency_code` text                                                                                                                                                                                                                                                                                             |
| `questions`             | dueña               | sí  |    3 | `id` uuid, `course_version_id` uuid, `previous_id` uuid, `version_no` int4, `position` int4, `kind` text, `prompt` text, `options` jsonb, `answer_key` jsonb, `topic` text, `level` int4, `active` bool                                                                                                                                           |
| `route_courses`         | dueña · publicable  | sí  |    3 | `id` uuid, `route_id` uuid, `course_id` uuid, `position` int4                                                                                                                                                                                                                                                                                     |
| `task_requirements`     | dueña               | sí  |    4 | `id` uuid, `permission_code` text, `competency_code` text, `enforced_from` date                                                                                                                                                                                                                                                                   |
| `training_certificates` | dueña               | sí  |    5 | `id` uuid, `enrollment_id` uuid, `code` text, `verification_code` text, `holder` text, `course` text, `issued_on` date, `valid_until` date, `status` text, `revoked_reason` text, `revoked_by` uuid, `revoked_at` timestamptz, `document_id` uuid, `pdf_version_id` uuid                                                                          |

## Anexo C. Estados y valores permitidos

Extraído de las restricciones `check` de la base. Es la lista exacta de valores que acepta cada columna de estado o de tipo; las transiciones entre ellos las valida el servicio.

### C.1 `core`

| Tabla                | Columna       | Valores                                                                                                                                      |
| -------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `access_grants`      | `scope`       | read, write                                                                                                                                  |
| `access_grants`      | `source_type` | mandato, garantia, soporte, revision, orden                                                                                                  |
| `memberships`        | `status`      | activa, revocada                                                                                                                             |
| `org_authorizations` | `status`      | pendiente, vigente, vencida, revocada                                                                                                        |
| `organizations`      | `kind`        | agd, terminal, transportista, agente_aduanal, operador_logistico, proveedor, aseguradora, academia, cliente, naviera, financiera, plataforma |
| `organizations`      | `status`      | borrador, en_revision, observada, verificada, suspendida                                                                                     |
| `permissions`        | `acts_on`     | propia, revision, plataforma, participante                                                                                                   |
| `recintos`           | `kind`        | almacen, terminal, oficina, aula                                                                                                             |
| `recovery_requests`  | `status`      | pendiente, aprobada, rechazada, usada, vencida                                                                                               |
| `roles`              | `scope`       | organizacion, recinto, plataforma                                                                                                            |
| `uom`                | `dimension`   | unidad, peso, volumen, tiempo, longitud                                                                                                      |
| `users`              | `status`      | pendiente, activo, bloqueado                                                                                                                 |

### C.2 `docs`

| Tabla               | Columna       | Valores                                                                                                      |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| `document_types`    | `sensitivity` | publico, interno, confidencial, restringido                                                                  |
| `document_versions` | `status`      | recibido, cuarentena, rechazado, normalizado, en_revision, observado, aprobado, vencido, revocado, archivado |
| `evidence_reviews`  | `result`      | aprobado, observado, revocado                                                                                |

### C.3 `ops`

| Tabla                  | Columna          | Valores                                                      |
| ---------------------- | ---------------- | ------------------------------------------------------------ |
| `audit_events`         | `result`         | ok, denegado, error                                          |
| `help_articles`        | `status`         | borrador, publicado, retirado                                |
| `incident_reports`     | `kind`           | seguridad, operativo, hse, datos                             |
| `incident_reports`     | `severity`       | baja, media, alta, critica                                   |
| `incident_reports`     | `status`         | abierto, contenido, resuelto, cerrado                        |
| `internal_jobs`        | `status`         | pendiente, en_curso, hecho, fallido                          |
| `local_observations`   | `metric`         | temperatura, humedad, peso, nivel, condicion                 |
| `notifications`        | `severity`       | info, aviso, critico                                         |
| `outbox_events`        | `status`         | pendiente, entregado, fallido                                |
| `pilot_decisions`      | `responsibility` | operaciones, juridico                                        |
| `reconciliation_items` | `kind`           | wms_agd, tos_agd, agd_erp, market_erp, fiscal_erp, bitacora  |
| `reconciliation_items` | `status`         | abierta, explicada, corregida                                |
| `report_exports`       | `format`         | pdf, csv, xlsx                                               |
| `report_runs`          | `status`         | pendiente, listo, fallido                                    |
| `sla_policies`         | `priority`       | P1, P2, P3, P4                                               |
| `support_tickets`      | `status`         | abierto, asignado, en_atencion, en_espera, resuelto, cerrado |

### C.4 `market`

| Tabla             | Columna        | Valores                                                   |
| ----------------- | -------------- | --------------------------------------------------------- |
| `carts`           | `status`       | activo, convertido, descartado                            |
| `catalog_items`   | `executor`     | agd, wms, tos, lms, customs, fiscal, externo              |
| `catalog_items`   | `kind`         | servicio, producto, curso                                 |
| `commissions`     | `source_kind`  | factura, nota_credito, nota_debito                        |
| `commissions`     | `status`       | calculada, liquidada                                      |
| `disputes`        | `status`       | abierta, en_revision, acordada, cerrada                   |
| `executions`      | `status`       | registrada, aceptada, observada                           |
| `listings`        | `mode`         | tarifa, cotizacion                                        |
| `listings`        | `status`       | borrador, en_moderacion, publicada, rechazada, suspendida |
| `offers`          | `charge_basis` | unidad, unidad_dia, servicio, peso                        |
| `order_items`     | `charge_basis` | unidad, unidad_dia, servicio, peso                        |
| `orders`          | `status`       | confirmado, en_ejecucion, cumplido, cancelado             |
| `price_lists`     | `status`       | borrador, vigente, reemplazada                            |
| `quotation_lines` | `charge_basis` | unidad, unidad_dia, servicio, peso                        |
| `quotations`      | `status`       | emitida, reemplazada, aceptada, rechazada, vencida        |
| `reviews`         | `status`       | pendiente, publicada, rechazada, retirada                 |
| `rfq_invitations` | `status`       | enviada, respondida, declinada, cerrada                   |
| `rfqs`            | `status`       | abierta, respondida, adjudicada, vencida, cancelada       |
| `seller_orders`   | `status`       | confirmado, en_ejecucion, cumplido, cancelado             |
| `settlements`     | `status`       | borrador, revisada, documentada                           |

### C.5 `wms`

| Tabla            | Columna        | Valores                                                                                     |
| ---------------- | -------------- | ------------------------------------------------------------------------------------------- |
| `handling_units` | `stock_status` | disponible, preparado                                                                       |
| `handling_units` | `stock_status` | recepcion, disponible, cuarentena, preparado, despachado, baja                              |
| `receipt_counts` | `attempt`      | 1, 2                                                                                        |
| `receipts`       | `status`       | abierta, contada, confirmada, anulada                                                       |
| `reservations`   | `status`       | activa, consumida, liberada                                                                 |
| `stock_moves`    | `kind`         | entrada, devolucion                                                                         |
| `stock_moves`    | `kind`         | entrada, ubicacion, cambio_estado, preparacion, salida, devolucion, ajuste, division, union |
| `zones`          | `kind`         | recepcion, almacenaje, cuarentena, preparacion, despacho                                    |

### C.6 `agd`

| Tabla                  | Columna          | Valores                                                                                                   |
| ---------------------- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| `contract_rates`       | `charge_basis`   | unidad, unidad_dia, servicio, peso                                                                        |
| `custody_charges`      | `charge_basis`   | unidad, unidad_dia                                                                                        |
| `custody_charges`      | `status`         | calculado, aprobado, facturado, anulado                                                                   |
| `custody_inspections`  | `result`         | conforme, hallazgo                                                                                        |
| `custody_records`      | `status`         | sin_ingreso, en_custodia, en_proceso, disponible, liberado                                                |
| `custody_reservations` | `status`         | activa, liberada, vencida                                                                                 |
| `deposit_certificates` | `status`         | borrador, en_revision_juridica, emitido, cancelado, anulado                                               |
| `deposit_contracts`    | `day_count_rule` | calendario_entrada_incluida, periodos_24h                                                                 |
| `deposit_contracts`    | `status`         | borrador, anulado                                                                                         |
| `deposit_contracts`    | `status`         | borrador, en_revision, vigente, reemplazado, vencido, terminado, anulado                                  |
| `discrepancies`        | `kind`           | faltante, sobrante, dano, identidad, peso                                                                 |
| `discrepancies`        | `responsible`    | transportista, terminal, depositante, agd, por_determinar                                                 |
| `discrepancies`        | `status`         | abierta, en_analisis, resuelta                                                                            |
| `eligibility_checks`   | `condition`      | A, P, C, J, F, S, V, R                                                                                    |
| `eligibility_checks`   | `result`         | cumple, no_cumple, desconocido, no_aplica                                                                 |
| `eligibility_checks`   | `trigger`        | solicitud, manual, evento, autorizacion, entrega                                                          |
| `gate_passes`          | `status`         | emitido, retenido, salido, anulado                                                                        |
| `inbound_orders`       | `status`         | borrador, autorizada, en_recepcion, recibida, cerrada, cancelada                                          |
| `pledges`              | `status`         | borrador, vigente, liberada, ejecucion_solicitada                                                         |
| `release_orders`       | `status`         | solicitada, pendiente, bloqueada, elegible, autorizada, preparada, entregada, vencida, anulada, revertida |
| `release_waivers`      | `condition`      | P, F, V                                                                                                   |
| `title_events`         | `kind`           | emision, endoso, prenda, liberacion, cancelacion, anulacion                                               |

### C.7 `customs`

| Tabla                      | Columna      | Valores                                                         |
| -------------------------- | ------------ | --------------------------------------------------------------- |
| `case_discrepancies`       | `kind`       | mbl_hbl, manifiesto_bl, bl_recepcion, peso, valor, identidad    |
| `case_discrepancies`       | `status`     | abierta, conciliada, aceptada                                   |
| `case_requirements`        | `origin`     | regimen, permiso, manual                                        |
| `case_requirements`        | `status`     | pendiente, cargado, conforme, observado, vencido, no_aplica     |
| `clearance_evidence`       | `status`     | pendiente, vigente, vencida, revocada                           |
| `custody_dossiers`         | `status`     | propuesto, vigente, rechazado, reemplazado                      |
| `customs_cases`            | `status`     | no_iniciado, en_tramite, observado, aprobado, cerrado           |
| `customs_declaration_refs` | `status`     | borrador, en_revision, revisado_interno, observado, reemplazado |
| `customs_holds`            | `origin`     | oficial, interna, juridica                                      |
| `mandates`                 | `status`     | pendiente, vigente, revocado                                    |
| `selectivity`              | `channel`    | verde, azul, amarillo, rojo                                     |
| `official_status_events`   | `kind`       | levante, retencion, levantamiento_retencion, otro               |
| `regime_requirements`      | `needed_for` | declaracion, liberacion, cierre                                 |
| `regime_rule_versions`     | `direction`  | importacion, exportacion, transito, suspensivo                  |
| `regime_rule_versions`     | `status`     | borrador, vigente, reemplazada                                  |

### C.8 `fiscal`

| Tabla                | Columna        | Valores                                                                           |
| -------------------- | -------------- | --------------------------------------------------------------------------------- |
| `authority_requests` | `status`       | recibido, en_respuesta, respondido, cerrado                                       |
| `fiscal_evidence`    | `kind`         | liquidacion_oficial, comprobante_tributo, acuse, retencion, factura_fiscal, otro  |
| `fiscal_evidence`    | `status`       | pendiente, conforme, observada, revocada                                          |
| `liquidation_runs`   | `status`       | calculada, revisada, observada, reemplazada                                       |
| `obligations`        | `status`       | pendiente, documentada, cerrada, vencida                                          |
| `tax_books`          | `kind`         | compras, ventas                                                                   |
| `tax_books`          | `status`       | abierto, revisado, cerrado                                                        |
| `tax_rule_versions`  | `base_formula` | cif, cif_mas_arancel, cif_mas_arancel_y_tasa, monto_gravado, monto_retenido, fijo |
| `tax_rule_versions`  | `concept`      | arancel, tasa, iva, retencion_iva, retencion_islr, igtf, otro                     |
| `tax_rule_versions`  | `status`       | borrador, vigente, reemplazada                                                    |
| `withholdings`       | `concept`      | iva, islr                                                                         |
| `withholdings`       | `direction`    | emitida, recibida                                                                 |

### C.9 `erp`

| Tabla                | Columna     | Valores                                             |
| -------------------- | ----------- | --------------------------------------------------- |
| `accounting_periods` | `status`    | abierto, en_cierre, cerrado                         |
| `accounts`           | `kind`      | activo, pasivo, patrimonio, ingreso, gasto, orden   |
| `approval_limits`    | `operation` | compra, pago                                        |
| `invoices`           | `kind`      | factura, nota_credito, nota_debito                  |
| `invoices`           | `status`    | borrador, emitida, parcial, pagada, anulada         |
| `journal_entries`    | `status`    | borrador, contabilizado, revertido                  |
| `payment_intents`    | `status`    | abierta, cumplida, vencida, cancelada               |
| `payment_orders`     | `status`    | preparada, autorizada, ejecutada, anulada           |
| `payments`           | `direction` | cobro, pago                                         |
| `payments`           | `status`    | pendiente, en_verificacion, aprobado, rechazado     |
| `purchase_orders`    | `status`    | borrador, aprobada, recibida, cerrada, cancelada    |
| `purchase_requests`  | `status`    | borrador, solicitada, aprobada, rechazada, atendida |
| `vendor_bills`       | `status`    | registrada, aprobada, pagada, anulada               |

### C.10 `tos`

| Tabla                   | Columna     | Valores                                                                    |
| ----------------------- | ----------- | -------------------------------------------------------------------------- |
| `berth_plans`           | `status`    | propuesto, aprobado, reemplazado                                           |
| `cargo_operations`      | `kind`      | descarga, carga, remocion                                                  |
| `container_holds`       | `origin`    | aduana, seguridad, hse, comercial                                          |
| `container_visits`      | `condition` | bueno, danado                                                              |
| `container_visits`      | `status`    | anunciado, a_bordo, en_patio, en_transferencia, entregado                  |
| `eir_records`           | `condition` | bueno, danado                                                              |
| `eir_records`           | `direction` | entrada, salida                                                            |
| `equipment`             | `kind`      | grua_muelle, grua_patio, reach_stacker, tractor, bascula                   |
| `equipment`             | `status`    | operativo, mantenimiento, fuera_servicio                                   |
| `equipment_inspections` | `result`    | apto, no_apto                                                              |
| `equipment_jobs`        | `status`    | programado, en_curso, terminado, cancelado                                 |
| `gate_appointments`     | `purpose`   | retiro, entrega                                                            |
| `gate_appointments`     | `status`    | solicitada, confirmada, atendida, vencida, cancelada                       |
| `gate_assignments`      | `purpose`   | retiro, entrega                                                            |
| `gate_events`           | `kind`      | gate_in, gate_out, rechazo                                                 |
| `transfer_orders`       | `status`    | preparada, en_transito, recibida, conciliada, con_discrepancia             |
| `vessel_calls`          | `status`    | anunciada, planificada, atracada, operando, finalizada, zarpada, cancelada |
| `yard_placements`       | `kind`      | reserva, ocupacion                                                         |

### C.11 `lms`

| Tabla                   | Columna    | Valores                                                |
| ----------------------- | ---------- | ------------------------------------------------------ |
| `assessments`           | `kind`     | teorica, practica                                      |
| `attempts`              | `status`   | en_curso, enviado, calificado, anulado                 |
| `competency_records`    | `status`   | vigente, vencida, revocada                             |
| `course_versions`       | `status`   | borrador, en_revision, publicada, retirada             |
| `course_versions`       | `status`   | publicada, retirada                                    |
| `courses`               | `modality` | virtual, presencial, mixta                             |
| `enrollments`           | `status`   | solicitada, activa, completada, no_aprobada, cancelada |
| `lessons`               | `kind`     | texto, actividad, video, documento                     |
| `questions`             | `kind`     | unica, multiple, verdadero_falso, abierta              |
| `training_certificates` | `status`   | vigente, revocada, vencida                             |

## Anexo D. Funciones, vistas y disparadores

### D.1 Funciones SQL

| Función                         | Argumentos                                                                                                   | Seguridad |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------- |
| `agd.require_opinion`           | `—`                                                                                                          | invoker   |
| `core.access_mode`              | `—`                                                                                                          | invoker   |
| `core.agent_custody`            | `cid uuid`                                                                                                   | definer   |
| `core.current_org`              | `—`                                                                                                          | invoker   |
| `core.current_user_id`          | `—`                                                                                                          | invoker   |
| `core.fiscal_reference_shared`  | `eid uuid`                                                                                                   | definer   |
| `core.has_grant`                | `p_type text, p_id uuid, p_scope text, p_owner uuid`                                                         | definer   |
| `core.make_append_only`         | `p_table regclass`                                                                                           | invoker   |
| `core.mandate_active`           | `mid uuid`                                                                                                   | definer   |
| `core.market_seller_verified`   | `seller uuid`                                                                                                | definer   |
| `core.owner_of`                 | `p_table regclass, p_id uuid`                                                                                | definer   |
| `core.register_table`           | `p_table regclass, p_class text, p_root_type text, p_root_col text`                                          | invoker   |
| `core.reject_change`            | `—`                                                                                                          | invoker   |
| `customs.reconcile_case`        | `cid uuid`                                                                                                   | invoker   |
| `customs.reconcile_link`        | `—`                                                                                                          | invoker   |
| `erp.check_entry_balance`       | `—`                                                                                                          | definer   |
| `erp.guard_line`                | `—`                                                                                                          | invoker   |
| `erp.guard_period`              | `—`                                                                                                          | invoker   |
| `erp.keep_closed_period`        | `—`                                                                                                          | invoker   |
| `fiscal.guard_book`             | `—`                                                                                                          | invoker   |
| `fiscal.refresh_obligation`     | `oid_value uuid`                                                                                             | invoker   |
| `lms.cancel_course_order`       | `p_order uuid`                                                                                               | invoker   |
| `lms.certificate_holder`        | `p_id uuid`                                                                                                  | definer   |
| `lms.certificate_issuer`        | `p_code text, p_user uuid`                                                                                   | definer   |
| `lms.reserve_course`            | `p_listing uuid, p_student uuid`                                                                             | invoker   |
| `lms.verify_certificate`        | `p_code text`                                                                                                | definer   |
| `ops.audit_digest`              | `p_prev text, p_from timestamp with time zone, p_to timestamp with time zone, OUT n bigint, OUT digest text` | invoker   |
| `ops.broken_audit_seals`        | `—`                                                                                                          | definer   |
| `ops.guard_pilot`               | `—`                                                                                                          | invoker   |
| `ops.seal_audit`                | `p_margin interval`                                                                                          | definer   |
| `ops.support_response_due`      | `start_at timestamp with time zone, allowance_minutes integer`                                               | invoker   |
| `tos.lock_stowage`              | `—`                                                                                                          | invoker   |
| `wms.check_hu_balance`          | `—`                                                                                                          | definer   |
| `wms.check_reservation_balance` | `—`                                                                                                          | definer   |
| `wms.require_distinct_recount`  | `—`                                                                                                          | invoker   |

### D.2 Vistas

| Vista                            |
| -------------------------------- |
| `core.market_facility_directory` |
| `core.organization_directory`    |
| `customs.release_conditions`     |
| `customs.transport_differences`  |
| `docs.release_versions`          |
| `erp.billable`                   |
| `erp.budget_execution`           |
| `fiscal.assessment_coverage`     |
| `fiscal.case_condition`          |
| `fiscal.evidence_state`          |
| `lms.pending_seats`              |

### D.3 Disparadores

| Tabla                       | Disparador                     |
| --------------------------- | ------------------------------ |
| `agd.contract_rates`        | `inalterable`                  |
| `agd.delivery_acts`         | `inalterable`                  |
| `agd.delivery_reversals`    | `inalterable`                  |
| `agd.deposit_certificates`  | `certificate_opinion`          |
| `agd.eligibility_checks`    | `inalterable`                  |
| `agd.title_events`          | `inalterable`                  |
| `customs.case_history`      | `inalterable`                  |
| `customs.custody_dossiers`  | `dossier_changed`              |
| `customs.customs_holds`     | `custody_hold_changed`         |
| `docs.evidence_reviews`     | `inalterable`                  |
| `erp.acceptances`           | `inalterable`                  |
| `erp.accounting_periods`    | `keep_closed_period`           |
| `erp.bank_statement_lines`  | `inalterable`                  |
| `erp.journal_entries`       | `guard_period`                 |
| `erp.journal_entries`       | `entry_balance`                |
| `erp.journal_lines`         | `inalterable`                  |
| `erp.journal_lines`         | `guard_line`                   |
| `erp.journal_lines`         | `line_balance`                 |
| `erp.payment_allocations`   | `inalterable`                  |
| `erp.reconciliation_lines`  | `inalterable`                  |
| `fiscal.tax_book_entries`   | `book_entry_guard`             |
| `fiscal.tax_book_entries`   | `inalterable`                  |
| `fiscal.tax_books`          | `book_guard`                   |
| `fiscal.tax_returns`        | `inalterable`                  |
| `fiscal.withholdings`       | `inalterable`                  |
| `market.order_items`        | `inalterable`                  |
| `market.quotation_lines`    | `inalterable`                  |
| `ops.audit_events`          | `inalterable`                  |
| `ops.audit_seals`           | `inalterable`                  |
| `ops.pilot_decisions`       | `inalterable`                  |
| `ops.pilots`                | `frozen_pilot`                 |
| `tos.cargo_operations`      | `inalterable`                  |
| `tos.equipment_inspections` | `inalterable`                  |
| `tos.gate_events`           | `inalterable`                  |
| `tos.qualifications`        | `inalterable`                  |
| `tos.stowage_plans`         | `immutable_stowage`            |
| `tos.weighings`             | `inalterable`                  |
| `wms.handling_units`        | `wms_unit_reservation_balance` |
| `wms.handling_units`        | `wms_hu_balance`               |
| `wms.receipt_counts`        | `inalterable`                  |
| `wms.receipt_counts`        | `wms_distinct_recount`         |
| `wms.receipt_lines`         | `inalterable`                  |
| `wms.reservations`          | `wms_allocation_balance`       |
| `wms.stock_moves`           | `inalterable`                  |
| `wms.stock_moves`           | `wms_move_balance`             |

## Anexo E. Los 35 perfiles

Copia de `apps/api/seeds/roles.csv`. La columna MFA refleja el catálogo del repositorio; en las bases locales de desarrollo y demostración se desactivó por petición del usuario (ver capítulo 30).

| Perfil | Código               | Nombre                             | Tipos de organización                                                                                                                        | Alcance      | MFA | Ruta                        | Etapa |
| ------ | -------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | --- | --------------------------- | ----- |
| PR-001 | `comprador`          | Comprador, importador o exportador | cliente, agd, terminal, transportista, operador_logistico, proveedor, naviera                                                                | organizacion | No  | `/app/compras`              | E2    |
| PR-002 | `depositante`        | Depositante o consignatario        | cliente, proveedor, operador_logistico                                                                                                       | organizacion | No  | `/app/depositos`            | E3    |
| PR-003 | `vendedor`           | Vendedor o prestador               | agd, terminal, transportista, agente_aduanal, operador_logistico, proveedor, aseguradora, academia                                           | organizacion | No  | `/app/ventas`               | E2    |
| PR-004 | `transportista`      | Transportista                      | transportista                                                                                                                                | organizacion | No  | `/app/transporte`           | E6    |
| PR-005 | `agente_aduanal`     | Agente aduanal                     | agente_aduanal                                                                                                                               | organizacion | Sí  | `/app/aduanas`              | E4    |
| PR-006 | `operador_logistico` | Operador logístico                 | operador_logistico                                                                                                                           | organizacion | No  | `/app/logistica`            | E2    |
| PR-007 | `acreedor`           | Acreedor prendario autorizado      | financiera                                                                                                                                   | organizacion | Sí  | `/app/garantias`            | E5    |
| PR-008 | `alumno`             | Alumno                             | academia, agd, terminal, transportista, agente_aduanal, operador_logistico, cliente                                                          | organizacion | No  | `/app/aprendizaje`          | E7    |
| PR-009 | `instructor`         | Instructor                         | academia                                                                                                                                     | organizacion | No  | `/app/instructor`           | E7    |
| PR-010 | `academia`           | Academia                           | academia                                                                                                                                     | organizacion | No  | `/app/academia`             | E7    |
| PR-011 | `agd_gerente`        | Gerente AGD                        | agd                                                                                                                                          | organizacion | Sí  | `/app/agd/gerencia`         | E3    |
| PR-012 | `agd_operaciones`    | Jefe de operaciones AGD            | agd                                                                                                                                          | recinto      | Sí  | `/app/agd/operaciones`      | E3    |
| PR-013 | `agd_recepcion`      | Recepcionista AGD                  | agd                                                                                                                                          | recinto      | No  | `/app/agd/recepcion`        | E3    |
| PR-014 | `agd_custodio`       | Custodio AGD                       | agd                                                                                                                                          | recinto      | No  | `/app/agd/custodia`         | E3    |
| PR-015 | `agd_certificados`   | Oficial de certificados AGD        | agd                                                                                                                                          | organizacion | Sí  | `/app/agd/titulos`          | E5    |
| PR-016 | `agd_juridico`       | Jurídico y cumplimiento AGD        | agd                                                                                                                                          | organizacion | Sí  | `/app/agd/juridico`         | E3    |
| PR-017 | `agd_comercial`      | Comercial AGD                      | agd                                                                                                                                          | organizacion | No  | `/app/agd/comercial`        | E3    |
| PR-018 | `finanzas`           | Caja y finanzas AGD o prestador    | agd, terminal, transportista, agente_aduanal, operador_logistico, proveedor, academia, plataforma                                            | organizacion | Sí  | `/app/agd/finanzas`         | E3    |
| PR-019 | `agd_despacho`       | Despacho AGD                       | agd                                                                                                                                          | recinto      | Sí  | `/app/agd/despacho`         | E4    |
| PR-020 | `agd_puerta`         | Vigilancia y puerta AGD            | agd                                                                                                                                          | recinto      | No  | `/app/agd/gate`             | E4    |
| PR-021 | `agd_auditor`        | Auditor AGD                        | agd                                                                                                                                          | organizacion | Sí  | `/app/agd/auditoria`        | E3    |
| PR-022 | `agd_hse`            | Mantenimiento y HSE AGD            | agd                                                                                                                                          | recinto      | No  | `/app/agd/hse`              | E3    |
| PR-023 | `tos_planificador`   | Planificador TOS                   | terminal                                                                                                                                     | recinto      | No  | `/app/tos/plan`             | E6    |
| PR-024 | `tos_patio`          | Operador de patio TOS              | terminal                                                                                                                                     | recinto      | No  | `/app/tos/patio`            | E6    |
| PR-025 | `tos_puerta`         | Operador de puerta TOS             | terminal                                                                                                                                     | recinto      | No  | `/app/tos/gate`             | E6    |
| PR-026 | `wms_supervisor`     | Supervisor WMS                     | agd                                                                                                                                          | recinto      | Sí  | `/app/wms/supervisor`       | E3    |
| PR-027 | `wms_operario`       | Operario WMS                       | agd                                                                                                                                          | recinto      | No  | `/app/wms/operacion`        | E3    |
| PR-028 | `aduana_coordinador` | Coordinador aduanero               | agd                                                                                                                                          | organizacion | Sí  | `/app/aduanas/coordinacion` | E4    |
| PR-029 | `erp_contador`       | Contador ERP                       | agd, terminal, transportista, agente_aduanal, operador_logistico, proveedor, academia, plataforma                                            | organizacion | Sí  | `/app/erp/contabilidad`     | E4    |
| PR-030 | `org_admin`          | Administrador de organización      | agd, terminal, transportista, agente_aduanal, operador_logistico, proveedor, aseguradora, academia, cliente, naviera, financiera, plataforma | organizacion | Sí  | `/app/organizacion`         | E1    |
| PR-031 | `moderador`          | Moderador del marketplace          | plataforma                                                                                                                                   | plataforma   | Sí  | `/app/moderacion`           | E2    |
| PR-032 | `soporte`            | Soporte                            | plataforma                                                                                                                                   | plataforma   | Sí  | `/app/soporte`              | E2    |
| PR-033 | `ti`                 | Administrador técnico              | plataforma                                                                                                                                   | plataforma   | Sí  | `/app/ti`                   | E1    |
| PR-034 | `superadmin`         | Superadministrador                 | plataforma                                                                                                                                   | plataforma   | Sí  | `/app/administracion`       | E1    |
| PR-035 | `revisor_documental` | Revisor documental autorizado      | agd, plataforma, agente_aduanal                                                                                                              | organizacion | Sí  | `/app/revision-documental`  | E1    |

## Anexo F. Los permisos

Copia de `apps/api/seeds/permisos.csv`: **117 permisos**, 51 críticos.

| Permiso                         | Descripción                                          | Crítico | Actúa sobre  | Perfiles                                                                                                                                                                                                                                                                               |
| ------------------------------- | ---------------------------------------------------- | ------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity.org.manage`           | Editar los datos de la empresa y enviarla a revisión | No      | participante | PR-030                                                                                                                                                                                                                                                                                 |
| `identity.org.verify`           | Verificar, observar o suspender empresas             | Sí      | plataforma   | PR-034                                                                                                                                                                                                                                                                                 |
| `identity.member.read`          | Ver miembros y roles                                 | No      | participante | PR-030, PR-011, PR-021, PR-034                                                                                                                                                                                                                                                         |
| `identity.member.manage`        | Invitar, asignar rol y revocar                       | Sí      | propia       | PR-030                                                                                                                                                                                                                                                                                 |
| `identity.recinto.manage`       | Administrar recintos y cargar habilitaciones         | No      | participante | PR-030                                                                                                                                                                                                                                                                                 |
| `identity.authorization.review` | Revisar habilitaciones de recintos                   | Sí      | plataforma   | PR-034                                                                                                                                                                                                                                                                                 |
| `identity.grant.manage`         | Conceder y revocar acceso temporal                   | Sí      | propia       | PR-030                                                                                                                                                                                                                                                                                 |
| `identity.recovery.approve`     | Aprobar la recuperación de una cuenta                | Sí      | plataforma   | PR-034                                                                                                                                                                                                                                                                                 |
| `identity.catalog.manage`       | Mantener unidades, monedas, tasas y feriados         | Sí      | plataforma   | PR-034                                                                                                                                                                                                                                                                                 |
| `docs.document.read`            | Consultar documentos vinculados a lo que puede ver   | No      | participante | PR-001, PR-002, PR-003, PR-004, PR-005, PR-006, PR-007, PR-008, PR-009, PR-010, PR-011, PR-012, PR-013, PR-014, PR-015, PR-016, PR-017, PR-018, PR-019, PR-020, PR-021, PR-022, PR-023, PR-024, PR-025, PR-026, PR-027, PR-028, PR-029, PR-030, PR-031, PR-032, PR-033, PR-034, PR-035 |
| `docs.document.create`          | Cargar documentos y versiones                        | No      | participante | PR-001, PR-002, PR-003, PR-004, PR-005, PR-006, PR-009, PR-010, PR-011, PR-012, PR-013, PR-014, PR-015, PR-016, PR-017, PR-018, PR-019, PR-022, PR-023, PR-024, PR-025, PR-026, PR-028, PR-029, PR-030, PR-034, PR-035                                                                 |
| `docs.evidence.review`          | Aprobar, observar o revocar una evidencia            | Sí      | revision     | PR-016, PR-028, PR-034, PR-035                                                                                                                                                                                                                                                         |
| `docs.type.manage`              | Mantener tipos documentales y retención              | Sí      | plataforma   | PR-034                                                                                                                                                                                                                                                                                 |
| `ops.audit.read`                | Consultar y exportar la bitácora                     | Sí      | propia       | PR-021, PR-030, PR-033, PR-034                                                                                                                                                                                                                                                         |
| `ops.incident.create`           | Registrar un incidente                               | No      | participante | PR-011, PR-012, PR-013, PR-014, PR-019, PR-022, PR-026, PR-030, PR-032, PR-033, PR-034                                                                                                                                                                                                 |
| `ops.incident.manage`           | Asignar y cerrar incidentes                          | Sí      | propia       | PR-011, PR-030, PR-033                                                                                                                                                                                                                                                                 |
| `ops.observation.create`        | Registrar una lectura manual                         | No      | participante | PR-013, PR-014, PR-022, PR-024, PR-026, PR-027                                                                                                                                                                                                                                         |
| `ops.job.manage`                | Reintentar eventos y trabajos fallidos               | Sí      | plataforma   | PR-033                                                                                                                                                                                                                                                                                 |
| `ops.ticket.manage`             | Atender solicitudes de soporte                       | Sí      | propia       | PR-032                                                                                                                                                                                                                                                                                 |
| `ops.help.manage`               | Escribir y publicar artículos de ayuda               | Sí      | plataforma   | PR-032, PR-034                                                                                                                                                                                                                                                                         |
| `ops.reconcile.manage`          | Explicar diferencias de conciliación                 | Sí      | propia       | PR-011, PR-012, PR-026, PR-029                                                                                                                                                                                                                                                         |
| `ops.lake.approve`              | Aprobar un lote del lago                             | Sí      | propia       | PR-021, PR-034                                                                                                                                                                                                                                                                         |
| `market.seller.manage`          | Editar el perfil público del prestador               | No      | participante | PR-030, PR-003                                                                                                                                                                                                                                                                         |
| `market.listing.manage`         | Crear y enviar publicaciones                         | No      | participante | PR-003, PR-010, PR-017                                                                                                                                                                                                                                                                 |
| `market.listing.moderate`       | Aprobar, rechazar o suspender publicaciones          | Sí      | plataforma   | PR-031                                                                                                                                                                                                                                                                                 |
| `market.price.manage`           | Crear y activar listas de precios                    | No      | participante | PR-003, PR-010, PR-017                                                                                                                                                                                                                                                                 |
| `market.rfq.create`             | Solicitar cotizaciones                               | No      | participante | PR-001, PR-002, PR-006                                                                                                                                                                                                                                                                 |
| `market.quotation.issue`        | Responder solicitudes                                | No      | participante | PR-003, PR-010, PR-017                                                                                                                                                                                                                                                                 |
| `market.quotation.accept`       | Aceptar una cotización                               | No      | participante | PR-001, PR-002, PR-006                                                                                                                                                                                                                                                                 |
| `market.cart.manage`            | Usar el carrito                                      | No      | participante | PR-001, PR-002, PR-006                                                                                                                                                                                                                                                                 |
| `market.order.confirm`          | Confirmar pedidos a nombre de la empresa             | No      | participante | PR-001, PR-002, PR-006                                                                                                                                                                                                                                                                 |
| `market.order.read`             | Ver pedidos y subpedidos propios                     | No      | participante | PR-001, PR-002, PR-003, PR-004, PR-006, PR-010, PR-011, PR-017, PR-018, PR-029, PR-030                                                                                                                                                                                                 |
| `market.order.cancel`           | Cancelar un subpedido                                | No      | participante | PR-001, PR-002, PR-003, PR-006, PR-017                                                                                                                                                                                                                                                 |
| `market.execution.register`     | Registrar la ejecución de un servicio propio         | No      | participante | PR-003, PR-017                                                                                                                                                                                                                                                                         |
| `market.execution.accept`       | Aceptar u observar un servicio recibido              | No      | participante | PR-001, PR-002, PR-006                                                                                                                                                                                                                                                                 |
| `market.review.create`          | Publicar una reseña verificada                       | No      | participante | PR-001, PR-002, PR-006                                                                                                                                                                                                                                                                 |
| `market.dispute.manage`         | Resolver disputas y reseñas denunciadas              | Sí      | revision     | PR-031                                                                                                                                                                                                                                                                                 |
| `market.settlement.review`      | Revisar liquidaciones a prestadores                  | Sí      | propia       | PR-029                                                                                                                                                                                                                                                                                 |
| `agd.site.manage`               | Configurar sitio y capacidad                         | Sí      | propia       | PR-011, PR-012                                                                                                                                                                                                                                                                         |
| `agd.contract.read`             | Ver contratos y cargos propios                       | No      | participante | PR-002, PR-011, PR-012, PR-013, PR-014, PR-015, PR-016, PR-017, PR-018, PR-021                                                                                                                                                                                                         |
| `agd.contract.draft`            | Preparar contratos                                   | No      | participante | PR-017                                                                                                                                                                                                                                                                                 |
| `agd.contract.approve`          | Aprobar contratos                                    | Sí      | propia       | PR-011, PR-016                                                                                                                                                                                                                                                                         |
| `agd.inbound.create`            | Preparar órdenes de ingreso                          | No      | participante | PR-002, PR-012, PR-013                                                                                                                                                                                                                                                                 |
| `agd.inbound.authorize`         | Autorizar ingresos y programar servicios             | Sí      | propia       | PR-012                                                                                                                                                                                                                                                                                 |
| `agd.custody.read`              | Ver recepciones y custodia                           | No      | participante | PR-002, PR-011, PR-012, PR-013, PR-014, PR-016, PR-019, PR-021, PR-022, PR-026, PR-028                                                                                                                                                                                                 |
| `agd.gate.operate`              | Registrar llegadas y salidas por puerta              | No      | participante | PR-013, PR-020                                                                                                                                                                                                                                                                         |
| `agd.reception.confirm`         | Confirmar la recepción y emitir el acta              | No      | participante | PR-013                                                                                                                                                                                                                                                                                 |
| `agd.discrepancy.resolve`       | Resolver diferencias                                 | Sí      | propia       | PR-012, PR-016                                                                                                                                                                                                                                                                         |
| `agd.inspection.create`         | Inspeccionar mercancía                               | No      | participante | PR-014, PR-022                                                                                                                                                                                                                                                                         |
| `agd.service.request`           | Solicitar un servicio adicional                      | No      | participante | PR-002, PR-012, PR-017                                                                                                                                                                                                                                                                 |
| `agd.charge.manage`             | Calcular y aprobar cargos                            | Sí      | propia       | PR-018                                                                                                                                                                                                                                                                                 |
| `agd.title.prepare`             | Preparar certificados y prendas en borrador          | Sí      | propia       | PR-015                                                                                                                                                                                                                                                                                 |
| `agd.title.read`                | Ver certificados y prendas                           | No      | participante | PR-002, PR-007, PR-011, PR-015, PR-016, PR-021                                                                                                                                                                                                                                         |
| `agd.title.approve`             | Emitir certificados y liberar prendas                | Sí      | propia       | PR-016                                                                                                                                                                                                                                                                                 |
| `agd.release.read`              | Ver órdenes de salida y sus condiciones              | No      | participante | PR-002, PR-011, PR-012, PR-016, PR-019, PR-021, PR-028                                                                                                                                                                                                                                 |
| `agd.release.request`           | Solicitar o cancelar una salida                      | No      | participante | PR-002, PR-012, PR-019                                                                                                                                                                                                                                                                 |
| `agd.release.waive`             | Aprobar una justificación de «no aplica»             | Sí      | propia       | PR-016                                                                                                                                                                                                                                                                                 |
| `agd.release.authorize`         | Autorizar una salida                                 | Sí      | propia       | PR-011, PR-012                                                                                                                                                                                                                                                                         |
| `agd.dispatch.execute`          | Preparar y entregar                                  | Sí      | propia       | PR-019                                                                                                                                                                                                                                                                                 |
| `wms.layout.manage`             | Configurar zonas y ubicaciones                       | Sí      | propia       | PR-026                                                                                                                                                                                                                                                                                 |
| `wms.stock.read`                | Consultar existencias y kardex                       | No      | participante | PR-002, PR-011, PR-012, PR-013, PR-014, PR-019, PR-021, PR-026, PR-027                                                                                                                                                                                                                 |
| `wms.receipt.count`             | Contar una recepción                                 | No      | participante | PR-027                                                                                                                                                                                                                                                                                 |
| `wms.stock.move`                | Ubicar, mover, dividir y reponer                     | No      | participante | PR-026, PR-027                                                                                                                                                                                                                                                                         |
| `wms.quarantine.open`           | Enviar a cuarentena                                  | No      | participante | PR-014, PR-022, PR-026, PR-027                                                                                                                                                                                                                                                         |
| `wms.quarantine.resolve`        | Resolver una cuarentena                              | Sí      | propia       | PR-012, PR-026                                                                                                                                                                                                                                                                         |
| `wms.count.manage`              | Abrir y cerrar conteos                               | Sí      | propia       | PR-026                                                                                                                                                                                                                                                                                 |
| `wms.count.execute`             | Contar existencias                                   | No      | participante | PR-027                                                                                                                                                                                                                                                                                 |
| `wms.adjustment.request`        | Solicitar un ajuste de inventario                    | No      | participante | PR-014, PR-026                                                                                                                                                                                                                                                                         |
| `wms.adjustment.approve`        | Aprobar ajustes de inventario                        | Sí      | propia       | PR-011, PR-012                                                                                                                                                                                                                                                                         |
| `wms.outbound.execute`          | Preparar, empacar y pesar                            | No      | participante | PR-027                                                                                                                                                                                                                                                                                 |
| `customs.case.read`             | Ver expedientes autorizados                          | No      | participante | PR-002, PR-005, PR-011, PR-012, PR-016, PR-019, PR-021, PR-028                                                                                                                                                                                                                         |
| `customs.case.create`           | Abrir un expediente                                  | No      | participante | PR-005, PR-028                                                                                                                                                                                                                                                                         |
| `customs.case.edit`             | Completar transporte, declaración y requisitos       | No      | participante | PR-005, PR-028                                                                                                                                                                                                                                                                         |
| `customs.case.review`           | Revisar el expediente y sus evidencias               | Sí      | propia       | PR-016, PR-028                                                                                                                                                                                                                                                                         |
| `customs.evidence.record`       | Transcribir un hecho oficial con su documento        | No      | participante | PR-005, PR-028                                                                                                                                                                                                                                                                         |
| `customs.mandate.create`        | Otorgar un mandato a un agente aduanal               | No      | participante | PR-001, PR-002, PR-030                                                                                                                                                                                                                                                                 |
| `customs.mandate.review`        | Revisar mandatos de agentes                          | Sí      | propia       | PR-016                                                                                                                                                                                                                                                                                 |
| `customs.hold.place`            | Registrar una retención                              | Sí      | propia       | PR-016, PR-028                                                                                                                                                                                                                                                                         |
| `customs.hold.lift`             | Levantar una retención                               | Sí      | propia       | PR-016, PR-028                                                                                                                                                                                                                                                                         |
| `customs.catalog.manage`        | Configurar regímenes y requisitos                    | Sí      | propia       | PR-016                                                                                                                                                                                                                                                                                 |
| `fiscal.record.read`            | Ver cálculos, evidencias y libros                    | No      | participante | PR-002, PR-011, PR-016, PR-018, PR-021, PR-028, PR-029                                                                                                                                                                                                                                 |
| `fiscal.rule.draft`             | Preparar reglas tributarias                          | No      | participante | PR-029                                                                                                                                                                                                                                                                                 |
| `fiscal.rule.approve`           | Aprobar reglas tributarias                           | Sí      | propia       | PR-016                                                                                                                                                                                                                                                                                 |
| `fiscal.liquidation.run`        | Calcular una liquidación referencial                 | No      | participante | PR-005, PR-028, PR-029                                                                                                                                                                                                                                                                 |
| `fiscal.evidence.record`        | Registrar evidencias fiscales                        | No      | participante | PR-002, PR-005, PR-018, PR-028, PR-029                                                                                                                                                                                                                                                 |
| `fiscal.evidence.review`        | Revisar evidencias y cálculos                        | Sí      | propia       | PR-016, PR-028, PR-029                                                                                                                                                                                                                                                                 |
| `fiscal.book.close`             | Cerrar libros fiscales                               | Sí      | propia       | PR-029                                                                                                                                                                                                                                                                                 |
| `erp.ledger.read`               | Ver facturas, asientos y saldos de la empresa        | No      | participante | PR-011, PR-018, PR-021, PR-029, PR-030                                                                                                                                                                                                                                                 |
| `erp.account.manage`            | Configurar cuentas, centros y reglas contables       | Sí      | propia       | PR-029                                                                                                                                                                                                                                                                                 |
| `erp.invoice.create`            | Preparar facturas administrativas                    | No      | participante | PR-018                                                                                                                                                                                                                                                                                 |
| `erp.invoice.issue`             | Emitir facturas y notas                              | Sí      | propia       | PR-018                                                                                                                                                                                                                                                                                 |
| `erp.purchase.request`          | Solicitar compras                                    | No      | participante | PR-011, PR-012, PR-022, PR-026, PR-029                                                                                                                                                                                                                                                 |
| `erp.purchase.approve`          | Aprobar compras y facturas de proveedor              | Sí      | propia       | PR-011, PR-030                                                                                                                                                                                                                                                                         |
| `erp.entry.post`                | Contabilizar y revertir asientos                     | Sí      | propia       | PR-029                                                                                                                                                                                                                                                                                 |
| `erp.period.close`              | Cerrar períodos                                      | Sí      | propia       | PR-029                                                                                                                                                                                                                                                                                 |
| `payments.evidence.create`      | Registrar un comprobante de pago                     | No      | participante | PR-001, PR-002, PR-006, PR-018                                                                                                                                                                                                                                                         |
| `payments.payment.review`       | Aprobar y aplicar pagos recibidos                    | Sí      | propia       | PR-018, PR-029                                                                                                                                                                                                                                                                         |
| `payments.bank.reconcile`       | Cargar extractos y conciliar                         | Sí      | propia       | PR-029                                                                                                                                                                                                                                                                                 |
| `payments.order.prepare`        | Preparar pagos a terceros                            | No      | participante | PR-018                                                                                                                                                                                                                                                                                 |
| `payments.order.authorize`      | Autorizar pagos a terceros                           | Sí      | propia       | PR-011, PR-030                                                                                                                                                                                                                                                                         |
| `tos.operation.read`            | Ver la operación de la terminal                      | No      | participante | PR-004, PR-023, PR-024, PR-025                                                                                                                                                                                                                                                         |
| `tos.call.manage`               | Registrar escalas                                    | No      | participante | PR-023                                                                                                                                                                                                                                                                                 |
| `tos.berth.plan`                | Planificar muelles                                   | No      | participante | PR-023                                                                                                                                                                                                                                                                                 |
| `tos.berth.approve`             | Aprobar planes de muelle                             | Sí      | propia       | PR-030                                                                                                                                                                                                                                                                                 |
| `tos.job.manage`                | Asignar equipos y trabajos                           | No      | participante | PR-023                                                                                                                                                                                                                                                                                 |
| `tos.cargo.operate`             | Registrar carga y descarga                           | No      | participante | PR-024                                                                                                                                                                                                                                                                                 |
| `tos.yard.operate`              | Ubicar y mover contenedores                          | No      | participante | PR-024                                                                                                                                                                                                                                                                                 |
| `tos.gate.book`                 | Reservar citas de camión                             | No      | participante | PR-004, PR-023                                                                                                                                                                                                                                                                         |
| `tos.gate.operate`              | Registrar entradas, salidas y pesajes                | No      | participante | PR-025                                                                                                                                                                                                                                                                                 |
| `tos.hold.place`                | Retener o levantar un contenedor                     | Sí      | propia       | PR-030                                                                                                                                                                                                                                                                                 |
| `lms.record.read`               | Ver matrículas, resultados y competencias            | No      | participante | PR-008, PR-009, PR-010, PR-011, PR-012, PR-026, PR-030                                                                                                                                                                                                                                 |
| `lms.course.author`             | Escribir cursos y evaluaciones                       | No      | participante | PR-009, PR-010                                                                                                                                                                                                                                                                         |
| `lms.course.publish`            | Publicar una versión                                 | No      | participante | PR-010                                                                                                                                                                                                                                                                                 |
| `lms.enrollment.manage`         | Matricular personas                                  | No      | participante | PR-010, PR-030                                                                                                                                                                                                                                                                         |
| `lms.attempt.grade`             | Calificar evaluaciones                               | No      | participante | PR-009                                                                                                                                                                                                                                                                                 |
| `lms.certificate.revoke`        | Revocar constancias                                  | No      | participante | PR-010                                                                                                                                                                                                                                                                                 |
| `lms.competency.validate`       | Validar o revocar competencias                       | Sí      | propia       | PR-011, PR-026, PR-030                                                                                                                                                                                                                                                                 |

## Anexo G. Conflictos de roles

| Perfil A | Perfil B | Motivo                                                                 |
| -------- | -------- | ---------------------------------------------------------------------- |
| PR-011   | PR-019   | Quien entrega no autoriza la salida                                    |
| PR-012   | PR-019   | Quien entrega no autoriza la salida                                    |
| PR-016   | PR-019   | Quien entrega no levanta retenciones                                   |
| PR-011   | PR-016   | Quien justifica una condición no autoriza la salida                    |
| PR-012   | PR-016   | Quien justifica una condición no autoriza la salida                    |
| PR-011   | PR-027   | Quien cuenta no aprueba el ajuste                                      |
| PR-012   | PR-027   | Quien cuenta no aprueba el ajuste                                      |
| PR-026   | PR-027   | Quien cuenta no aprueba el ajuste                                      |
| PR-011   | PR-018   | Quien prepara un pago no lo autoriza                                   |
| PR-018   | PR-030   | Quien prepara un pago no lo autoriza                                   |
| PR-005   | PR-028   | Quien prepara el expediente no lo revisa                               |
| PR-015   | PR-016   | Quien prepara un título no lo emite                                    |
| PR-011   | PR-021   | La auditoría no participa en la operación                              |
| PR-012   | PR-021   | La auditoría no participa en la operación                              |
| PR-013   | PR-021   | La auditoría no participa en la operación                              |
| PR-014   | PR-021   | La auditoría no participa en la operación                              |
| PR-015   | PR-021   | La auditoría no participa en la operación                              |
| PR-016   | PR-021   | La auditoría no participa en la operación                              |
| PR-017   | PR-021   | La auditoría no participa en la operación                              |
| PR-018   | PR-021   | La auditoría no participa en la operación                              |
| PR-019   | PR-021   | La auditoría no participa en la operación                              |
| PR-020   | PR-021   | La auditoría no participa en la operación                              |
| PR-021   | PR-022   | La auditoría no participa en la operación                              |
| PR-021   | PR-026   | La auditoría no participa en la operación                              |
| PR-021   | PR-027   | La auditoría no participa en la operación                              |
| PR-021   | PR-028   | La auditoría no participa en la operación                              |
| PR-021   | PR-029   | La auditoría no participa en la operación                              |
| PR-031   | PR-033   | El acceso a la infraestructura se separa del gobierno de la plataforma |
| PR-033   | PR-034   | El acceso a la infraestructura se separa del gobierno de la plataforma |

## Anexo H. Tipos documentales

Copia de `apps/api/seeds/tipos-documentales.csv`: **144 tipos**, 18 por motor. Las migraciones agregan tipos internos, como `AGD-AGD-DOC-JUR-001` para el dictamen jurídico.

| Código                | Motor | Nombre                                                 | Sensibilidad | Exige vigencia |
| --------------------- | ----- | ------------------------------------------------------ | ------------ | -------------- |
| `AGD-LEV-MKT-001`     | MKT   | Alta de comprador y prestador                          | confidencial | No             |
| `AGD-LEV-MKT-002`     | MKT   | Catálogo de servicios y publicación                    | publico      | No             |
| `AGD-LEV-MKT-003`     | MKT   | Tarifario y ofertas                                    | interno      | No             |
| `AGD-LEV-MKT-004`     | MKT   | Solicitud RFQ                                          | interno      | No             |
| `AGD-LEV-MKT-005`     | MKT   | Cotización y desglose                                  | interno      | No             |
| `AGD-LEV-MKT-006`     | MKT   | Carrito multivendedor                                  | interno      | No             |
| `AGD-LEV-MKT-007`     | MKT   | Orden padre                                            | interno      | No             |
| `AGD-LEV-MKT-008`     | MKT   | Subórdenes por prestador                               | interno      | No             |
| `AGD-LEV-MKT-009`     | MKT   | Orden de servicio y aceptación                         | interno      | No             |
| `AGD-LEV-MKT-010`     | MKT   | Conformidad de ejecución                               | interno      | No             |
| `AGD-LEV-MKT-011`     | MKT   | Evidencia de pago aportada                             | confidencial | No             |
| `AGD-LEV-MKT-012`     | MKT   | Regla y cálculo de comisión                            | interno      | No             |
| `AGD-LEV-MKT-013`     | MKT   | Liquidación por prestador                              | interno      | No             |
| `AGD-LEV-MKT-014`     | MKT   | Reclamos y controversias                               | interno      | No             |
| `AGD-LEV-MKT-015`     | MKT   | Pago parcial y saldo                                   | interno      | No             |
| `AGD-LEV-MKT-016`     | MKT   | Valoración y moderación                                | interno      | No             |
| `AGD-LEV-MKT-017`     | MKT   | Ticket de soporte                                      | interno      | No             |
| `AGD-LEV-MKT-018`     | MKT   | Reporte comercial y KPI                                | interno      | No             |
| `AGD-AGD-DOC-INF-001` | AGD   | Registro del depositante / cliente                     | confidencial | No             |
| `AGD-AGD-DOC-INF-002` | AGD   | Mandato, autorización y poderes                        | confidencial | Sí             |
| `AGD-AGD-DOC-INF-003` | AGD   | Solicitud de servicio / RFQ                            | interno      | No             |
| `AGD-AGD-DOC-INF-004` | AGD   | Contrato de depósito                                   | confidencial | Sí             |
| `AGD-AGD-DOC-INF-005` | AGD   | Prealerta y orden de ingreso                           | interno      | No             |
| `AGD-AGD-DOC-INF-006` | AGD   | Acta de recepción de mercancía                         | interno      | No             |
| `AGD-AGD-DOC-INF-007` | AGD   | Inventario inicial y detalle de lotes                  | interno      | No             |
| `AGD-AGD-DOC-INF-008` | AGD   | Reporte de inspección y condición                      | interno      | No             |
| `AGD-AGD-DOC-INF-009` | AGD   | Constancia de custodia y ubicación                     | interno      | No             |
| `AGD-AGD-DOC-INF-010` | AGD   | Certificado de depósito                                | confidencial | No             |
| `AGD-AGD-DOC-INF-011` | AGD   | Bono de prenda / garantía                              | confidencial | No             |
| `AGD-AGD-DOC-INF-012` | AGD   | Orden de servicio AGD                                  | interno      | No             |
| `AGD-AGD-DOC-INF-013` | AGD   | Tarifas, cotización y facturación administrativa       | interno      | No             |
| `AGD-AGD-DOC-INF-014` | AGD   | Acta de diferencias e incidencias                      | interno      | No             |
| `AGD-AGD-DOC-INF-015` | AGD   | Orden de despacho / retiro                             | interno      | No             |
| `AGD-AGD-DOC-INF-016` | AGD   | Checklist de liberación y entrega                      | interno      | No             |
| `AGD-AGD-DOC-INF-017` | AGD   | Acta de entrega, salida y cierre                       | interno      | No             |
| `AGD-AGD-DOC-INF-018` | AGD   | Evidencias, anexos, trazabilidad y auditoría           | interno      | No             |
| `AGD-WMS-DOC-INF-001` | WMS   | Maestro de almacenes y ubicaciones                     | interno      | No             |
| `AGD-WMS-DOC-INF-002` | WMS   | ASN / prealerta                                        | interno      | No             |
| `AGD-WMS-DOC-INF-003` | WMS   | EIR y acta de recepción                                | interno      | No             |
| `AGD-WMS-DOC-INF-004` | WMS   | Registro de conteo y discrepancias                     | interno      | No             |
| `AGD-WMS-DOC-INF-005` | WMS   | Etiqueta de unidad logística                           | interno      | No             |
| `AGD-WMS-DOC-INF-006` | WMS   | Acta de cuarentena y revisión                          | interno      | No             |
| `AGD-WMS-DOC-INF-007` | WMS   | Orden y confirmación putaway                           | interno      | No             |
| `AGD-WMS-DOC-INF-008` | WMS   | Registro de traslado interno                           | interno      | No             |
| `AGD-WMS-DOC-INF-009` | WMS   | Kardex por propietario y lote                          | interno      | No             |
| `AGD-WMS-DOC-INF-010` | WMS   | Registro de reserva                                    | interno      | No             |
| `AGD-WMS-DOC-INF-011` | WMS   | Hoja de conteo ciego y reconteo                        | interno      | No             |
| `AGD-WMS-DOC-INF-012` | WMS   | Acta de ajuste autorizado                              | interno      | No             |
| `AGD-WMS-DOC-INF-013` | WMS   | Orden de picking FIFO/FEFO                             | interno      | No             |
| `AGD-WMS-DOC-INF-014` | WMS   | Lista de empaque / packing                             | interno      | No             |
| `AGD-WMS-DOC-INF-015` | WMS   | Registro de staging y pesaje                           | interno      | No             |
| `AGD-WMS-DOC-INF-016` | WMS   | Orden AGD y checklist de expedición                    | interno      | No             |
| `AGD-WMS-DOC-INF-017` | WMS   | Registro de expedición y devolución                    | interno      | No             |
| `AGD-WMS-DOC-INF-018` | WMS   | Bitácora de conservación y conciliación                | interno      | No             |
| `AGD-TOS-DOC-INF-001` | TOS   | Registro de escala y agenda ETA/ETD                    | interno      | No             |
| `AGD-TOS-DOC-INF-002` | TOS   | Plan de atraque y asignación de muelles                | interno      | No             |
| `AGD-TOS-DOC-INF-003` | TOS   | Plan de grúas y órdenes de trabajo                     | interno      | No             |
| `AGD-TOS-DOC-INF-004` | TOS   | Bay plan y plan de estiba                              | interno      | No             |
| `AGD-TOS-DOC-INF-005` | TOS   | Manifiesto y BL aportados                              | interno      | No             |
| `AGD-TOS-DOC-INF-006` | TOS   | Registro de carga y descarga                           | interno      | No             |
| `AGD-TOS-DOC-INF-007` | TOS   | Ficha del contenedor                                   | interno      | No             |
| `AGD-TOS-DOC-INF-008` | TOS   | Mapa de patio y capacidad                              | interno      | No             |
| `AGD-TOS-DOC-INF-009` | TOS   | Orden de reserva y movimiento                          | interno      | No             |
| `AGD-TOS-DOC-INF-010` | TOS   | Inspección y bitácora de equipos                       | interno      | Sí             |
| `AGD-TOS-DOC-INF-011` | TOS   | Registro reefer y alarmas (extensión)                  | interno      | No             |
| `AGD-TOS-DOC-INF-012` | TOS   | Cita de camión y cupo gate                             | interno      | No             |
| `AGD-TOS-DOC-INF-013` | TOS   | Registro gate-in y verificación                        | interno      | No             |
| `AGD-TOS-DOC-INF-014` | TOS   | Comprobante de pesaje                                  | interno      | No             |
| `AGD-TOS-DOC-INF-015` | TOS   | EIR y registro gate-out                                | interno      | No             |
| `AGD-TOS-DOC-INF-016` | TOS   | Orden de transferencia terminal-AGD                    | interno      | No             |
| `AGD-TOS-DOC-INF-017` | TOS   | Acta de recepción y discrepancias                      | interno      | No             |
| `AGD-TOS-DOC-INF-018` | TOS   | Expediente de restricciones, acuses y cierre           | interno      | No             |
| `AGD-LMS-DOC-INF-001` | LMS   | Ficha de academia e instructor                         | interno      | No             |
| `AGD-LMS-DOC-INF-002` | LMS   | Ficha de curso y programa                              | publico      | No             |
| `AGD-LMS-DOC-INF-003` | LMS   | Contenidos y versión de lección                        | interno      | No             |
| `AGD-LMS-DOC-INF-004` | LMS   | Acta de revisión y publicación                         | interno      | No             |
| `AGD-LMS-DOC-INF-005` | LMS   | Orden y evidencia comercial                            | interno      | No             |
| `AGD-LMS-DOC-INF-006` | LMS   | Registro de matrícula                                  | interno      | No             |
| `AGD-LMS-DOC-INF-007` | LMS   | Registro de cohorte y cupos                            | interno      | No             |
| `AGD-LMS-DOC-INF-008` | LMS   | Registro de progreso                                   | interno      | No             |
| `AGD-LMS-DOC-INF-009` | LMS   | Banco de preguntas versionado                          | interno      | No             |
| `AGD-LMS-DOC-INF-010` | LMS   | Acta de intento y evaluación                           | restringido  | No             |
| `AGD-LMS-DOC-INF-011` | LMS   | Registro de calificación y revisión                    | restringido  | No             |
| `AGD-LMS-DOC-INF-012` | LMS   | Rúbrica de evaluación práctica                         | interno      | No             |
| `AGD-LMS-DOC-INF-013` | LMS   | Evidencia de práctica supervisada                      | restringido  | No             |
| `AGD-LMS-DOC-INF-014` | LMS   | Constancia de formación verificable                    | interno      | No             |
| `AGD-LMS-DOC-INF-015` | LMS   | Acta de revocación de constancia                       | interno      | No             |
| `AGD-LMS-DOC-INF-016` | LMS   | Matriz puesto-competencia-curso                        | interno      | No             |
| `AGD-LMS-DOC-INF-017` | LMS   | Plan de recertificación y alertas                      | interno      | No             |
| `AGD-LMS-DOC-INF-018` | LMS   | Reporte académico y conciliación                       | interno      | No             |
| `AGD-ERP-DOC-INF-001` | ERP   | Maestro de clientes y proveedores                      | confidencial | No             |
| `AGD-ERP-DOC-INF-002` | ERP   | Solicitud y cotización comercial                       | confidencial | No             |
| `AGD-ERP-DOC-INF-003` | ERP   | Contrato y orden de servicio                           | confidencial | No             |
| `AGD-ERP-DOC-INF-004` | ERP   | Orden de compra y abastecimiento                       | confidencial | No             |
| `AGD-ERP-DOC-INF-005` | ERP   | Recepción administrativa y conformidad                 | confidencial | No             |
| `AGD-ERP-DOC-INF-006` | ERP   | Factura administrativa emitida                         | confidencial | No             |
| `AGD-ERP-DOC-INF-007` | ERP   | Nota de débito y nota de crédito                       | confidencial | No             |
| `AGD-ERP-DOC-INF-008` | ERP   | Recibo y comprobante de cobro                          | confidencial | No             |
| `AGD-ERP-DOC-INF-009` | ERP   | Orden de pago y egreso                                 | confidencial | No             |
| `AGD-ERP-DOC-INF-010` | ERP   | Conciliación bancaria                                  | confidencial | No             |
| `AGD-ERP-DOC-INF-011` | ERP   | Comprobante contable / asiento                         | confidencial | No             |
| `AGD-ERP-DOC-INF-012` | ERP   | Presupuesto y centro de costo                          | confidencial | No             |
| `AGD-ERP-DOC-INF-013` | ERP   | Liquidación de comisiones y tarifas                    | confidencial | No             |
| `AGD-ERP-DOC-INF-014` | ERP   | Activo fijo y mantenimiento administrativo             | confidencial | No             |
| `AGD-ERP-DOC-INF-015` | ERP   | Nómina y soporte laboral interno                       | restringido  | No             |
| `AGD-ERP-DOC-INF-016` | ERP   | Reporte financiero y KPI                               | confidencial | No             |
| `AGD-ERP-DOC-INF-017` | ERP   | Evidencias, anexos y expediente contable               | confidencial | No             |
| `AGD-ERP-DOC-INF-018` | ERP   | Cierre contable, revisión y auditoría                  | confidencial | No             |
| `AGD-SID-DOC-INF-001` | SID   | Mandato, RIF y habilitación del recinto                | confidencial | Sí             |
| `AGD-SID-DOC-INF-002` | SID   | Expediente aduanero local                              | confidencial | No             |
| `AGD-SID-DOC-INF-003` | SID   | Manifiesto de carga                                    | confidencial | No             |
| `AGD-SID-DOC-INF-004` | SID   | BL máster / house                                      | confidencial | No             |
| `AGD-SID-DOC-INF-005` | SID   | Factura comercial                                      | confidencial | No             |
| `AGD-SID-DOC-INF-006` | SID   | Lista de empaque                                       | confidencial | No             |
| `AGD-SID-DOC-INF-007` | SID   | Certificado de origen                                  | confidencial | Sí             |
| `AGD-SID-DOC-INF-008` | SID   | Seguro y flete                                         | confidencial | Sí             |
| `AGD-SID-DOC-INF-009` | SID   | Prealerta, EIR y acta de recepción                     | confidencial | No             |
| `AGD-SID-DOC-INF-010` | SID   | Acta de discrepancia y localización                    | confidencial | No             |
| `AGD-SID-DOC-INF-011` | SID   | DUA referencial y partidas                             | confidencial | No             |
| `AGD-SID-DOC-INF-012` | SID   | Declaración y acuse oficial aportado                   | confidencial | No             |
| `AGD-SID-DOC-INF-013` | SID   | Permisos, licencias y certificados sanitarios          | confidencial | Sí             |
| `AGD-SID-DOC-INF-014` | SID   | Soportes de régimen y garantías                        | confidencial | Sí             |
| `AGD-SID-DOC-INF-015` | SID   | Liquidación referencial y liquidación oficial aportada | confidencial | No             |
| `AGD-SID-DOC-INF-016` | SID   | Comprobante de pago y retenciones                      | confidencial | No             |
| `AGD-SID-DOC-INF-017` | SID   | Evidencias de reconocimiento y levante aportado        | confidencial | No             |
| `AGD-SID-DOC-INF-018` | SID   | Checklist de despacho, acta de entrega y cierre        | confidencial | No             |
| `AGD-SEN-DOC-INF-001` | SEN   | RIF, datos del contribuyente y verificación            | confidencial | Sí             |
| `AGD-SEN-DOC-INF-002` | SEN   | Expediente fiscal del contribuyente                    | confidencial | No             |
| `AGD-SEN-DOC-INF-003` | SEN   | Mandato, representación y autorizaciones               | confidencial | Sí             |
| `AGD-SEN-DOC-INF-004` | SEN   | Calendario de obligaciones tributarias                 | confidencial | No             |
| `AGD-SEN-DOC-INF-005` | SEN   | Reglas tributarias y parametrización                   | confidencial | No             |
| `AGD-SEN-DOC-INF-006` | SEN   | Factura administrativa y evidencia fiscal              | confidencial | No             |
| `AGD-SEN-DOC-INF-007` | SEN   | Nota de débito y nota de crédito                       | confidencial | No             |
| `AGD-SEN-DOC-INF-008` | SEN   | Comprobante de pago y soporte bancario                 | confidencial | No             |
| `AGD-SEN-DOC-INF-009` | SEN   | Comprobante de retención IVA                           | confidencial | No             |
| `AGD-SEN-DOC-INF-010` | SEN   | Comprobante de retención ISLR                          | confidencial | No             |
| `AGD-SEN-DOC-INF-011` | SEN   | Libro de compras                                       | confidencial | No             |
| `AGD-SEN-DOC-INF-012` | SEN   | Libro de ventas                                        | confidencial | No             |
| `AGD-SEN-DOC-INF-013` | SEN   | Declaración y acuse de IVA                             | confidencial | No             |
| `AGD-SEN-DOC-INF-014` | SEN   | Declaración y acuse de ISLR                            | confidencial | No             |
| `AGD-SEN-DOC-INF-015` | SEN   | Declaración y soporte de IGTF / otros tributos         | confidencial | No             |
| `AGD-SEN-DOC-INF-016` | SEN   | Requerimientos, providencias y respuestas              | confidencial | No             |
| `AGD-SEN-DOC-INF-017` | SEN   | Conciliación fiscal con ERP y cuentas por pagar/cobrar | confidencial | No             |
| `AGD-SEN-DOC-INF-018` | SEN   | Checklist de cierre fiscal, archivo y auditoría        | confidencial | No             |

## Anexo I. Migraciones

| Migración                               | Contenido                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| `0001_base.sql`                         | Esquemas, roles, funciones de contexto, `register_table`, inalterabilidad                 |
| `0002_identidad.sql`                    | Usuarios, organizaciones, membresías, sesiones, MFA, roles y permisos                     |
| `0003_documentos_operacion.sql`         | Documentos, versiones, vínculos, bitácora, outbox, inbox, trabajos                        |
| `0004_recovery_rate_limits.sql`         | Recuperación de cuenta y límites de intentos                                              |
| `0005_authorization_evidence.sql`       | Habilitaciones de recintos con evidencia documental                                       |
| `0006_cross_access_detection.sql`       | Detección de acceso cruzado e incidentes                                                  |
| `0007_market_catalog.sql`               | Categorías, perfiles de prestador, publicaciones, ofertas, precios                        |
| `0008_market_purchasing.sql`            | RFQ, cotizaciones, carrito, pedidos y subpedidos                                          |
| `0009_support_help.sql`                 | Tickets, mensajes, SLA y artículos de ayuda                                               |
| `0010_agd_inbound_setup.sql`            | Recintos AGD, contratos, tarifas y órdenes de ingreso                                     |
| `0011_agd_reception.sql`                | Recepción, conteo ciego, HU, lotes, custodia, actas, almacenes                            |
| `0012_custody_followup.sql`             | Discrepancias, cierre y conciliación de custodia                                          |
| `0013_custody_reservations_charges.sql` | Reservas de custodia y cargos por tramos                                                  |
| `0014_customs_cases.sql`                | Mandatos, expedientes, HBL y vínculos custodia–expediente                                 |
| `0015_customs_operations.sql`           | Regímenes, requisitos, manifiestos, declaraciones, eventos oficiales, retenciones         |
| `0016_fiscal.sql`                       | Reglas, liquidaciones, evidencias, obligaciones y requerimientos                          |
| `0017_release.sql`                      | Órdenes de salida, rondas de condiciones, autorizaciones, actas, pases y reversiones      |
| `0018_erp.sql`                          | Cuentas, períodos, facturas, pagos, asientos y conciliación bancaria                      |
| `0019_erp_records.sql`                  | Libros fiscales, retenciones, títulos, prendas, comisiones, reseñas y disputas            |
| `0020_procurement.sql`                  | Proveedores, requisiciones, órdenes de compra, facturas de proveedor, pagos y presupuesto |
| `0021_tos.sql`                          | Terminales, muelles, escalas, planes de atraque, equipos, inspecciones y trabajos         |
| `0022_yard.sql`                         | Bloques de patio, estiba, visitas de contenedor y movimientos                             |
| `0023_gate.sql`                         | Franjas, citas, cruces de puerta, pesajes, EIR y retenciones                              |
| `0024_transfers.sql`                    | Transferencias terminal → AGD e ingresos por transferencia                                |
| `0025_lms.sql`                          | Cursos versionados, lecciones, cohortes y matrículas                                      |
| `0026_learning.sql`                     | Compra de plazas y avance por lección                                                     |
| `0027_assessments.sql`                  | Banco de preguntas, intentos y calificación                                               |
| `0028_certificates.sql`                 | Constancias PDF con QR y competencias                                                     |
| `0029_competency_matrix.sql`            | Matriz de puestos y requisitos de competencia por permiso                                 |
| `0030_reports.sql`                      | Reportes con fecha de corte y exportaciones                                               |
| `0031_reconciliation.sql`               | Conciliaciones nocturnas entre dominios                                                   |
| `0032_pilots.sql`                       | Informe del piloto y decisiones de aceptación                                             |
| `0033_custody_inspections.sql`          | Inspecciones de custodia                                                                  |
| `0034_market_port_directory.sql`        | Directorio de instalaciones del puerto para el mapa                                       |

## Anexo J. Eventos de dominio y de auditoría

Nombres que aparecen en el código de la API con la forma `dominio.entidad.hecho`. Incluye eventos de outbox (que reciben consumidores) y acciones que solo se registran en la bitácora; los segundos no tienen consumidor.

| Dominio    | Eventos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agd`      | `agd.charge.approved`, `agd.charge.calculated`, `agd.contract.activated`, `agd.contract.drafted`, `agd.contract.submitted`, `agd.contract.updated`, `agd.custody.inspected`, `agd.custody.reconciled`, `agd.custody.reservation_released`, `agd.custody.reserved`, `agd.gate.held`, `agd.inbound.arrived`, `agd.inbound.authorized`, `agd.inbound.closed`, `agd.inbound.created`, `agd.inbound.updated`, `agd.pledge.released`, `agd.reception.confirmed`, `agd.reception.pdf`, `agd.reception.pdf_download`, `agd.reception.pdf_generated`, `agd.reception.signed`, `agd.reception.signed_attached`, `agd.release.blocked`, `agd.site.created`, `agd.site.updated` |
| `customs`  | `customs.case.observed`, `customs.evidence.reviewed`, `customs.hold.lifted`, `customs.hold.placed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `docs`     | `docs.evidence.expired`, `docs.evidence.expiring`, `docs.evidence.observed`, `docs.evidence.revoked`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `document` | `document.grant.create`, `document.grant.revoke`, `document.version.create`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `erp`      | `erp.bill.approved`, `erp.entry.posted`, `erp.invoice.issued`, `erp.payment.approved`, `erp.period.closed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `fiscal`   | `fiscal.evidence.reviewed`, `fiscal.evidence.revoked`, `fiscal.obligation.due`, `fiscal.obligation.overdue`, `fiscal.reference.shared`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `identity` | `identity.authorization.reviewed`, `identity.authorization.submitted`, `identity.cross_access.detected`, `identity.organization.reviewed`, `identity.organization.submitted`, `identity.recovery.requested`                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `lms`      | `lms.certificate.cancel`, `lms.certificate.download`, `lms.certificate.expired`, `lms.certificate.issue`, `lms.certificate.issued`, `lms.certificate.requested`, `lms.certificate.revoked`, `lms.competency.expired`, `lms.competency.revoked`, `lms.competency.validated`, `lms.enrollment.completed`, `lms.enrollment.request`, `lms.enrollment.requested`, `lms.question.saved`                                                                                                                                                                                                                                                                                  |
| `market`   | `market.availability.update`, `market.category.create`, `market.category.update`, `market.listing.create`, `market.listing.published`, `market.listing.rejected`, `market.listing.submitted`, `market.listing.suspended`, `market.listing.update`, `market.order.confirmed`, `market.price.activate`, `market.price.create`, `market.quotation.accepted`, `market.quotation.issued`, `market.rfq.cancel`, `market.rfq.invited`, `market.seller.create`, `market.seller.update`, `market.seller_order.cancelled`, `market.seller_order.fulfilled`, `market.settlement.reviewed`                                                                                      |
| `ops`      | `ops.help.create`, `ops.help.publish`, `ops.help.update`, `ops.help.withdraw`, `ops.incident.critical`, `ops.reconciliation.explained`, `ops.report.generate`, `ops.report.requested`, `ops.support.message`, `ops.support.note`, `ops.support.opened`, `ops.support.replied`, `ops.support.requester_replied`, `ops.support.updated`                                                                                                                                                                                                                                                                                                                               |
| `tos`      | `tos.call.rescheduled`, `tos.hold.placed`, `tos.transfer.departed`, `tos.transfer.intake`, `tos.transfer.reception`, `tos.transfer.reconciled`, `tos.visit.changed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `wms`      | `wms.receipt.counted`, `wms.receipt.recounted`, `wms.reservation.expired`, `wms.stock.putaway`, `wms.stock.quarantined`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Además, las acciones de liberación se componen en tiempo de ejecución como `agd.release.` + comando (`request`, `evaluate`, `authorize`, `prepare`, `deliver`, `exit`, `revert`, `cancel`...), por eso no aparecen como texto literal.

Total literal: 114 nombres.

## Anexo K. Rutas de la interfaz

**71 páginas:** 14 públicas y 57 privadas.

| Ruta                                  | Ámbito  |
| ------------------------------------- | ------- |
| `/`                                   | Pública |
| `/agd/[slug]`                         | Pública |
| `/ayuda`                              | Pública |
| `/ayuda/[slug]`                       | Pública |
| `/buscar`                             | Pública |
| `/carrito`                            | Pública |
| `/categorias/[slug]`                  | Pública |
| `/conectarse`                         | Pública |
| `/constancias`                        | Pública |
| `/constancias/[code]`                 | Pública |
| `/cursos`                             | Pública |
| `/cursos/[slug]`                      | Pública |
| `/registro`                           | Pública |
| `/servicios/[slug]`                   | Pública |
| `/app`                                | Privada |
| `/app/academia`                       | Privada |
| `/app/administracion`                 | Privada |
| `/app/aduanas`                        | Privada |
| `/app/aduanas/coordinacion`           | Privada |
| `/app/agd/auditoria`                  | Privada |
| `/app/agd/comercial`                  | Privada |
| `/app/agd/conciliacion`               | Privada |
| `/app/agd/custodia`                   | Privada |
| `/app/agd/despacho`                   | Privada |
| `/app/agd/finanzas`                   | Privada |
| `/app/agd/gate`                       | Privada |
| `/app/agd/gerencia`                   | Privada |
| `/app/agd/hse`                        | Privada |
| `/app/agd/juridico`                   | Privada |
| `/app/agd/operaciones`                | Privada |
| `/app/agd/recepcion`                  | Privada |
| `/app/agd/reservas`                   | Privada |
| `/app/agd/titulos`                    | Privada |
| `/app/aprendizaje`                    | Privada |
| `/app/carrito`                        | Privada |
| `/app/compras`                        | Privada |
| `/app/conciliaciones`                 | Privada |
| `/app/configuracion`                  | Privada |
| `/app/depositos`                      | Privada |
| `/app/documentos`                     | Privada |
| `/app/documentos/[id]`                | Privada |
| `/app/erp`                            | Privada |
| `/app/erp/abastecimiento`             | Privada |
| `/app/erp/contabilidad`               | Privada |
| `/app/favoritos`                      | Privada |
| `/app/garantias`                      | Privada |
| `/app/incidentes`                     | Privada |
| `/app/instructor`                     | Privada |
| `/app/logistica`                      | Privada |
| `/app/moderacion`                     | Privada |
| `/app/notificaciones`                 | Privada |
| `/app/organizacion`                   | Privada |
| `/app/overview`                       | Privada |
| `/app/paneles`                        | Privada |
| `/app/perfiles/[code]`                | Privada |
| `/app/piloto`                         | Privada |
| `/app/revision-documental`            | Privada |
| `/app/soporte`                        | Privada |
| `/app/soporte/articulos`              | Privada |
| `/app/ti`                             | Privada |
| `/app/tos/gate`                       | Privada |
| `/app/tos/patio`                      | Privada |
| `/app/tos/plan`                       | Privada |
| `/app/transferencias`                 | Privada |
| `/app/transporte`                     | Privada |
| `/app/ventas`                         | Privada |
| `/app/ventas/cotizaciones`            | Privada |
| `/app/ventas/pedidos`                 | Privada |
| `/app/wms/operacion`                  | Privada |
| `/app/wms/recepciones/[id]/etiquetas` | Privada |
| `/app/wms/supervisor`                 | Privada |

## Anexo L. Contratos compartidos (`@repo/contracts`)

Esquemas Zod usados por la web y la API, más rutas, permisos y errores.

| Área        | Archivos                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `(raíz)`    | `platform-routes.ts`                                                                                                                                                            |
| `agd`       | `followup-routes.ts`, `followup.ts`, `operations-routes.ts`, `operations.ts`, `reception-routes.ts`, `reception.ts`, `release-routes.ts`, `release.ts`, `routes.ts`, `setup.ts` |
| `common`    | `errors.ts`, `ids.ts`, `money.ts`, `page.ts`, `problem.ts`                                                                                                                      |
| `customs`   | `cases.ts`, `operation-routes.ts`, `operations.ts`, `routes.ts`                                                                                                                 |
| `documents` | `authorizations.ts`, `documents.ts`, `organization-review.ts`                                                                                                                   |
| `erp`       | `procurement-routes.ts`, `procurement.ts`, `records.ts`, `routes.ts`                                                                                                            |
| `fiscal`    | `records.ts`, `routes.ts`                                                                                                                                                       |
| `identity`  | `auth.ts`, `catalogs.ts`, `grants.ts`, `members.ts`, `organization-routes.ts`, `organizations.ts`, `recintos.ts`, `recovery.ts`, `role-homes.ts`                                |
| `lms`       | `certificates.ts`, `courses.ts`, `exams.ts`                                                                                                                                     |
| `market`    | `catalog.ts`, `purchase-routes.ts`, `purchasing.ts`, `routes.ts`                                                                                                                |
| `ops`       | `dashboards.ts`, `operations.ts`, `pilots.ts`, `reconciliation.ts`, `reports.ts`, `support-routes.ts`, `support.ts`                                                             |
| `system`    | `health.ts`                                                                                                                                                                     |
| `tos`       | `gate-routes.ts`, `gate.ts`, `plan.ts`, `routes.ts`, `transfer-routes.ts`, `transfers.ts`, `yard-routes.ts`, `yard.ts`                                                          |

## Anexo M. Glosario

| Término            | Significado                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| AGD                | Almacén General de Depósito: custodia mercancía de terceros y responde por ella                                                |
| Acta de recepción  | Documento que fija lo contado, las diferencias y los daños al recibir; su firma traslada la responsabilidad de custodia        |
| Acta de entrega    | Documento de la salida, ligado a la autorización y a la última ronda de condiciones                                            |
| Bitácora           | Registro de solo inserción de todas las acciones, sellado en cadena cada 15 minutos                                            |
| BL, MBL, HBL       | Conocimiento de embarque; máster (de la naviera) e hijo (del consolidador)                                                     |
| Clase de acceso    | Regla de visibilidad de una tabla: catálogo, propia, bilateral, compartida, delegada, publicable, usuario, interna o auditoría |
| Concesión          | Acceso temporal, acotado a recurso y acción, otorgado por la dueña del registro                                                |
| Contraparte        | La empresa cliente de un registro (`counterparty_org_id`)                                                                      |
| Custodia           | Responsabilidad jurídica del AGD sobre un saldo de mercancía de un depositante                                                 |
| Desconocido        | Resultado de una condición cuando falta el dato o el módulo no respondió; nunca libera                                         |
| EIR                | Acta de intercambio de equipo: estado del contenedor, precinto y daños al cruzar la puerta                                     |
| EligibilityCheck   | Contrato con el que cada módulo aporta su condición a la liberación                                                            |
| Expediente         | Registro interno que reúne documentos, estados y revisiones aduaneras de una operación                                         |
| FEFO / FIFO        | Salida por vencimiento más próximo / por orden de ingreso                                                                      |
| GOB-DEMO-001       | Caso de aceptación con cifras sintéticas que recorre todos los motores                                                         |
| HU / LPN           | Unidad de manejo (pallet, bulto, caja) / su etiqueta única Code 128                                                            |
| Idempotencia       | Repetir la misma petición con la misma clave devuelve el mismo resultado sin duplicar efectos                                  |
| ISO 6346           | Norma de identificación de contenedores con dígito de control                                                                  |
| Kardex             | Historia de movimientos de inventario; el saldo es su suma                                                                     |
| Levante            | Autorización aduanera de salida; aquí solo se transcribe y revisa, con su saldo por cantidad                                   |
| Mandato            | Poder del importador a un agente aduanal, con facultades y vigencia, que abre su acceso al expediente                          |
| MFA / TOTP         | Segundo factor de autenticación con códigos temporales                                                                         |
| Outbox / inbox     | Tablas que garantizan la entrega de eventos «al menos una vez» sin duplicar efectos                                            |
| Prenda             | Garantía de un acreedor sobre un certificado de depósito; mientras está vigente bloquea la condición J                         |
| Recinto            | Lugar físico habilitado donde opera una organización                                                                           |
| RFQ                | Solicitud de cotización a uno o varios prestadores                                                                             |
| RLS                | Seguridad por filas de PostgreSQL; aquí forzada en 203 de 204 tablas                                                           |
| Ronda              | Evaluación completa y guardada de las ocho condiciones en un momento dado                                                      |
| RPO / RTO          | Pérdida máxima de datos admitida / tiempo máximo para volver a operar                                                          |
| Subpedido          | Parte de un pedido que corresponde a un prestador; es lo único que el prestador ve                                             |
| TEU                | Unidad de capacidad equivalente a un contenedor de 20 pies; nunca se suma con bultos                                           |
| TOS                | Sistema operativo de terminal: buques, muelles, patio y puertas                                                                |
| WMS                | Sistema de gestión de almacén: qué hay, cuánto y dónde                                                                         |
| `withOrganization` | Mecanismo auditado y en lista blanca para escribir en el contexto de la contraparte                                            |

---

_Fin del libro. Cifras de los anexos generadas el 21 de diciembre de 2026 a partir del código del repositorio y de una base PostgreSQL 18 migrada con las 34 migraciones._
