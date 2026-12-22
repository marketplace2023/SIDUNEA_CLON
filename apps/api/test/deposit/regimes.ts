import type { Client } from "pg";
import { expect } from "vitest";
import { branches } from "../setup/database.js";
import type { sessionFrom } from "../identity/session-helper.js";

type Session = ReturnType<typeof sessionFrom>;
type Reply = { statusCode: number; body: string; json: () => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type RegimeKit = {
  demo: boolean;
  admin: Client;
  buyer: string;
  buyerId: string;
  agentOrg: string;
  authorization: string;
  warehouse: string;
  draft: Json;
  small: object;
  manifestDraft: object;
  billBase: object;
  cini: { gross: string; tare: string };
  dates: { start: string; finish: string };
  users: Record<
    | "agent"
    | "legal"
    | "legal2"
    | "coordinator"
    | "inspector"
    | "carrier"
    | "depositor"
    | "receiver"
    | "counter"
    | "operations"
    | "supervisor"
    | "dispatch"
    | "guard"
    | "planner",
    Session
  >;
  id: (sql: string, args?: unknown[]) => Promise<string>;
  location: (code: string, kind: string, capacity: number) => Promise<string>;
  evidence: (
    type: string,
    code: string,
    company?: string,
    image?: boolean,
  ) => Promise<{ doc: string; version: string }>;
  get: (url: string, headers: Session) => Promise<Reply>;
  change: (
    url: string,
    headers: Session,
    version: number,
    payload: object,
  ) => Promise<Reply>;
  command: (
    path: string,
    headers: Session,
    payload: object,
    expected?: number,
  ) => Promise<Json>;
  salida: (
    route: string,
    headers: Session,
    payload?: object,
    expected?: number,
  ) => Promise<Json>;
  scanReserved: (order: string) => Promise<void>;
  payBulletin: (bulletin: { id: string; total: string }) => Promise<Json>;
  decidePayment: (payment: string) => Promise<Json>;
  remind: () => Promise<void>;
};

// Tránsito, In Bond, exportación, reexportación, reimportación y reembarque, con su propio contrato y su propia mercancía.
export async function runRegimes(kit: RegimeKit) {
  const { admin, command, salida, id, evidence, get, change, dates } = kit;
  const {
    agent,
    legal,
    legal2,
    coordinator,
    inspector,
    carrier,
    depositor,
    receiver,
    counter,
    operations,
    supervisor,
    dispatch,
    guard,
    planner,
  } = kit.users;
  const org = branches[0].org;
  const minuteAgo = () => new Date(Date.now() - 60_000).toISOString();
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString();
  const paper = async (type: string, code: string) =>
    (await evidence(type, code, kit.agentOrg)).version;

  await admin.query(
    "update agd.agd_sites set capacity_units=capacity_units+100 where organization_id=$1",
    [org],
  );
  const signed = await evidence("AGD-AGD-DOC-INF-004", "CONTRATO-REGIMENES");
  const contract = await id(
    `with basket as (insert into market.carts(organization_id,user_id,currency,status) values($1,$2,'USD','convertido') returning id),
parent as (insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash,status)
select $1,id,'ORD-REGIMENES','USD',100,$2,clock_timestamp(),repeat('a',64),'en_ejecucion' from basket returning id),
part as (insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total,status)
select s.organization_id,s.counterparty_org_id,parent.id,'SUB-REGIMENES',s.seller_name,s.customer_name,'USD',100,'en_ejecucion' from market.seller_orders s cross join parent where s.code='SUB-WMS' returning id)
insert into agd.deposit_contracts(organization_id,counterparty_org_id,code,site_id,site_name,capacity_uom,seller_order_id,currency,goods_description,declared_value,starts_on,ends_on,signed_document_id,signed_document_version_id,status,drafted_by,approved_by)
select organization_id,counterparty_org_id,'DEP-REGIMENES',site_id,site_name,capacity_uom,part.id,currency,'Mercancía bajo regímenes especiales',declared_value,starts_on,ends_on,$3,$4,'vigente',drafted_by,approved_by
from agd.deposit_contracts cross join part where code='DEP-WMS' returning id`,
    [kit.buyer, kit.buyerId, signed.doc, signed.version],
  );
  const power = await evidence(
    "AGD-AGD-DOC-INF-002",
    "PODER-REGIMENES",
    kit.buyer,
  );
  await admin.query(
    "update docs.document_versions set uploaded_by=$2 where id=$1",
    [power.version, kit.buyerId],
  );
  const mandateId = await command("mandates", depositor, {
    contractId: contract,
    agentId: kit.agentOrg,
    license: "LIC-01",
    powers: ["crear", "editar"],
    versionId: power.version,
    from: dates.start,
    until: dates.finish,
  });
  const reviewed = await change(
    "/v1/customs/mandates/" + mandateId + "/review",
    legal,
    1,
    { approve: true },
  );
  expect(reviewed.statusCode, reviewed.body).toBe(200);

  const read = async (headers = coordinator): Promise<Json> => {
    const response = await get("/v1/customs/special-regimes", headers);
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  };
  const makeRegime = async (code: string, direction: string) => {
    const rule = await command("regimes", legal, {
      code,
      name: code,
      direction,
      source: "Fuente sintética",
      from: dates.start,
      requirements: [],
    });
    await command("regimes/" + rule + "/approve", legal2, {});
    return rule as string;
  };
  const openCase = async (name: string, ruleId: string, cargo: Cargo) => {
    const caseId = await command("cases", agent, {
      mandateId,
      code: "EXP-" + name,
    });
    const root = "cases/" + caseId + "/";
    await command(root + "regime", agent, { ruleId });
    const bill = await command(root + "bills-of-lading", agent, {
      ...cargo,
      caseId,
      number: "BL-" + name,
      issuer: "Naviera",
      issuedOn: dates.start,
      loading: "USMIA",
      discharge: "VELAG",
      goods: "Mercancía",
      uom: "PAL",
    });
    const detail = async (): Promise<Json> =>
      (await get("/v1/customs/" + root + "operations", agent)).json();
    return { caseId: caseId as string, root, bill: bill as string, detail };
  };
  type Cargo = { packages: string; weight: string };
  type Opened = Awaited<ReturnType<typeof openCase>>;
  const arrive = async (name: string, cargo: Cargo, extra: object = {}) => {
    const manifest = await command("manifests", carrier, {
      ...kit.manifestDraft,
      ...cargo,
      ...extra,
      reference: "MAN-" + name,
      voyage: "V-" + name,
    });
    await command("manifests/" + manifest + "/bills", carrier, {
      ...kit.billBase,
      ...cargo,
      number: "BL-" + name,
    });
    await command("manifests/" + manifest + "/transmit", carrier, {});
    return {
      id: manifest as string,
      confirm: () =>
        command("manifests/" + manifest + "/arrival", carrier, {
          arrivedAt: minuteAgo(),
        }),
    };
  };
  const body = (opened: Opened, cargo: Cargo, extra: object = {}) => ({
    ...kit.draft,
    ...kit.small,
    ...cargo,
    blId: opened.bill,
    lines: [
      {
        ...kit.draft.lines[0],
        ...kit.small,
        quantity: cargo.packages,
        weight: cargo.weight,
      },
    ],
    kind: "DUA",
    ...extra,
  });
  const register = (declaration: string, expected = 201) =>
    command("declarations/" + declaration + "/register", agent, {}, expected);
  const validate = (declaration: string) =>
    command("declarations/" + declaration + "/validate", agent, {});
  const shown = async (opened: Opened, declaration: string): Promise<Json> =>
    (await opened.detail()).declarations.find(
      (item: { id: string }) => item.id === declaration,
    );
  // DAI, arribo y borrador de la DUA de una mercancía que llega del exterior.
  const inbound = async (
    name: string,
    ruleId: string,
    cargo: Cargo,
    extra: object = {},
  ) => {
    const manifest = await arrive(name, cargo);
    const opened = await openCase(name, ruleId, cargo);
    await register(
      await command(
        opened.root + "declarations",
        agent,
        body(opened, cargo, { kind: "DAI" }),
      ),
    );
    await manifest.confirm();
    const dua = await command(
      opened.root + "declarations",
      agent,
      body(opened, cargo, extra),
    );
    return { ...opened, dua: dua as string };
  };

  // ——— Garantías y tránsito ———
  const transitRule = await makeRegime("TRANSITO", "transito");
  const cargo = { packages: "20", weight: "500" };
  const first = await inbound("TRANSITO", transitRule, cargo);
  await register(first.dua, 422);
  const guarantee = {
    mandateId,
    kind: "fianza",
    issuer: "Seguros de prueba",
    number: "FZ-1",
    amount: "100",
    currency: "USD",
    until: inDays(kit.demo ? 180 : 9).slice(0, 10),
    versionId: await paper("AGD-SID-DOC-INF-014", "FIANZA-1"),
  };
  await command(
    "transit-guarantees",
    agent,
    { ...guarantee, versionId: await paper("AGD-SID-DOC-INF-017", "NO-ES") },
    422,
  );
  const bondId = await command("transit-guarantees", agent, guarantee);
  await command("transit-guarantees", agent, guarantee, 422);
  const trip = {
    destination: "5002",
    guaranteeId: bondId,
    carrier: "Transporte Centro",
    plate: "TR-100",
    driver: "Conductor de tránsito",
    driverId: "V-5555",
    route: "La Guaira – Valencia",
  };
  await command("declarations/" + first.dua + "/transit", agent, trip, 422);
  await command(
    "transit-guarantees/" + bondId + "/decision",
    agent,
    { approve: true },
    403,
  );
  await command("transit-guarantees/" + bondId + "/decision", legal, {
    approve: true,
  });
  await command(
    "declarations/" + first.dua + "/transit",
    agent,
    { ...trip, destination: "5001" },
    422,
  );
  const transitId = await command(
    "declarations/" + first.dua + "/transit",
    agent,
    trip,
  );
  const departure = { seal: "PT-1", dueAt: inDays(2) };
  await command(
    "transits/" + transitId + "/departure",
    coordinator,
    departure,
    422,
  );
  await register(first.dua);
  // Arancel 10 %, tasa fija e IVA de la mercancía si se importara hoy.
  let state = await read();
  const held = state.guarantees[0];
  expect(Number(held.available)).toBeLessThan(100);
  expect(held.movements).toMatchObject([{ kind: "afectacion" }]);
  await validate(first.dua);
  // Sin tributos que pagar, el canal azul basta para emitir el pase.
  expect(await shown(first, first.dua)).toMatchObject({
    procedure: "transito",
    assessment: { total: "0.00" },
    bulletins: [],
    exitPass: { valid: true, validation: null },
  });
  await command("transits/" + transitId + "/departure", agent, departure, 403);
  await command(
    "transits/" + transitId + "/departure",
    coordinator,
    { ...departure, dueAt: inDays(-1) },
    422,
  );
  await command("transits/" + transitId + "/departure", coordinator, departure);
  const arrival = { seal: "PT-1", packages: "20", weight: "505" };
  await command(
    "transits/" + transitId + "/arrival",
    coordinator,
    arrival,
    422,
  );
  await command("transits/" + transitId + "/arrival", inspector, arrival);
  state = await read();
  expect(state.transits[0]).toMatchObject({
    status: "concluido",
    differences: [],
    message: {
      kind: "liberacion",
      reference: expect.stringMatching(/^TL-5002-/),
    },
  });
  expect(state.guarantees[0].available).toBe("100.00");
  await expect(
    admin.query("update customs.transit_operations set route='Otra'"),
  ).rejects.toThrow("inalterable");

  const second = await inbound("DESVIO", transitRule, cargo);
  const secondTransit = await command(
    "declarations/" + second.dua + "/transit",
    agent,
    trip,
  );
  await register(second.dua);
  await validate(second.dua);
  await command(
    "transits/" + secondTransit + "/departure",
    coordinator,
    departure,
  );
  await admin.query(
    "alter table customs.transit_operations disable trigger inalterable",
  );
  await admin.query(
    "update customs.transit_operations set departed_at=now()-interval '3 days',due_at=now()-interval '1 day' where id=$1",
    [secondTransit],
  );
  await admin.query(
    "alter table customs.transit_operations enable trigger inalterable",
  );
  expect((await read()).transits[0].overdue).toBe(true);
  await command("transits/" + secondTransit + "/arrival", inspector, {
    seal: "PT-9",
    packages: "19",
    weight: "400",
  });
  expect((await read()).transits[0].differences).toHaveLength(4);
  if (!kit.demo) {
    const outcome = { execute: true, note: "La carga llegó incompleta" };
    await command(
      "transits/" + secondTransit + "/resolution",
      inspector,
      outcome,
      403,
    );
    await command("transits/" + secondTransit + "/resolution", legal, outcome);
    state = await read();
    expect(state.transits[0]).toMatchObject({
      status: "ejecutado",
      message: { kind: "ejecucion" },
    });
    // Lo ejecutado no vuelve a la garantía.
    expect(Number(state.guarantees[0].available)).toBeLessThan(100);
  }

  // ——— Mercancía que pasa por el almacén ———
  const order = await id(
    `insert into agd.inbound_orders(organization_id,counterparty_org_id,code,contract_id,expected_at,origin,status,authorized_by,authorized_at,authorization_id)
select $1,$2,'ING-REGIMENES',$3,clock_timestamp(),'Puerto','autorizada',authorized_by,clock_timestamp(),$4 from agd.inbound_orders where code='ING-WMS' returning id`,
    [org, kit.buyer, contract, kit.authorization],
  );
  await admin.query(
    `insert into agd.inbound_lines(organization_id,counterparty_org_id,inbound_order_id,line_no,description,expected_qty,uom_code,bl_reference)
values($1,$2,$3,1,'Repuestos en depósito',20,'PAL','BL-DEPOSITO'),($1,$2,$3,2,'Cacao para exportar',10,'PAL','BL-CACAO')`,
    [org, kit.buyer, order],
  );
  const target = "/v1/agd/inbound-orders/" + order;
  const ok = async (reply: Promise<Reply>) => {
    const response = await reply;
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  };
  const { receiptId } = await ok(
    change(target + "/arrive", receiver, 1, {
      warehouseId: kit.warehouse,
      vehiclePlate: "A77-RGM",
      driverName: "Conductor ficticio",
      driverNationalId: "V-100002",
      transportDocument: "GUIA-REG",
      verified: true,
    }),
  );
  const blindUrl = "/v1/wms/receipts/" + receiptId;
  let blind = await ok(get(blindUrl, counter));
  for (const [i, quantity] of ["20", "10"].entries())
    blind = await ok(
      change(blindUrl + "/count", counter, blind.rowVersion, {
        lineId: blind.lines[i].id,
        stage: "conteo",
        quantity,
        damaged: "0",
      }),
    );
  await ok(
    change(target + "/confirm", receiver, 2, {
      carrierRepresentative: "Transportista ficticio",
      storageLocationId: await kit.location("R-01", "almacenaje", 40),
      quarantineLocationId: await kit.location("R-02", "cuarentena", 2),
    }),
  );
  const custody = async (reference: string) =>
    id(
      "select k.id from agd.custody_records k join agd.inbound_lines l on l.id=k.inbound_line_id where k.contract_id=$1 and l.bl_reference=$2",
      [contract, reference],
    );
  const link = async (opened: Opened, custodyId: string) => {
    const dossier = await command("custody-dossiers", coordinator, {
      caseId: opened.caseId,
      blId: opened.bill,
      custodyId,
    });
    await ok(
      change("/v1/customs/custody-dossiers/" + dossier + "/review", legal, 1, {
        approve: true,
      }),
    );
  };
  let truck = 0;
  // Orden de salida, picking, pesaje, Resguardo y puerta.
  const dispatchCargo = async (
    opened: Opened,
    custodyId: string,
    quantity: string,
    seal?: string,
    wrongSeal?: string,
  ) => {
    await command(opened.root + "approve", legal, {});
    const release = await salida("release-orders", operations, {
      contractId: contract,
      receiverLogin: "dueno.wms",
      receiverId: "V-1234567",
      versionId: (
        await evidence("AGD-AGD-DOC-INF-015", "RETIRO-REG-" + ++truck)
      ).version,
      lines: [{ custodyId, quantity }],
    });
    expect(release.status, JSON.stringify(release)).toBe("elegible");
    const root = "release-orders/" + release.id + "/";
    await salida(root + "authorize", supervisor);
    await kit.scanReserved(release.id);
    const vehicle = {
      plate: "RG-" + truck,
      driverId: "V-8888",
      packages: Number(quantity),
      ...(seal ? { seal } : {}),
    };
    await salida(root + "prepare", dispatch, {
      plate: vehicle.plate,
      driverId: vehicle.driverId,
      packages: vehicle.packages,
      driver: "Conductor de regímenes",
      weight: "10",
    });
    await salida(root + "deliver", dispatch, {
      receiverId: "V-1234567",
      ...(seal ? { seal: wrongSeal ?? seal } : {}),
    });
    const pass = await id(
      "select id from agd.gate_passes where release_order_id=$1 order by id desc limit 1",
      [release.id],
    );
    const gate = "gate-passes/" + pass + "/";
    await salida(gate + "inspection", guard, kit.cini);
    if (wrongSeal) {
      expect(
        (
          await salida(gate + "control", guard, {
            ...vehicle,
            seal: wrongSeal,
          })
        ).status,
      ).toBe("retenido");
      await salida(gate + "resolution", legal, {
        reason: "Precinto repuesto en presencia de la Guardia Nacional",
        seal,
      });
    }
    expect((await salida(gate + "control", guard, vehicle)).status).toBe(
      "verificado",
    );
    expect(
      (await salida(gate + "exit", receiver, { plate: vehicle.plate })).status,
    ).toBe("salido");
  };

  // ——— In Bond ———
  const bondRule = await makeRegime("DEPOSITO", "suspensivo");
  const stored = await inbound("DEPOSITO", bondRule, cargo);
  const storedCustody = await custody("BL-DEPOSITO");
  await link(stored, storedCustody);
  await register(stored.dua);
  await validate(stored.dua);
  // La entrada al depósito no autoriza ninguna salida: abre la cuenta suspensiva.
  expect(await shown(stored, stored.dua)).toMatchObject({
    procedure: "deposito",
    exitPass: null,
    bulletins: [],
  });
  const account = async (): Promise<Json> => (await read(agent)).accounts[0];
  const opened = await account();
  expect(opened).toMatchObject({
    number: expect.stringMatching(/^WO-5001-/),
    balance: "20.0000",
    available: "20.0000",
    daysLeft: 365,
  });
  const withdraw = (procedure: string, quantity: string, expected = 201) =>
    command(
      "bonded-accounts/" + opened.id + "/withdrawals",
      agent,
      { procedure, packages: quantity, lines: [{ line: 1, quantity }] },
      expected,
    );
  await withdraw("nacionalizacion", "21", 422);
  const consumed = await withdraw("nacionalizacion", "5");
  // Un cuarto de 100 + 10 + 1.
  expect(await shown(stored, consumed)).toMatchObject({
    status: "borrador",
    cif: "27.75",
    weight: "125.0000",
    exWarehouse: true,
  });
  await register(consumed);
  await validate(consumed);
  const [bulletin] = (await shown(stored, consumed)).bulletins;
  expect(Number(bulletin.total)).toBeGreaterThan(0);
  await kit.decidePayment(await kit.payBulletin(bulletin));
  expect(await account()).toMatchObject({
    balance: "20.0000",
    available: "15.0000",
  });
  await withdraw("reexportacion", "16", 422);
  // El permiso del código arancelario se exige al nacionalizar, no al entrar al depósito.
  const [permit, ...others] = (await stored.detail()).requirements;
  expect(others).toEqual([]);
  const waiver = "requirements/" + permit.id + "/waiver";
  await command(waiver, agent, { reason: "Caso sintético" });
  await command(waiver + "/approve", legal, {});
  await dispatchCargo(stored, storedCustody, "5");
  expect(await account()).toMatchObject({
    balance: "15.0000",
    available: "15.0000",
  });
  const leaving = await withdraw("reexportacion", "8");
  await register(leaving);
  await validate(leaving);
  expect(await shown(stored, leaving)).toMatchObject({
    assessment: { total: "0.00" },
    exitPass: { quantity: "8.0000", valid: true },
  });
  if (!kit.demo) {
    // La última salida se lleva el resto exacto del valor y del peso.
    const last = await withdraw("reexportacion", "7");
    const { fob, freight, insurance, weight } = await shown(stored, last);
    expect({ fob, freight, insurance, weight }).toEqual({
      fob: "35.00",
      freight: "3.50",
      insurance: "0.35",
      weight: "175.0000",
    });
    await register(last);
    expect((await account()).available).toBe("0.0000");
    await expect(
      admin.query("update customs.bonded_accounts set packages=1"),
    ).rejects.toThrow("inalterable");
  }

  // ——— Exportación por VUCE ———
  const exportRule = await makeRegime("EXPORTACION", "exportacion");
  const load = { packages: "10", weight: "300" };
  const shipment = await openCase("CACAO", exportRule, load);
  const exportCustody = await custody("BL-CACAO");
  await link(shipment, exportCustody);
  const file = async (code: string) => paper("AGD-AGD-DOC-INF-002", code);
  const exporterBody = {
    mandateId,
    activity: "Producción y exportación de cacao",
    documents: {
      acta_constitutiva: await file("ACTA-CONST"),
      rif: await file("RIF-EXP"),
      cedula: await file("CEDULA-EXP"),
      poder: await file("PODER-EXP"),
    },
  };
  const request = {
    blId: shipment.bill,
    shipmentOn: inDays(12).slice(0, 10),
    place: "Almacén 1, recinto de prueba",
    securityVersionId: await file("SEGURIDAD-1"),
    requestVersionId: await file("SOLICITUD-CINI-1"),
    permits: [
      { agency: "INSAI", name: "Certificado fitosanitario", express: false },
      { agency: "MPPAL", name: "Permiso de exportación", express: true },
    ],
  };
  const requests = shipment.root + "inspection-requests";
  await command(requests, agent, request, 422);
  const exporterId = await command("exporters", agent, exporterBody);
  await command("exporters", agent, exporterBody, 422);
  await command("exporters/" + exporterId + "/decision", legal, {
    approve: true,
  });
  const product = await command(
    "exporters/" + exporterId + "/products",
    agent,
    {
      name: "Cacao en grano",
      tariff: "1234567890",
      uom: "PAL",
      versionId: await file("FICHA-CACAO"),
    },
  );
  await command(
    requests,
    agent,
    { ...request, shipmentOn: inDays(5).slice(0, 10) },
    422,
  );
  const requestId = await command(requests, agent, request);
  await command(requests, agent, request, 422);
  const appointment = { at: minuteAgo() };
  await command(
    "inspection-requests/" + requestId + "/schedule",
    coordinator,
    appointment,
    422,
  );
  const current = async (): Promise<Json> => (await read()).requests[0];
  const [phytosanitary, foreign] = (await current()).permits;
  // Tres días hábiles sin respuesta: el primero se entiende aprobado; el otro exige respuesta expresa.
  await admin.query("update customs.export_permits set due_on=current_date-2");
  expect((await current()).permits.map((x: Json) => x.status)).toEqual([
    "aprobado_por_silencio",
    "pendiente",
  ]);
  await command(
    "export-permits/" + phytosanitary.id + "/decision",
    coordinator,
    { approve: false, note: "Respuesta tardía del ente" },
    422,
  );
  await command("export-permits/" + foreign.id + "/decision", coordinator, {
    approve: true,
  });
  await command(
    "inspection-requests/" + requestId + "/schedule",
    coordinator,
    appointment,
  );
  const photo = async (code: string, image = true) => ({
    caption: "Contenedor cerrado con su precinto",
    versionId: (await evidence("AGD-AGD-DOC-INF-014", code, undefined, image))
      .version,
  });
  const act = {
    result: "conforme",
    packages: "10",
    weight: "300",
    seal: "GNB-7",
    guard: "Sargento de prueba",
    guardId: "V-7777",
  };
  const actPath = "inspection-requests/" + requestId + "/act";
  await command(
    actPath,
    inspector,
    { ...act, photos: [await photo("NO-FOTO", false)] },
    422,
  );
  await command(
    actPath,
    legal,
    { ...act, photos: [await photo("FOTO-0")] },
    403,
  );
  // Recién subidas y sin revisar valen si las subió quien levanta el acta.
  const [fresh, other] = [await photo("FOTO-1"), await photo("FOTO-2")];
  await admin.query(
    "update docs.document_versions set status='en_revision' where id=$1",
    [fresh.versionId],
  );
  await command(actPath, inspector, { ...act, photos: [fresh] }, 422);
  await admin.query(
    "update docs.document_versions set uploaded_by=(select id from core.users where login='reconocedor.e4') where id=$1",
    [fresh.versionId],
  );
  await command(actPath, inspector, { ...act, photos: [fresh, other] });
  expect(await current()).toMatchObject({
    status: "ejecutado",
    act: {
      number: expect.stringMatching(/^AC-5001-/),
      late: false,
      chainClosedAt: null,
      photos: [{}, {}],
    },
  });
  const declareExport = (extra: object = {}) =>
    command(
      shipment.root + "declarations",
      agent,
      body(shipment, load, { origin: "VE", provenance: "VE", ...extra }),
    );
  await command(
    shipment.root + "declarations",
    agent,
    body(shipment, load, { kind: "DAI" }),
    422,
  );
  // El producto todavía no está aprobado en el portafolio.
  await register(await declareExport(), 422);
  await command("export-products/" + product + "/decision", legal, {
    approve: true,
  });
  const exported = await declareExport();
  await register(exported);
  await validate(exported);
  expect(await shown(shipment, exported)).toMatchObject({
    procedure: "exportacion",
    assessment: { total: "0.00" },
    exitPass: { validation: expect.stringMatching(/^V-5001-/), valid: true },
  });
  await dispatchCargo(shipment, exportCustody, "10", "GNB-7", "GNB-8");
  expect((await current()).act.chainClosedAt).not.toBeNull();

  // ——— Reimportación y reexportación directa ———
  if (!kit.demo) {
    const importRule = (
      await admin.query(
        "select id from customs.regime_rule_versions where regime_code='IMP' and status='vigente'",
      )
    ).rows[0].id as string;
    const back = { packages: "4", weight: "120" };
    const returned = await inbound("REGRESO", importRule, back, {
      procedure: "reimportacion",
      previousId: exported,
    });
    await register(returned.dua);
    await validate(returned.dua);
    expect(await shown(returned, returned.dua)).toMatchObject({
      procedure: "reimportacion",
      assessment: { total: "0.00" },
      exitPass: { valid: true },
    });
    const excess = await inbound(
      "EXCESO",
      importRule,
      { packages: "7", weight: "210" },
      { procedure: "reimportacion", previousId: exported },
    );
    await register(excess.dua, 422);
    const direct = await inbound("DIRECTA", importRule, back, {
      procedure: "reexportacion",
    });
    await register(direct.dua);
    await validate(direct.dua);
    expect((await shown(direct, direct.dua)).exitPass.valid).toBe(true);
  }

  // ——— Reembarque de bultos sobrantes ———
  const {
    rows: [port],
  } = await admin.query(
    "select id from core.organizations where tax_id='J-11602398-2'",
  );
  const surplus = await arrive("SOBRANTE", cargo, { terminalId: port.id });
  const found = {
    goods: "Dos bultos sin marcas",
    packages: "2",
    uom: "PAL",
    weight: "40",
    foundOn: (
      await admin.query(
        "select (now() at time zone 'America/Caracas')::date::text as day",
      )
    ).rows[0].day as string,
  };
  const shipPath = "manifests/" + surplus.id + "/reshipments";
  await command(shipPath, carrier, found, 422);
  await surplus.confirm();
  await command(shipPath, planner, found, 403);
  const reshipment = await command(shipPath, carrier, found);
  if (!kit.demo) {
    const sailed = { shippedOn: found.foundOn, voyage: "V-REGRESO" };
    const base = "reshipments/" + reshipment + "/";
    await command(base + "shipment", carrier, sailed, 422);
    await command(base + "decision", carrier, { approve: true }, 403);
    await command(base + "decision", planner, { approve: true });
    await command(base + "shipment", carrier, sailed);
    const shownManifests = (await get("/v1/customs/manifests", carrier)).json();
    expect(shownManifests.reshipments[0]).toMatchObject({
      number: expect.stringMatching(/^RB-5001-/),
      status: "reembarcado",
      late: false,
      requestedByUs: true,
    });
  }

  // ——— Avisos diarios: una sola vez por cuenta y por tránsito ———
  if (!kit.demo) {
    await admin.query(
      "alter table customs.bonded_accounts disable trigger inalterable",
    );
    await admin.query(
      "update customs.bonded_accounts set opened_on=current_date-340,due_on=current_date+25",
    );
    await admin.query(
      "alter table customs.bonded_accounts enable trigger inalterable",
    );
    await kit.remind();
    await kit.remind();
    expect(
      (
        await admin.query(
          "select count(*)::int n from ops.outbox_events where name='customs.bond.due'",
        )
      ).rows[0].n,
    ).toBe(1);
    // Otra organización no ve nada de estos regímenes.
    const foreignView = await get("/v1/customs/special-regimes", planner);
    expect(foreignView.statusCode).toBe(403);
  }

  // ——— La demostración deja trabajo pendiente a cada actor ———
  if (kit.demo) {
    const second = await command("transit-guarantees", agent, {
      ...guarantee,
      number: "FZ-2",
      amount: "5000",
      versionId: await paper("AGD-SID-DOC-INF-014", "FIANZA-2"),
    });
    await command("transit-guarantees/" + second + "/decision", legal, {
      approve: true,
    });
    await command("transit-guarantees", agent, {
      ...guarantee,
      number: "FZ-3",
      amount: "2500",
      versionId: await paper("AGD-SID-DOC-INF-014", "FIANZA-3"),
    });
    const waiting = await inbound("SALIDA", transitRule, cargo);
    await command("declarations/" + waiting.dua + "/transit", agent, {
      ...trip,
      guaranteeId: second,
      plate: "TR-200",
    });
    await register(waiting.dua);
    await validate(waiting.dua);
    const coffee = await openCase("CAFE", exportRule, load);
    await command(coffee.root + "inspection-requests", agent, {
      ...request,
      blId: coffee.bill,
      securityVersionId: await file("SEGURIDAD-2"),
      requestVersionId: await file("SOLICITUD-CINI-2"),
    });
  }
}
