import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

function day(offset: number) {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

async function openModule(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "Menú de trabajo" });
  if (
    (await menu.isVisible()) &&
    (await menu.getAttribute("aria-expanded")) === "false"
  ) {
    await menu.click();
  }
  await page
    .getByRole("navigation", { name: "Espacio de trabajo" })
    .getByRole("link", { name, exact: true })
    .click();
}

test("un subpedido de depósito llega a una orden autorizada y el almacén muestra sus ubicaciones", async ({
  browser,
  page,
}, testInfo) => {
  test.setTimeout(150_000);
  const project = testInfo.project.name;
  const actor = (role: string) => `e2e.e3.${role}.${project}`;
  const customer = "Cliente de depósito " + project;
  await signIn(page, actor("gerente"), true);
  await page
    .getByRole("combobox", { name: "Recinto", exact: true })
    .selectOption({ label: "Recinto de depósito" });
  await page.getByLabel("Capacidad de ingreso").fill("100");
  await page
    .getByRole("combobox", { name: "Unidad de capacidad", exact: true })
    .selectOption("PAL");
  await page.getByRole("button", { name: "Configurar recinto" }).click();
  await expect(page.getByText(/Habilitación vigente/)).toBeVisible();

  const contexts = await Promise.all([
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
    browser.newContext(testInfo.project.use),
  ]);
  try {
    const [
      commercial,
      depositor,
      operations,
      reception,
      counter,
      secondCounter,
    ] = await Promise.all([
      contexts[0].newPage(),
      contexts[1].newPage(),
      contexts[2].newPage(),
      contexts[3].newPage(),
      contexts[4].newPage(),
      contexts[5].newPage(),
    ]);
    await signIn(commercial, actor("comercial"), false);
    await commercial
      .getByRole("combobox", { name: "Subpedido confirmado", exact: true })
      .selectOption({ label: `SUB-DEMO · ${customer}` });
    await commercial.getByRole("button", { name: "Abrir borrador" }).click();
    await commercial
      .getByRole("combobox", { name: "Recinto de depósito", exact: true })
      .selectOption({ label: "Recinto de depósito" });
    await commercial
      .getByLabel("Mercancía", { exact: true })
      .fill("Pallets de carga general");
    await commercial.getByLabel("Valor declarado (USD)").fill("1300.50");
    await commercial.getByLabel("Inicio de vigencia").fill(day(-2));
    await commercial.getByLabel("Fin de vigencia").fill(day(60));
    await commercial
      .getByRole("combobox", {
        name: "Documento firmado aprobado",
        exact: true,
      })
      .selectOption({ label: "Contrato firmado de prueba · Versión 1" });
    await commercial
      .getByRole("button", { name: "Guardar datos del contrato" })
      .click();
    await commercial.getByRole("button", { name: "Enviar a revisión" }).click();
    await expect(
      commercial.getByText("En revisión · SUB-DEMO", { exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Contratos", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(customer) }).click();
    await page.getByRole("button", { name: "Aprobar contrato" }).click();
    await expect(
      page.getByText("Vigente · SUB-DEMO", { exact: true }),
    ).toBeVisible();

    await signIn(depositor, actor("depositante"), false);
    await depositor.getByRole("button", { name: new RegExp(customer) }).click();
    await depositor
      .getByRole("button", { name: "Preparar orden de ingreso" })
      .click();
    await depositor
      .getByLabel("Origen de la mercancía")
      .fill("Puerto de prueba");
    await depositor
      .getByLabel("Llegada prevista · Caracas")
      .fill(day(2) + "T10:00");
    await depositor
      .getByLabel("Descripción", { exact: true })
      .fill("Pallets de prueba");
    await depositor.getByLabel("Cantidad esperada (PAL)").fill("100");
    await depositor.getByLabel("Referencia BL").fill("HBL-01");
    await depositor
      .getByRole("button", { name: "Crear borrador de ingreso" })
      .click();
    await expect(
      depositor.getByRole("heading", { name: /^ING-/ }),
    ).toBeVisible();

    await signIn(operations, actor("operaciones"), true);
    await operations.getByRole("button", { name: /ING-/ }).click();
    await operations.getByRole("button", { name: "Autorizar ingreso" }).click();
    await expect(operations.getByText(/Autorizada el/)).toBeVisible();
    await openModule(operations, "Almacenes");
    await operations
      .getByRole("combobox", { name: "Recinto", exact: true })
      .selectOption({ label: "Recinto de depósito" });
    await operations.getByLabel("Código de almacén").fill("A1");
    await operations.getByLabel("Nombre del almacén").fill("Almacén principal");
    await operations.getByRole("button", { name: "Crear almacén" }).click();
    await operations.getByLabel("Código de zona").fill("Q");
    await operations
      .getByRole("combobox", { name: "Tipo de zona", exact: true })
      .selectOption("cuarentena");
    await operations.getByRole("button", { name: "Crear zona" }).click();
    await operations
      .getByText("Agregar ubicación en Q", { exact: true })
      .click();
    await operations.getByLabel("Código de ubicación").fill("Q-01");
    await operations.getByLabel("Máximo de unidades de manejo").fill("12");
    await operations
      .getByLabel("Motivo de bloqueo")
      .fill("Inspección de estantería");
    await operations.getByRole("button", { name: "Crear ubicación" }).click();
    await expect(
      operations.getByText("Bloqueada · Inspección de estantería"),
    ).toBeVisible();

    await operations.getByLabel("Código de zona").fill("A");
    await operations
      .getByRole("combobox", { name: "Tipo de zona" })
      .selectOption("almacenaje");
    await operations.getByRole("button", { name: "Crear zona" }).click();
    await operations
      .getByText("Agregar ubicación en A", { exact: true })
      .click();
    const storageZone = operations
      .getByRole("heading", { name: "A · Almacenaje" })
      .locator("..");
    await storageZone.getByLabel("Código de ubicación").fill("A-01");
    await storageZone.getByLabel("Máximo de unidades de manejo").fill("100");
    await storageZone.getByRole("button", { name: "Crear ubicación" }).click();
    await expect(storageZone.getByText("A-01", { exact: true })).toBeVisible();

    await signIn(reception, actor("recepcion"), false);
    await openModule(reception, "Transferencias");
    await expect(
      reception.getByRole("heading", { name: "Solicitar transferencia" }),
    ).toBeVisible();
    await expect(
      reception
        .getByRole("combobox", { name: "Orden de ingreso" })
        .locator("option")
        .last(),
    ).toContainText("ING-");
    await openModule(reception, "Recepción");
    await reception.getByRole("button", { name: /ING-.*Autorizada/ }).click();
    await reception.getByLabel("Placa del vehículo").fill("AA12BCD");
    await reception
      .getByLabel("Nombre del conductor")
      .fill("Conductor de prueba");
    await reception
      .getByRole("textbox", {
        name: "Identificación del conductor",
        exact: true,
      })
      .fill("V-10000");
    await reception
      .getByLabel("Referencia del documento de transporte")
      .fill("GUIA-001");
    await reception
      .getByRole("checkbox", { name: /Verifiqué el vehículo/ })
      .check();
    await reception
      .locator("#operacion")
      .getByRole("button", { name: "Registrar llegada" })
      .click();
    await expect(reception.getByText(/WMS está registrando/)).toBeVisible();

    await signIn(counter, actor("conteo"), false);
    await counter.getByRole("button", { name: /^REC-/ }).click();
    await counter
      .getByRole("button", { name: "Contar Pallets de prueba" })
      .click();
    await expect(counter.getByText("100 PAL", { exact: true })).toHaveCount(0);
    await counter.getByLabel("Cantidad contada (PAL)").fill("98");
    await counter.getByLabel("Cantidad dañada (PAL)").fill("2");
    await counter.getByRole("button", { name: "Registrar conteo" }).click();
    await expect(
      counter.getByText("Debe recontar otra persona."),
    ).toBeVisible();

    await signIn(secondCounter, actor("reconteo"), false);
    await secondCounter.getByRole("button", { name: /^REC-/ }).click();
    await secondCounter
      .getByRole("button", { name: "Recontar Pallets de prueba" })
      .click();
    await secondCounter.getByLabel("Cantidad contada (PAL)").fill("98");
    await secondCounter.getByLabel("Cantidad dañada (PAL)").fill("2");
    await secondCounter
      .getByRole("button", { name: "Registrar reconteo" })
      .click();
    await expect(
      secondCounter.getByText("Los conteos de esta recepción están completos."),
    ).toBeVisible();

    await reception
      .getByLabel("Representante del transportista")
      .fill("Representante de prueba");
    await reception
      .getByRole("combobox", {
        name: "Ubicación inicial de mercancía conforme",
      })
      .selectOption({ label: "A / A-01 · 100 libres" });
    await reception
      .getByRole("button", { name: "Confirmar recepción y emitir acta" })
      .click();
    const act = reception.getByRole("region", { name: "Acta de recepción" });
    await expect(act.getByText("98 PAL", { exact: true })).toBeVisible();
    await expect(act.getByText("96 PAL", { exact: true })).toBeVisible();
    await expect(act.getByText("Línea 1 · Faltante · 2 PAL")).toBeVisible();
    await expect(act.getByText("Línea 1 · Daño · 2 PAL")).toBeVisible();
    await act.getByRole("link", { name: "Imprimir etiquetas" }).click();
    await expect(
      reception.getByRole("heading", { name: "Etiquetas de recepción" }),
    ).toBeVisible();
    await expect(reception.locator("canvas")).toHaveCount(98);

    await counter.getByRole("button", { name: "Kardex", exact: true }).click();
    const ledger = counter.getByRole("region", {
      name: "Movimientos de inventario",
    });
    await expect(ledger.getByRole("table")).toBeVisible();
    const entry = ledger
      .getByRole("row")
      .filter({ hasText: "Entrada" })
      .first();
    const lpn = await entry.locator("td .font-mono").innerText();
    await counter.getByLabel("Unidad de manejo (LPN)").fill(lpn);
    await counter.getByRole("button", { name: "Buscar movimientos" }).click();
    await expect(ledger.getByRole("row")).toHaveCount(2);
    await expect(ledger.getByRole("row").last()).toContainText(lpn);
    await counter
      .getByRole("button", { name: "Ubicaciones y cuarentena", exact: true })
      .click();
    await counter.getByLabel("Escanear o escribir LPN o SSCC-18").fill(lpn);
    await counter.getByRole("button", { name: "Buscar unidad" }).click();
    await counter
      .getByLabel("SSCC-18 asignado por el proveedor")
      .fill("(00)000000000000000017");
    await counter.getByRole("button", { name: "Asociar SSCC" }).click();
    await expect(
      counter.getByText("000000000000000017", { exact: true }),
    ).toBeVisible();
    await reception.reload();
    await expect(
      reception.getByLabel("Código de barras (00) 000000000000000017", {
        exact: true,
      }),
    ).toBeVisible();

    await openModule(operations, "Operación WMS");
    await operations
      .getByRole("button", { name: "Conteo cíclico", exact: true })
      .click();
    await operations
      .getByLabel("Almacén del conteo")
      .selectOption({ label: "Almacén principal" });
    await operations
      .getByLabel("Ubicación del conteo")
      .selectOption({ label: "A / A-01" });
    await operations
      .getByRole("button", { name: "Abrir conteo", exact: true })
      .click();
    await expect(
      operations.getByRole("heading", { name: "A1 · Abierta" }),
    ).toBeVisible();
    await counter
      .getByRole("button", { name: "Conteo cíclico", exact: true })
      .click();
    await counter.getByRole("button", { name: /A1 \/ A-01 · Abierta/ }).click();
    const countLine = counter
      .locator("li")
      .filter({
        has: counter.getByRole("button", {
          name: "Registrar conteo",
          exact: true,
        }),
      })
      .first();
    await expect(countLine.getByText(/Sistema/)).toHaveCount(0);
    await countLine.getByLabel("Cantidad física (PAL)").fill("0");
    await countLine
      .getByRole("button", { name: "Registrar conteo", exact: true })
      .click();
    await expect(
      counter.getByRole("heading", { name: "A1 · Reconteo pendiente" }),
    ).toBeVisible();

    await openModule(operations, "Depósito");
    await operations
      .getByRole("button", { name: "Órdenes de ingreso", exact: true })
      .click();
    const inboundList = operations
      .getByRole("button", { name: /^ING-/ })
      .filter({ hasText: "Recibida" });
    await inboundList.click();
    const followup = operations.getByRole("region", {
      name: "Seguimiento del ingreso",
    });
    await expect(
      followup.getByRole("button", { name: "Cerrar ingreso" }),
    ).toBeDisabled();
    for (const [kind, party] of [
      ["Faltante", "transportista"],
      ["Daño", "agd"],
    ] as const) {
      const discrepancy = followup.getByRole("article", {
        name: kind + " de la línea 1",
      });
      await discrepancy
        .getByRole("combobox", { name: "Responsable", exact: true })
        .selectOption(party);
      await discrepancy
        .getByRole("button", { name: "Asignar responsable" })
        .click();
      await expect(discrepancy.getByText(/En análisis/)).toBeVisible();
    }
    await followup.getByRole("button", { name: "Cerrar ingreso" }).click();
    await expect(followup.getByText(/Ingreso cerrado/)).toBeVisible();

    await openModule(operations, "Reservas");
    await operations.getByRole("button", { name: /Pallets de prueba/ }).click();
    await operations.getByLabel("Cantidad para reservar (PAL)").fill("30");
    await operations
      .getByLabel("Motivo o referencia")
      .fill("Reserva de prueba");
    await operations
      .getByRole("button", { name: "Reservar inventario" })
      .click();
    await expect(operations.getByText("30.0000 PAL · Activa")).toBeVisible();
    await operations.getByRole("button", { name: "Liberar reserva" }).click();
    await expect(operations.getByText("30.0000 PAL · Liberada")).toBeVisible();

    const finance = await contexts[6].newPage();
    await signIn(finance, actor("finanzas"), true);
    await finance.getByRole("button", { name: new RegExp(customer) }).click();
    await finance
      .getByRole("button", { name: "Ver cargos de custodia" })
      .click();
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Caracas",
    }).format(new Date());
    await finance.getByLabel("Desde", { exact: true }).fill(today);
    await finance.getByLabel("Hasta, inclusive").fill(today);
    await finance.getByRole("checkbox", { name: /Almacenaje/ }).check();
    await finance.getByRole("button", { name: "Calcular cargos" }).click();
    await expect(
      finance.getByRole("status").filter({ hasText: /127,40 USD/ }),
    ).toBeVisible();
    await finance.getByRole("button", { name: "Aprobar cargo" }).click();
    await expect(finance.getByText(/CUS-.*Aprobado/)).toBeVisible();
    await openModule(depositor, "Aduana");
    await depositor.getByText("Otorgar mandato").click();
    await depositor
      .getByLabel("Contrato de depósito")
      .selectOption({ index: 1 });
    await depositor.getByLabel("Agente aduanal").selectOption({
      label:
        "Agencia " +
        project +
        " · " +
        (project === "desktop" ? "J-88171101-3" : "J-88171102-3"),
    });
    await depositor.getByLabel("Licencia del agente").fill("LIC-01");
    await depositor
      .getByLabel("Documento de mandato")
      .selectOption({ index: 1 });
    await depositor.getByLabel("Vigente desde").fill(day(-1));
    await depositor.getByLabel("Vigente hasta").fill(day(10));
    await depositor.getByRole("button", { name: "Enviar a Jurídico" }).click();
    await expect(depositor.getByText(/Licencia LIC-01/)).toBeVisible();
    const legal = await contexts[7].newPage();
    await signIn(legal, actor("legal"), true);
    await openModule(legal, "Aduana");
    await legal.getByRole("button", { name: "Aprobar mandato" }).click();
    await expect(legal.getByText(/· Vigente/)).toBeVisible();
    const agent = await contexts[8].newPage();
    await signIn(agent, actor("agente"), true);
    await agent.getByLabel("Código de expediente").fill("EXP-01");
    await agent
      .getByRole("button", { name: "Abrir expediente", exact: true })
      .click();
    await agent.getByText("Registrar conocimiento de embarque").click();
    for (const [label, content] of [
      ["Número del B/L del cliente", "HBL-01"],
      ["Emisor", "Naviera"],
      ["Fecha de emisión", day(-1)],
      ["Mercancía", "Pallets"],
      ["Puerto de carga", "USMIA"],
      ["Puerto de descarga", "VELAG"],
      ["Cantidad", "100"],
      ["Unidad", "PAL"],
      ["Peso bruto", "800"],
    ] as const) {
      await agent.getByLabel(label).fill(content);
    }
    await agent.getByRole("button", { name: "Guardar B/L" }).click();
    await agent
      .getByRole("combobox", { name: "B/L", exact: true })
      .selectOption({ index: 1 });
    await agent
      .getByRole("combobox", { name: "Custodia" })
      .selectOption({ index: 1 });
    await agent.getByRole("button", { name: "Proponer vínculo" }).click();
    await expect(agent.getByText(/Versión 1 · propuesto/)).toBeVisible();
    await legal.reload();
    await legal.getByRole("button", { name: "Aprobar vínculo" }).click();
    await expect(legal.getByText(/Versión 1 · vigente/)).toBeVisible();
    await expect(agent.getByText("sin manifiesto")).toBeVisible();
    await agent
      .getByRole("button", { name: "Declaración", exact: true })
      .click();
    await expect(
      agent.getByText("Control interno, sin validez oficial.", { exact: true }),
    ).toBeVisible();
    await expect(
      agent.getByRole("button", { name: "Fiscal", exact: true }),
    ).toHaveCount(0);
    const accountant = await contexts[9].newPage();
    await signIn(accountant, actor("contador"), true);
    await expect(
      accountant.getByText("Ninguna DUA validada todavía."),
    ).toBeVisible();
    await accountant
      .getByRole("button", { name: "Arancel", exact: true })
      .click();
    await accountant.getByText("Cargar una edición", { exact: true }).click();
    const edition = accountant.getByRole("form", {
      name: "Cargar una edición",
    });
    await edition.getByLabel("Nombre").fill("Arancel de prueba");
    await edition.getByLabel("Fuente legal").fill("Caso sintético");
    await edition.getByLabel("Vigente desde").fill(day(-1));
    const load = async (rows: string[]) => {
      await edition.getByLabel("Archivo CSV").setInputFiles({
        name: "arancel.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(rows.join("\r\n")),
      });
      await edition.getByRole("button", { name: "Cargar borrador" }).click();
    };
    const heading = "codigo;descripcion;unidad;tarifa";
    await load([heading, "01AB;Código dañado;;5"]);
    await expect(
      accountant.getByText("Línea 2: revisa el código."),
    ).toBeVisible();
    await load([
      heading,
      "8471;Máquinas para tratamiento de datos;;10",
      "8471.30.00.00;Computadoras portátiles;u;",
    ]);
    await expect(accountant.getByText(/2 partidas · borrador/)).toBeVisible();
    await expect(
      accountant.getByText("Falta que otra persona lo publique."),
    ).toBeVisible();
    await openModule(legal, "Fiscal");
    await legal.getByRole("button", { name: "Arancel", exact: true }).click();
    await legal.getByRole("button", { name: "Publicar arancel" }).click();
    await expect(legal.getByText(/2 partidas · vigente/)).toBeVisible();
    await openModule(accountant, "ERP");
    await expect(accountant).toHaveURL(/\/app\/erp$/);
    await accountant
      .getByRole("button", { name: "Configuración", exact: true })
      .click();
    await accountant.getByLabel("Desde", { exact: true }).fill(day(-1));
    await accountant.getByLabel("Hasta", { exact: true }).fill(day(5));
    await accountant.getByRole("button", { name: "Abrir período" }).click();
    await expect(
      accountant.getByText(/Registro guardado · abierto/),
    ).toBeVisible();
    await accountant
      .getByRole("button", { name: "Liquidaciones", exact: true })
      .click();
    const rateForm = accountant
      .locator("form")
      .filter({ hasText: "Registrar comisión vigente" });
    await rateForm.getByLabel("Desde").fill(day(-1));
    await rateForm.getByLabel("Hasta").fill(day(5));
    await rateForm.getByLabel("Tasa en fracción de uno").fill("0.05");
    await rateForm
      .getByRole("button", { name: "Registrar comisión vigente" })
      .click();
    await expect(
      accountant.getByText("Registro guardado · aprobada"),
    ).toBeVisible();
    await openModule(finance, "ERP");
    await expect(finance).toHaveURL(/\/app\/erp$/);
    await finance.getByRole("button", { name: "Actualizar registros" }).click();
    await finance.getByRole("checkbox", { name: /127,40 USD/ }).check();
    await finance
      .getByRole("button", { name: "Crear borrador", exact: true })
      .click();
    await finance.getByLabel("Vencimiento", { exact: true }).fill(day(3));
    await finance
      .getByRole("button", { name: "Emitir factura", exact: true })
      .click();
    await expect(finance.getByText("Saldo 127,40 USD")).toBeVisible();
    await expect(finance.getByText(/FACTURA-1/)).toBeVisible();
    await openModule(finance, "Abastecimiento");
    await expect(finance).toHaveURL(/\/app\/erp\/abastecimiento$/);
    await expect(
      finance.getByRole("heading", { name: "Abastecimiento" }),
    ).toBeVisible();
    await finance
      .getByRole("button", { name: "Configuración", exact: true })
      .click();
    await finance
      .getByLabel("Razón social", { exact: true })
      .fill("Proveedor piloto");
    await finance
      .getByLabel("Identificación fiscal", { exact: true })
      .fill("J-123456");
    await finance.getByRole("button", { name: "Registrar proveedor" }).click();
    await expect(
      finance.getByText("Proveedor piloto · J-123456"),
    ).toBeVisible();
    await openModule(accountant, "Abastecimiento");
    await accountant
      .getByRole("button", { name: "Presupuesto", exact: true })
      .click();
    await expect(
      accountant.getByRole("heading", {
        name: "Ejecución por centro de costo",
      }),
    ).toBeVisible();
    await openModule(operations, "Despacho");
    await operations.getByText("Nueva solicitud de salida").click();
    await expect(operations.getByLabel("Custodia y saldo")).toBeVisible();
    await openModule(reception, "Puerta");
    await expect(
      reception.getByText("No hay vehículos esperando salida."),
    ).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
