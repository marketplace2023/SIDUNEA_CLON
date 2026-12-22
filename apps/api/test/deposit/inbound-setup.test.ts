import { Client } from "pg";
import { TOTP } from "otpauth";
import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import {
  ContractDrafts,
  DepositContractConsumer,
} from "../../src/modules/agd-core/index.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { SequenceService } from "../../src/modules/identity/index.js";
import { DepositOrderSource } from "../../src/modules/marketplace/index.js";
import { AuditWriter } from "../../src/platform/audit/audit-writer.js";
import { Database } from "../../src/platform/db/database.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
import {
  origin,
  post,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
  testConfig,
} from "../setup/database.js";

it("prepara el mapa, congela el contrato y autoriza con habilitación y capacidad bajo concurrencia", async () => {
  const fixture = await createTestDatabase();
  const admin = new Client({ connectionString: fixture.adminUrl });
  const worker = new Database(fixture.workerUrl);
  const app = await createApp(testConfig(fixture.appUrl));
  try {
    await seedBranches(fixture.adminUrl);
    await admin.connect();
    const owner = branches[0].org;
    const [recinto, otherRecinto] = branches[0].recintos;
    const buyer = (
      await admin.query<{ id: string }>(`
      insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
      values('Cliente pruebas','Cliente pruebas','J-82763451-0','cliente','verificada') returning id
    `)
    ).rows[0]!.id;
    await admin.query(
      "update core.organizations set status='verificada' where id=any($1::uuid[])",
      [branches.map((branch) => branch.org)],
    );
    const password = await createPasswordHash(strongPassword);

    async function user(
      login: string,
      org: string,
      role: string,
      facility: string | null = null,
    ) {
      const id = (
        await admin.query<{ id: string }>(
          "insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id",
          [login, password],
        )
      ).rows[0]!.id;
      await admin.query(
        `
        insert into core.memberships(user_id,organization_id,recinto_id,role_id)
        select $1,$2,$3,id from core.roles where code=$4
      `,
        [id, org, facility, role],
      );
      return id;
    }
    const writer = await user("comercial.e3", owner, "agd_comercial");
    await admin.query(
      `
      insert into core.memberships(user_id,organization_id,role_id)
      select $1,$2,id from core.roles where code='agd_gerente'
    `,
      [writer, owner],
    );
    const managerId = await user("jefe.e3", owner, "agd_gerente");
    await user("autoriza.e3", owner, "agd_operaciones", recinto);
    await user("otro.recinto.e3", owner, "agd_operaciones", otherRecinto);
    await user("supervisa.e3", owner, "wms_supervisor", recinto);
    const buyerUser = await user("depositante.e3", buyer, "depositante");
    await user("fuera.e3", branches[1].org, "agd_gerente");

    async function authenticate(login: string, mfa = true) {
      const signIn = await post(app, "login", {
        login,
        password: strongPassword,
      });
      expect(signIn.statusCode, signIn.body).toBe(200);
      const session = sessionFrom(signIn);
      if (!mfa) return session;
      const mfaSetup = await post(
        app,
        "mfa/setup",
        { password: strongPassword },
        session,
      );
      expect(mfaSetup.statusCode, mfaSetup.body).toBe(200);
      const code = new TOTP({
        issuer: "AGD",
        label: login,
        secret: mfaSetup.json().secret,
      }).generate();
      const confirmed = await post(app, "mfa/confirm", { code }, session);
      expect(confirmed.statusCode, confirmed.body).toBe(200);
      return sessionFrom(confirmed);
    }

    const commercial = await authenticate("comercial.e3");
    const manager = await authenticate("jefe.e3");
    const operations = await authenticate("autoriza.e3");
    const otherOperations = await authenticate("otro.recinto.e3");
    const supervisor = await authenticate("supervisa.e3");
    const depositor = await authenticate("depositante.e3", false);
    const outsider = await authenticate("fuera.e3");
    type Session = ReturnType<typeof sessionFrom>;
    const get = (url: string, headers: Session) => app.inject({ url, headers });
    const write = (
      method: "POST" | "PATCH",
      url: string,
      headers: Session,
      payload?: object,
      version?: number,
    ) =>
      app.inject({
        method,
        url,
        headers: {
          ...headers,
          origin,
          ...(version ? { "if-match": '"' + version + '"' } : {}),
        },
        payload,
      });

    const warehouse = await write("POST", "/v1/wms/warehouses", supervisor, {
      recintoId: recinto,
      code: "W-A",
      name: "Almacén principal",
    });
    expect(warehouse.statusCode, warehouse.body).toBe(201);
    expect(
      (
        await write("POST", "/v1/wms/warehouses", supervisor, {
          recintoId: otherRecinto,
          code: "W-B",
          name: "Otro recinto",
        })
      ).statusCode,
    ).toBe(404);
    const zone = await write("POST", "/v1/wms/zones", supervisor, {
      warehouseId: warehouse.json().id,
      code: "Q",
      kind: "cuarentena",
    });
    expect(zone.statusCode, zone.body).toBe(201);
    const location = await write("POST", "/v1/wms/locations", supervisor, {
      zoneId: zone.json().id,
      code: "Q-01",
      maxHandlingUnits: 10,
      maxWeightKg: "800",
    });
    expect(location.statusCode, location.body).toBe(201);
    const block = await write(
      "PATCH",
      "/v1/wms/locations/" + location.json().id,
      supervisor,
      {
        maxHandlingUnits: 10,
        maxWeightKg: "800",
        blockedReason: "Inspección de estantería",
      },
      location.json().rowVersion,
    );
    expect(block.statusCode, block.body).toBe(200);
    const map = await get("/v1/wms/layout", operations);
    expect(map.json().warehouses[0].zones[0].locations[0]).toMatchObject({
      code: "Q-01",
      maxHandlingUnits: 10,
      blockedReason: "Inspección de estantería",
    });
    expect(
      (await get("/v1/wms/layout", otherOperations)).json().warehouses,
    ).toEqual([]);
    expect((await get("/v1/wms/layout", depositor)).statusCode).toBe(403);

    const site = await write("POST", "/v1/agd/sites", operations, {
      recintoId: recinto,
      capacityUnits: "100",
      capacityUom: "PAL",
    });
    expect(site.statusCode, site.body).toBe(201);
    expect(site.json()).toMatchObject({
      authorized: false,
      reservedUnits: "0",
    });
    expect(
      (
        await write("POST", "/v1/agd/sites", operations, {
          recintoId: otherRecinto,
          capacityUnits: "100",
          capacityUom: "PAL",
        })
      ).statusCode,
    ).toBe(404);
    expect((await get("/v1/agd/sites", otherOperations)).json().sites).toEqual(
      [],
    );

    const sellerOrder = (
      await admin.query<{ id: string; order_id: string }>(
        `
      with basket as (
        insert into market.carts(organization_id,user_id,currency,status) values($1,$2,'USD','convertido') returning id
      ), parent as (
        insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash)
        select $1,id,'ORD-E3','USD',130,$2,clock_timestamp(),repeat('a',64) from basket returning id
      )
      insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total)
      select $3,$1,id,'SUB-E3','Proveedor','Cliente pruebas','USD',130 from parent returning id,order_id
    `,
        [buyer, buyerUser, owner],
      )
    ).rows[0]!;
    await admin.query(
      `
      with request as (
        insert into market.rfqs(organization_id,code,subject,requirements,respond_by)
        values($1,'RFQ-E3','Depósito','Almacenar pallets',clock_timestamp()+interval '2 days') returning id
      ), invited as (
        insert into market.rfq_invitations(organization_id,counterparty_org_id,rfq_id,code,subject,requirements,respond_by)
        select $1,$2,id,'INV-E3','Depósito','Almacenar pallets',clock_timestamp()+interval '2 days' from request returning id,rfq_id
      ), quote as (
        insert into market.quotations(organization_id,counterparty_org_id,rfq_id,rfq_invitation_id,code,version_no,currency,total,
          valid_until,terms,status,accepted_by,accepted_at)
        select $2,$1,rfq_id,id,'COT-E3',1,'USD',130,clock_timestamp()+interval '2 days',
          'Almacenaje cubierto, carga general','aceptada',$3,clock_timestamp() from invited returning id
      ), line as (
        insert into market.quotation_lines(organization_id,counterparty_org_id,quotation_id,line_no,description,charge_basis,
          quantity,days,unit_price,line_total)
        select $2,$1,id,1,'Almacenaje','unidad_dia',100,1,1.30,130 from quote returning id
      )
      insert into market.order_items(organization_id,counterparty_org_id,seller_order_id,quotation_line_id,executor,description,
        charge_basis,quantity,days,uom_code,unit_price,line_total)
      select $2,$1,$4,id,'agd','Almacenaje','unidad_dia',100,1,'PAL',1.30,130 from line
    `,
      [buyer, owner, buyerUser, sellerOrder.id],
    );

    await admin.query(
      `
      insert into ops.outbox_events(name,version,organization_id,aggregate_type,aggregate_id,payload)
      values('market.order.confirmed',1,$1,'seller_order',$2,'{"executors":["agd"]}')
    `,
      [owner, sellerOrder.id],
    );
    const registry = new EventRegistry();
    const drafts = new ContractDrafts(
      worker,
      new DepositOrderSource(worker),
      new SequenceService(worker),
      new AuditWriter(worker),
    );
    new DepositContractConsumer(worker, drafts, registry).onModuleInit();
    const dispatcher = new EventDispatcher(worker, registry);
    await dispatcher.drain();
    await dispatcher.drain();
    const list = await get("/v1/agd/contracts", commercial);
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json().items).toHaveLength(1);
    const draft = list.json().items[0];
    expect(draft).toMatchObject({
      status: "borrador",
      sellerOrderCode: "SUB-E3",
      rates: [
        {
          concept: "Almacenaje",
          chargeBasis: "unidad_dia",
          unitPrice: "1.300000",
          uomCode: "PAL",
        },
      ],
      sourceTerms: ["Almacenaje cubierto, carga general"],
    });
    expect(
      (
        await write("POST", "/v1/agd/contracts", commercial, {
          sellerOrderId: sellerOrder.id,
        })
      ).json().id,
    ).toBe(draft.id);
    const contractUrl = "/v1/agd/contracts/" + draft.id;
    expect((await get(contractUrl, outsider)).statusCode).toBe(404);
    expect((await get(contractUrl, depositor)).statusCode).toBe(200);

    async function evidence(type: string, code: string) {
      const doc = (
        await admin.query<{ id: string }>(
          `
        insert into docs.documents(organization_id,code,type_code,title,issuer_name)
        values($1,$2,$3,$2,'Emisor de prueba') returning id
      `,
          [owner, code, type],
        )
      ).rows[0]!.id;
      const version = (
        await admin.query<{ id: string }>(
          `
        insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,size_bytes,storage_ref,
          original_name,status,uploaded_by,valid_until)
        values($1,$2,1,repeat('a',64),'application/pdf',20,'fixture','prueba.pdf','aprobado',$3,current_date+180) returning id
      `,
          [owner, doc, writer],
        )
      ).rows[0]!.id;
      await admin.query(
        "update docs.documents set current_version_id=$1 where id=$2",
        [version, doc],
      );
      return { doc, version };
    }

    const signature = await evidence("AGD-AGD-DOC-INF-004", "DOC-CONTRATO-E3");
    const dates = (
      await admin.query<{ starts: string; ends: string; expected: Date }>(`
      select (current_date-2)::text as starts,(current_date+60)::text as ends,now()+interval '2 days' as expected
    `)
    ).rows[0]!;
    const terms = {
      siteId: site.json().id,
      goodsDescription: "Carga general en pallets",
      declaredValue: "1520.50",
      startsOn: dates.starts,
      endsOn: dates.ends,
    };
    const missingSignature = await write(
      "PATCH",
      contractUrl,
      commercial,
      terms,
      draft.rowVersion,
    );
    expect(missingSignature.statusCode, missingSignature.body).toBe(200);
    expect(
      (
        await write(
          "POST",
          contractUrl + "/submit",
          commercial,
          undefined,
          missingSignature.json().rowVersion,
        )
      ).statusCode,
    ).toBe(422);
    const updated = await write(
      "PATCH",
      contractUrl,
      commercial,
      { ...terms, signedDocumentVersionId: signature.version },
      missingSignature.json().rowVersion,
    );
    expect(updated.statusCode, updated.body).toBe(200);
    expect(
      (await get("/v1/agd/contract-evidence", commercial)).json(),
    ).toContainEqual(expect.objectContaining({ id: signature.version }));
    const submitted = await write(
      "POST",
      contractUrl + "/submit",
      commercial,
      undefined,
      updated.json().rowVersion,
    );
    expect(submitted.statusCode, submitted.body).toBe(200);
    const self = await write(
      "POST",
      contractUrl + "/approve",
      commercial,
      undefined,
      submitted.json().rowVersion,
    );
    expect(self.json().code).toBe("SAME_PERSON");
    const ready = await write(
      "POST",
      contractUrl + "/approve",
      manager,
      undefined,
      submitted.json().rowVersion,
    );
    expect(ready.statusCode, ready.body).toBe(200);
    expect(ready.json().status).toBe("vigente");
    expect((await get(contractUrl, otherOperations)).statusCode).toBe(404);
    expect((await get(contractUrl, depositor)).json().capacityUom).toBe("PAL");
    expect(
      (
        await admin.query("select status from market.orders where id=$1", [
          sellerOrder.order_id,
        ])
      ).rows[0]!.status,
    ).toBe("en_ejecucion");
    expect(
      (
        await admin.query(
          "select status from market.seller_orders where id=$1",
          [sellerOrder.id],
        )
      ).rows[0]!.status,
    ).toBe("en_ejecucion");

    const arrival = {
      contractId: draft.id,
      expectedAt: dates.expected.toISOString(),
      origin: "Puerto",
      lines: [
        {
          description: "Pallets de prueba",
          quantity: "60",
          uom: "PAL",
          blReference: "BL-001",
        },
      ],
    };
    const first = await write(
      "POST",
      "/v1/agd/inbound-orders",
      depositor,
      arrival,
    );
    const second = await write(
      "POST",
      "/v1/agd/inbound-orders",
      depositor,
      arrival,
    );
    expect(first.statusCode, first.body).toBe(201);
    expect(second.statusCode, second.body).toBe(201);
    const firstOrder = first.json();
    const secondOrder = second.json();
    const edit = await write(
      "PATCH",
      "/v1/agd/inbound-orders/" + firstOrder.id,
      depositor,
      {
        expectedAt: arrival.expectedAt,
        origin: "Puerto de origen",
        lines: arrival.lines,
      },
      firstOrder.rowVersion,
    );
    expect(edit.statusCode, edit.body).toBe(200);
    const authorize = (
      item: { id: string; rowVersion: number },
      actor: Session = operations,
    ) =>
      write(
        "POST",
        "/v1/agd/inbound-orders/" + item.id + "/authorize",
        actor,
        undefined,
        item.rowVersion,
      );
    expect((await authorize(edit.json())).json().code).toBe(
      "SITE_NOT_AUTHORIZED",
    );
    expect((await authorize(edit.json(), otherOperations)).statusCode).toBe(
      404,
    );
    expect((await authorize(edit.json(), depositor)).statusCode).toBe(403);

    const permit = await evidence("AGD-SID-DOC-INF-001", "DOC-HABILITACION-E3");
    await admin.query(
      `
      insert into core.org_authorizations(organization_id,recinto_id,kind,number,issued_by,valid_from,valid_until,document_id,
        document_version_id,status,reviewed_by)
      values($1,$2,'Operación','HAB-E3','Emisor',current_date-2,current_date+90,$3,$4,'vigente',$5)
    `,
      [owner, recinto, permit.doc, permit.version, managerId],
    );
    const outcomes = await Promise.all([
      authorize(edit.json()),
      authorize(secondOrder),
    ]);
    expect(
      outcomes.map((result) => result.statusCode).sort(),
      outcomes.map((result) => result.body).join("\n"),
    ).toEqual([200, 422]);
    const authorized = outcomes
      .find((result) => result.statusCode === 200)!
      .json();
    expect(authorized).toMatchObject({
      status: "autorizada",
      authorizedAt: expect.any(String),
    });
    expect(
      outcomes.find((result) => result.statusCode === 422)!.json().code,
    ).toBe("CAPACITY_EXCEEDED");
    const updatedSites = await get("/v1/agd/sites", operations);
    expect(updatedSites.json().sites[0]).toMatchObject({
      authorized: true,
      reservedUnits: "60.0000",
    });
    const shrink = await write(
      "PATCH",
      "/v1/agd/sites/" + site.json().id,
      operations,
      { capacityUnits: "50", capacityUom: "PAL" },
      site.json().rowVersion,
    );
    expect(shrink.json().code).toBe("CAPACITY_EXCEEDED");
    expect(
      (await get("/v1/agd/inbound-orders/" + authorized.id, outsider))
        .statusCode,
    ).toBe(404);
    expect(
      (await get("/v1/agd/inbound-orders/" + authorized.id, depositor)).json()
        .status,
    ).toBe("autorizada");
  } finally {
    await app.close();
    await worker.onApplicationShutdown();
    await admin.end();
    await fixture.close();
  }
}, 50_000);
