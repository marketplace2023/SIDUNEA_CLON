import { MessageService } from "../../src/modules/messaging/index.js";
import { WarehouseNotices } from "../../src/modules/agd-release/index.js";
import { ReleaseNotices } from "../../src/modules/customs/index.js";
import { x12 } from "../../src/platform/edi/x12.js";
import { NightlyComparisons } from "../../src/modules/audit-support/index.js";
import { nightlyDefinitions } from "../../src/comparisons.js";
import { mkdtemp, rm } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { TOTP } from "otpauth";
import { expect, inject, it } from "vitest";
import {
  completeWorkflowDemo,
  seedWorkflowQuote,
} from "../../dev/workflow-data.js";
import {
  ExitPassService,
  CustomsConsumer,
  CustomsJobs,
} from "../../src/modules/customs/index.js";
import { createApp } from "../../src/create-app.js";
import {
  ReceptionPdfConsumer,
  ReconciliationService,
  custodyReconciliationJob,
  custodyReconciliationTime,
  ReservationsService,
} from "../../src/modules/agd-core/index.js";
import { WarehouseReservations } from "../../src/modules/wms/index.js";
import { SequenceService } from "../../src/modules/identity/index.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { AuditWriter } from "../../src/platform/audit/audit-writer.js";
import { Database } from "../../src/platform/db/database.js";
import { NotificationConsumers } from "../../src/modules/audit-support/application/notification-consumers.js";
import { TransferConsumer } from "../../src/modules/tos/index.js";
import { EventDispatcher } from "../../src/platform/events/dispatcher.js";
import { EventRegistry } from "../../src/platform/events/registry.js";
import { FiscalJobs } from "../../src/modules/tax-compliance/application/fiscal.jobs.js";
import { Outbox } from "../../src/platform/events/outbox.js";
import { FileStore } from "../../src/platform/files/file-store.js";
import { JobRunner } from "../../src/platform/jobs/runner.js";
import { JobScheduler } from "../../src/platform/jobs/scheduler.js";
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
import { runDeliveryLoad } from "../load/delivery.js";
import { runRegimes } from "./regimes.js";

// eslint-disable-next-line turbo/no-undeclared-env-vars -- Vitest sets MODE from its CLI flag.
const deliveryLoad = import.meta.env.MODE === "delivery-load";
const workflowDemo = inject("workflowDemo");

it.each(workflowDemo ? [1] : deliveryLoad ? [60] : [1, 60])(
  deliveryLoad
    ? "mide la entrega bajo carga con un lote de %i pallets"
    : "recibe 98 de 100 pallets y despacha %i con control de puerta y kardex",
  async (outgoing) => {
    const fixture = workflowDemo ?? (await createTestDatabase());
    const root =
      workflowDemo?.files ?? (await mkdtemp(join(tmpdir(), "agd-reception-")));
    const scanner = createServer((socket) => {
      let request = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        request = Buffer.concat([request, chunk]);
        if (
          request.length >= 14 &&
          request.subarray(-4).equals(Buffer.alloc(4))
        )
          socket.end("stream: OK\0");
      });
    });
    await new Promise<void>((resolve) =>
      scanner.listen(0, "127.0.0.1", resolve),
    );
    const address = scanner.address();
    if (!address || typeof address === "string")
      throw new Error("Scanner fixture unavailable");
    const admin = new Client({ connectionString: fixture.adminUrl });
    const worker = new Database(fixture.workerUrl);
    const app = await createApp({
      ...testConfig(fixture.appUrl),
      FILES_DIR: root,
      CLAMAV_PORT: address.port,
    });
    try {
      await seedBranches(fixture.adminUrl);
      await admin.connect();
      async function id(sql: string, args: unknown[] = []) {
        return (await admin.query<{ id: string }>(sql, args)).rows[0]!.id;
      }
      const org = branches[0].org;
      const [recinto, otherRecinto] = branches[0].recintos;
      const buyer = await id(`
      insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
      values('Depositante de recepción','Depositante','J-11602398-1','cliente','verificada') returning id
    `);
      await admin.query(
        "update core.organizations set status='verificada' where id=any($1::uuid[])",
        [branches.map((branch) => branch.org)],
      );
      const digest = await createPasswordHash(strongPassword);
      async function actor(
        login: string,
        role: string,
        company = org,
        facility: string | null = recinto,
      ) {
        const person = await id(
          "insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id",
          [login, digest],
        );
        await admin.query(
          `
        insert into core.memberships(user_id,organization_id,recinto_id,role_id) select $1,$2,$3,id from core.roles where code=$4
      `,
          [person, company, facility, role],
        );
        return person;
      }
      const receiverId = await actor("recibe.wms", "agd_recepcion");
      await actor("operaciones.wms", "agd_operaciones");
      await actor("finanzas.wms", "finanzas", org, null);
      const counterId = await actor("cuenta.wms", "wms_operario");
      await actor("recuenta.wms", "wms_operario");
      await actor("otro.recinto.wms", "wms_operario", org, otherRecinto);
      await actor(
        "otro.agd.wms",
        "agd_recepcion",
        branches[1].org,
        branches[1].recintos[0],
      );
      const buyerId = await actor("dueno.wms", "depositante", buyer, null);
      async function evidence(
        type: string,
        code: string,
        company = org,
        image = false,
      ) {
        const doc = await id(
          `
        insert into docs.documents(organization_id,code,type_code,title,issuer_name)
        values($1,$2,$3,$2,'Recepción') returning id
      `,
          [company, code, type],
        );
        const version = await id(
          `
        insert into docs.document_versions(organization_id,document_id,version_no,sha256,mime_type,size_bytes,storage_ref,
          original_name,status,uploaded_by,valid_until) values($1,$2,1,repeat('a',64),$4,42,$5,
          $6,'aprobado',$3,current_date+90) returning id
      `,
          [
            company,
            doc,
            receiverId,
            ...(image
              ? ["image/webp", "fixture-foto", "foto.webp"]
              : ["application/pdf", "fixture", "documento.pdf"]),
          ],
        );
        await admin.query(
          "update docs.documents set current_version_id=$1 where id=$2",
          [version, doc],
        );
        return { doc, version };
      }
      const permit = await evidence("AGD-SID-DOC-INF-001", "HABIL-WMS");
      const authorization = await id(
        `
      insert into core.org_authorizations(organization_id,recinto_id,kind,number,issued_by,valid_from,valid_until,
        document_id,document_version_id,status,reviewed_by)
      values($1,$2,'Operación','HABIL-WMS','Emisor',current_date-10,current_date+90,$3,$4,'vigente',$5) returning id
    `,
        [org, recinto, permit.doc, permit.version, receiverId],
      );
      const signature = await evidence("AGD-AGD-DOC-INF-004", "CONTRATO-WMS");
      const quote = workflowDemo
        ? await seedWorkflowQuote(admin, buyer, org, buyerId, receiverId)
        : undefined;
      const source = await id(
        `
      with basket as (
        insert into market.carts(organization_id,user_id,currency,status) values($1,$2,'USD','convertido') returning id
      ), cart_item as (
        insert into market.cart_items(cart_id,quotation_id,organization_id,seller_id,seller_name,description,quantity)
        select id,$4,$1,$3,'Almacén','Recepción, almacenaje y maniobra',1 from basket where $4::uuid is not null
      ), parent as (
        insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash,status)
        select $1,id,'ORD-WMS','USD',$5,$2,clock_timestamp(),repeat('a',64),'en_ejecucion' from basket returning id
      ) insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total,status)
        select $3,$1,id,'SUB-WMS','Almacén','Depositante','USD',$5,'en_ejecucion' from parent returning id
    `,
        [buyer, buyerId, org, quote?.id ?? null, quote ? 390 : 100],
      );
      const site = await id(
        `
      insert into agd.agd_sites(organization_id,recinto_id,capacity_units,capacity_uom) values($1,$2,100,'PAL') returning id
    `,
        [org, recinto],
      );
      const contract = await id(
        `
      insert into agd.deposit_contracts(organization_id,counterparty_org_id,code,site_id,site_name,capacity_uom,seller_order_id,
        currency,goods_description,declared_value,starts_on,ends_on,signed_document_id,signed_document_version_id,status,drafted_by,approved_by)
      values($1,$2,'DEP-WMS',$3,'Recinto de prueba','PAL',$4,'USD','Pallets',100,current_date-10,current_date+30,$5,$6,'vigente',$7,$8)
      returning id
    `,
        [
          org,
          buyer,
          site,
          source,
          signature.doc,
          signature.version,
          counterId,
          receiverId,
        ],
      );
      const order = await id(
        `
      insert into agd.inbound_orders(organization_id,counterparty_org_id,code,contract_id,expected_at,origin,
        status,authorized_by,authorized_at,authorization_id)
      values($1,$2,'ING-WMS',$3,clock_timestamp(),'Puerto','autorizada',$4,clock_timestamp(),$5) returning id
    `,
        [org, buyer, contract, receiverId, authorization],
      );
      await admin.query(
        `
      insert into agd.inbound_lines(organization_id,counterparty_org_id,inbound_order_id,line_no,description,expected_qty,uom_code,bl_reference)
      values($1,$2,$3,1,'Pallets A',60,'PAL','HBL-A'),($1,$2,$3,2,'Pallets B',40,'PAL','HBL-B')
    `,
        [org, buyer, order],
      );
      const warehouse = await id(
        `
      insert into wms.warehouses(organization_id,recinto_id,code,name) values($1,$2,'W-1','Almacén 1') returning id
    `,
        [org, recinto],
      );
      const outsideWarehouse = await id(
        `
      insert into wms.warehouses(organization_id,recinto_id,code,name) values($1,$2,'W-2','Almacén 2') returning id
    `,
        [org, otherRecinto],
      );
      async function location(code: string, kind: string, capacity: number) {
        return id(
          `
        with zone as (
          insert into wms.zones(organization_id,warehouse_id,code,kind) values($1,$2,$3,$4) returning id
        ) insert into wms.locations(organization_id,zone_id,code,max_handling_units)
          select $1,id,$3,$5 from zone returning id
      `,
          [org, warehouse, code, kind, capacity],
        );
      }
      const storage = await location("D-01", "almacenaje", 96);
      const quarantine = await location("Q-01", "cuarentena", 2);
      const tight = await location("D-02", "almacenaje", 1);

      async function login(user: string, mfa = false) {
        const response = await post(app, "login", {
          login: user,
          password: strongPassword,
        });
        expect(response.statusCode, response.body).toBe(200);
        const session = sessionFrom(response);
        if (!mfa) return session;
        const setup = await post(
          app,
          "mfa/setup",
          { password: strongPassword },
          session,
        );
        expect(setup.statusCode, setup.body).toBe(200);
        const code = new TOTP({
          issuer: "AGD",
          label: user,
          secret: setup.json().secret,
        }).generate();
        return sessionFrom(await post(app, "mfa/confirm", { code }, session));
      }
      const receiver = await login("recibe.wms");
      const counter = await login("cuenta.wms");
      const recount = await login("recuenta.wms");
      const otherSite = await login("otro.recinto.wms");
      const outsider = await login("otro.agd.wms");
      const depositor = await login("dueno.wms");
      type Session = ReturnType<typeof sessionFrom>;
      const get = (url: string, headers: Session) =>
        app.inject({ url, headers });
      const change = (
        url: string,
        headers: Session,
        version: number,
        payload: object,
        method: "POST" | "PATCH" = "POST",
      ) =>
        app.inject({
          method,
          url,
          headers: { ...headers, origin, "if-match": '"' + version + '"' },
          payload,
        });

      const target = "/v1/agd/inbound-orders/" + order;
      const arrival = {
        warehouseId: warehouse,
        vehiclePlate: "A12-BCD",
        driverName: "Conductor ficticio",
        driverNationalId: "V-100001",
        transportDocument: "GUIA-001",
        verified: true,
      };
      const wrong = await change(target + "/arrive", receiver, 1, {
        ...arrival,
        warehouseId: outsideWarehouse,
      });
      expect(wrong.json().code).toBe("WAREHOUSE_NOT_ELIGIBLE");
      expect(
        (await change(target + "/arrive", depositor, 1, arrival)).statusCode,
      ).toBe(403);
      await admin.query(
        "update core.org_authorizations set status='vencida' where id=$1",
        [authorization],
      );
      expect(
        (await change(target + "/arrive", receiver, 1, arrival)).json().code,
      ).toBe("SITE_NOT_AUTHORIZED");
      await admin.query(
        "update core.org_authorizations set status='vigente' where id=$1",
        [authorization],
      );
      const arrived = await change(target + "/arrive", receiver, 1, arrival);
      expect(arrived.statusCode, arrived.body).toBe(200);
      const receiptId = arrived.json().receiptId;
      const blindUrl = "/v1/wms/receipts/" + receiptId;
      const blind = await get(blindUrl, counter);
      expect(blind.statusCode, blind.body).toBe(200);
      const [first, second] = blind.json().lines;
      expect(blind.body).not.toMatch(
        /expected|received|first_qty|driver|quantity|damaged/,
      );
      expect((await get(blindUrl, otherSite)).statusCode).toBe(404);
      expect((await get(target + "/reception", outsider)).statusCode).toBe(404);
      expect((await get(target, counter)).statusCode).toBe(403);

      const body = {
        carrierRepresentative: "Transportista ficticio",
        storageLocationId: storage,
        quarantineLocationId: quarantine,
      };
      expect(
        (await change(target + "/confirm", receiver, 2, body)).json().code,
      ).toBe("COUNT_REQUIRED");
      const a = await change(
        blindUrl + "/count",
        counter,
        blind.json().rowVersion,
        { lineId: first.id, stage: "conteo", quantity: "60", damaged: "0" },
      );
      expect(a.statusCode, a.body).toBe(200);

      const boundary = "photo-receipt-fixture";
      const pixel = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2XcAAAAASUVORK5CYII=",
        "base64",
      );
      const photo = await app.inject({
        method: "POST",
        url: blindUrl + "/photos?lineId=" + second.id,
        headers: {
          ...counter,
          origin,
          "content-type": "multipart/form-data; boundary=" + boundary,
          "idempotency-key": "fixture-photo",
        },
        payload: Buffer.concat([
          Buffer.from(
            "--" +
              boundary +
              '\r\nContent-Disposition: form-data; name="file"; filename="conteo.png"\r\nContent-Type: image/png\r\n\r\n',
          ),
          pixel,
          Buffer.from("\r\n--" + boundary + "--\r\n"),
        ]),
      });
      expect(photo.statusCode, photo.body).toBe(201);
      const photoId = photo.json().versionId;
      const b = await change(
        blindUrl + "/count",
        counter,
        a.json().rowVersion,
        {
          lineId: second.id,
          stage: "conteo",
          quantity: "37",
          damaged: "2",
          photoVersionIds: [photoId],
        },
      );
      expect(b.statusCode, b.body).toBe(200);
      expect(b.json().lines[1]).toMatchObject({
        stage: "reconteo",
        canCount: false,
      });
      expect(b.body).not.toMatch(/expected|quantity|damaged|photoVersion/);
      const blocked = await change(
        blindUrl + "/count",
        counter,
        b.json().rowVersion,
        { lineId: second.id, stage: "reconteo", quantity: "38", damaged: "2" },
      );
      expect(blocked.json().code).toBe("SAME_PERSON");
      const ready = await change(
        blindUrl + "/count",
        recount,
        b.json().rowVersion,
        { lineId: second.id, stage: "reconteo", quantity: "38", damaged: "2" },
      );
      expect(ready.statusCode, ready.body).toBe(200);
      expect(ready.json().status).toBe("contada");
      const tooSmall = await change(target + "/confirm", receiver, 2, {
        ...body,
        storageLocationId: tight,
      });
      expect(tooSmall.json().code).toBe("LOCATION_CAPACITY_EXCEEDED");
      expect(
        (await admin.query("select count(*)::int as n from wms.handling_units"))
          .rows[0]!.n,
      ).toBe(0);
      const [one, two] = await Promise.all([
        change(target + "/confirm", receiver, 2, body),
        change(target + "/confirm", receiver, 2, body),
      ]);
      expect(one.statusCode, one.body).toBe(200);
      expect(two.statusCode, two.body).toBe(200);
      const act = one.json();
      expect(two.json().id).toBe(act.id);
      expect(act.lines).toMatchObject([
        {
          blReference: "HBL-A",
          expected: "60.0000",
          received: "60.0000",
          damaged: "0.0000",
          second: null,
        },
        {
          blReference: "HBL-B",
          expected: "40.0000",
          received: "38.0000",
          damaged: "2.0000",
          first: { quantity: "37.0000", photoVersionIds: [photoId] },
          second: { quantity: "38.0000" },
        },
      ]);
      expect(act.discrepancies).toMatchObject([
        { lineNo: 2, kind: "faltante", quantity: "2.0000" },
        { lineNo: 2, kind: "dano", quantity: "2.0000" },
      ]);
      const buyerRecord = await get(target + "/reception", depositor);
      expect(buyerRecord.json().act.lines[1].first.photoVersionIds).toEqual([]);
      const board = await get(
        "/v1/wms/handling-units?receiptId=" + receiptId + "&limit=200",
        counter,
      );
      expect(board.statusCode, board.body).toBe(200);
      const units = board.json().items as {
        id: string;
        lpn: string;
        stockStatus: string;
        rowVersion: number;
        location: string;
      }[];
      expect(
        units.filter((unit) => unit.stockStatus === "disponible"),
      ).toHaveLength(96);
      expect(
        units.filter((unit) => unit.stockStatus === "cuarentena"),
      ).toHaveLength(2);
      expect(new Set(units.map((unit) => unit.lpn)).size).toBe(98);
      const held = units.find((unit) => unit.stockStatus === "cuarentena")!;
      expect(
        (
          await change(
            "/v1/wms/handling-units/" + held.id + "/putaway",
            counter,
            held.rowVersion,
            { locationId: storage },
          )
        ).json().code,
      ).toBe("LOCATION_NOT_ELIGIBLE");
      const good = units
        .filter((unit) => unit.stockStatus === "disponible")
        .slice(0, 2);
      const placements = await Promise.all(
        good.map((unit) =>
          change(
            "/v1/wms/handling-units/" + unit.id + "/putaway",
            counter,
            unit.rowVersion,
            { locationId: tight },
          ),
        ),
      );
      expect(
        placements.map((placement) => placement.statusCode).sort(),
      ).toEqual([200, 422]);
      const moved = placements
        .find((placement) => placement.statusCode === 200)!
        .json();
      const kardexPath =
        "/v1/wms/kardex?limit=1&ownerId=" + buyer + "&lpn=" + moved.lpn;
      const latestMovement = await get(kardexPath, counter);
      expect(latestMovement.statusCode, latestMovement.body).toBe(200);
      const latest = latestMovement.json();
      expect(latest.items).toMatchObject([
        {
          kind: "ubicacion",
          delta: "0.0000",
          balance: "1.0000",
          ownerId: buyer,
        },
      ]);
      expect(latest.nextCursor).toBe(latest.items[0].id);
      const previous = await get(
        kardexPath + "&cursor=" + latest.nextCursor,
        counter,
      );
      expect(previous.json()).toMatchObject({
        items: [{ kind: "entrada", delta: "1.0000", balance: "1.0000" }],
        nextCursor: null,
      });
      for (const session of [otherSite, outsider]) {
        const response = await get(kardexPath, session);
        expect(response.json()).toEqual({ items: [], nextCursor: null });
      }
      expect((await get(kardexPath, depositor)).statusCode).toBe(403);
      expect(
        (await get(kardexPath + "&from=2030-01-02&through=2030-01-01", counter))
          .statusCode,
      ).toBe(400);
      const totals = await admin.query(`
      select (select sum(delta)::text from wms.stock_moves) as ledger,(select sum(quantity)::text from wms.handling_units) as stock,
        (select sum(received_qty)::text from agd.custody_records) as custody,(select count(*)::int from wms.quarantine_cases) as quarantines
    `);
      expect(totals.rows[0]).toEqual({
        ledger: "98.0000",
        stock: "98.0000",
        custody: "98.0000",
        quarantines: 2,
      });
      await expect(
        admin.query("update wms.handling_units set quantity=2 where id=$1", [
          good[0]!.id,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
      const occupied = await get("/v1/agd/sites", receiver);
      expect(occupied.json().sites[0]).toMatchObject({
        occupiedUnits: "98.0000",
        reservedUnits: "0",
      });

      const registry = new EventRegistry();
      new TransferConsumer(
        worker,
        registry,
        new Outbox(worker),
        new SequenceService(worker),
      ).onModuleInit();
      new ReceptionPdfConsumer(
        worker,
        registry,
        new FileStore(root),
        new SequenceService(worker),
        new AuditWriter(worker),
      ).onModuleInit();
      new CustomsConsumer(worker, registry, new Outbox(worker)).onModuleInit();
      const mailman = new MessageService(
        worker,
        new AuditWriter(worker),
        new Outbox(worker),
      );
      new WarehouseNotices(worker, registry, mailman).onModuleInit();
      new ReleaseNotices(worker, registry, mailman).onModuleInit();
      const jobs = new EventDispatcher(worker, registry);
      await jobs.drain();
      await jobs.drain();
      const pdf = await get(target + "/reception/pdf", depositor);
      expect(pdf.statusCode, pdf.body).toBe(200);
      expect(pdf.headers["content-type"]).toContain("application/pdf");
      expect(pdf.body.startsWith("%PDF-")).toBe(true);
      expect((await get(target + "/reception/pdf", outsider)).statusCode).toBe(
        404,
      );
      const actWithPdf = (await get(target + "/reception", receiver)).json()
        .act;
      expect(actWithPdf.pdfReady).toBe(true);
      const signed = await evidence("AGD-AGD-DOC-INF-006", "ACTA-FIRMADA-WMS");
      const linked = await change(
        target + "/signed-act",
        receiver,
        actWithPdf.rowVersion,
        { versionId: signed.version },
        "PATCH",
      );
      expect(linked.statusCode, linked.body).toBe(200);
      expect(linked.json().signedVersionId).toBe(signed.version);

      const operations = await login("operaciones.wms", true);
      const finance = await login("finanzas.wms", true);
      const followup = await get(target + "/follow-up", operations);
      expect(followup.statusCode, followup.body).toBe(200);
      expect((await get(target + "/follow-up", outsider)).statusCode).toBe(404);
      const received = followup.json();
      const [shortage, damage] = received.discrepancies;
      const close = () =>
        change(target + "/close", operations, received.rowVersion, {});
      const blockedClose = await close();
      expect(blockedClose.statusCode, blockedClose.body).toBe(422);
      expect(blockedClose.json().code).toBe("UNASSIGNED_DISCREPANCIES");
      const shortageUrl = "/v1/agd/discrepancies/" + shortage.id;
      expect(
        (
          await change(
            shortageUrl,
            depositor,
            shortage.rowVersion,
            { responsible: "transportista" },
            "PATCH",
          )
        ).statusCode,
      ).toBe(403);
      const assigned = await change(
        shortageUrl,
        operations,
        shortage.rowVersion,
        { responsible: "transportista" },
        "PATCH",
      );
      expect(assigned.statusCode, assigned.body).toBe(200);
      expect(assigned.json()).toMatchObject({
        responsible: "transportista",
        status: "en_analisis",
      });
      expect(
        (
          await change(
            shortageUrl,
            operations,
            shortage.rowVersion,
            { responsible: "agd" },
            "PATCH",
          )
        ).statusCode,
      ).toBe(409);
      const damageUrl = "/v1/agd/discrepancies/" + damage.id + "/resolve";
      const rejected = await change(damageUrl, operations, damage.rowVersion, {
        evidenceVersionId: signed.version,
        resolution: "Revisión del embalaje",
      });
      expect(rejected.statusCode, rejected.body).toBe(422);
      const differenceReport = await evidence(
        "AGD-AGD-DOC-INF-014",
        "ACTA-DIFERENCIAS",
      );
      const resolved = await change(damageUrl, operations, damage.rowVersion, {
        evidenceVersionId: differenceReport.version,
        resolution: "El daño queda documentado en el acta.",
      });
      expect(resolved.statusCode, resolved.body).toBe(200);
      expect(resolved.json()).toMatchObject({
        status: "resuelta",
        evidenceVersionId: differenceReport.version,
      });
      expect(
        (await get("/v1/documents/" + differenceReport.doc, operations)).json()
          .links,
      ).toContainEqual({
        entityType: "discrepancy",
        entityId: damage.id,
        purpose: "resolucion",
      });
      const closed = await close();
      expect(closed.statusCode, closed.body).toBe(200);
      expect(closed.json()).toMatchObject({
        status: "cerrada",
        closedAt: expect.any(String),
      });
      expect((await close()).json().closedAt).toBe(closed.json().closedAt);
      const depositorFollowup = (
        await get(target + "/follow-up", depositor)
      ).json();
      expect(depositorFollowup.discrepancies[1]).toMatchObject({
        status: "resuelta",
        evidenceVersionId: null,
      });

      const stockUrl = "/v1/agd/custody-stock?contractId=" + contract;
      const stock = await get(stockUrl, operations);
      expect(stock.statusCode, stock.body).toBe(200);
      const lots = stock.json().items;
      const lot = lots.find(
        (item: { balance: string }) => item.balance === "60.0000",
      );
      expect(lot).toMatchObject({ available: "60.0000", reserved: "0.0000" });
      await actor("custodio.wms", "agd_custodio");
      await actor("hse.wms", "agd_hse", org, otherRecinto);
      const custodian = await login("custodio.wms");
      const otherHse = await login("hse.wms");
      const inspectionUrl = "/v1/agd/inspections";
      const inspect = (headers: typeof custodian) =>
        app.inject({
          method: "POST",
          url: inspectionUrl,
          headers: { ...headers, origin },
          payload: {
            custodyId: lot.id,
            result: "hallazgo",
            notes: "Precinto deteriorado",
          },
        });
      expect((await inspect(operations)).statusCode).toBe(403);
      expect((await inspect(otherHse)).statusCode).toBe(404);
      const observation = await inspect(custodian);
      expect(observation.statusCode, observation.body).toBe(201);
      const historyUrl = inspectionUrl + "?custodyId=" + lot.id;
      expect((await get(historyUrl, otherHse)).json()).toEqual([]);
      expect((await get(historyUrl, operations)).json()).toEqual([
        observation.json(),
      ]);
      expect(
        lots.find((item: { balance: string }) => item.balance === "38.0000")
          .available,
      ).toBe("36.0000");
      const agentOrg = await id(
        "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Agencia','Agencia','J-88300281-2','agente_aduanal','verificada') returning id",
      );
      await actor("agente.e4", "agente_aduanal", agentOrg, null);
      await actor("legal.e4", "agd_juridico", org, null);
      await actor("coordinador.e4", "aduana_coordinador", org, null);
      const agent = await login("agente.e4", true);
      const legal = await login("legal.e4", true);
      const coordinator = await login("coordinador.e4", true);
      const power = await evidence("AGD-AGD-DOC-INF-002", "PODER-E4");
      await admin.query(
        "update docs.documents set organization_id=$1 where id=$2",
        [buyer, power.doc],
      );
      await admin.query(
        "update docs.document_versions set organization_id=$1,uploaded_by=$3 where id=$2",
        [buyer, power.version, buyerId],
      );
      const dates = (
        await admin.query(
          "select (current_date-1)::text as start,(current_date+10)::text as finish",
        )
      ).rows[0];
      const command = async (
        path: string,
        headers: Session,
        payload: object,
        expected = 201,
      ) => {
        const response = await app.inject({
          method: "POST",
          url: "/v1/customs/" + path,
          headers: { ...headers, origin },
          payload,
        });
        expect(response.statusCode, path + " " + response.body).toBe(expected);
        return response.json().id;
      };
      const available = (
        await get("/v1/customs/mandate-options", depositor)
      ).json();
      expect(available.documents).toContainEqual(
        expect.objectContaining({ id: power.version }),
      );
      const mandateId = await command("mandates", depositor, {
        contractId: contract,
        agentId: agentOrg,
        license: "LIC-01",
        powers: ["crear", "editar"],
        versionId: power.version,
        from: dates.start,
        until: dates.finish,
      });
      const openCase = { mandateId, code: "EXP-01" };
      await command("cases", agent, openCase, 403);
      const reviewPath = "/v1/customs/mandates/" + mandateId + "/review";
      const approvedMandate = await change(reviewPath, legal, 1, {
        approve: true,
      });
      expect(approvedMandate.statusCode, approvedMandate.body).toBe(200);
      const caseId = await command("cases", agent, openCase);
      const blId = await command(
        "cases/" + caseId + "/bills-of-lading",
        agent,
        {
          caseId,
          number: "HBL-A",
          issuer: "Naviera",
          issuedOn: dates.start,
          loading: "USMIA",
          discharge: "VELAG",
          goods: "Pallets",
          packages: "60",
          weight: "600",
          uom: "PAL",
        },
      );
      const dossier = { caseId, blId, custodyId: lot.id };
      await command(
        "custody-dossiers",
        coordinator,
        {
          ...dossier,
          custodyId: lots.find((item: { id: string }) => item.id !== lot.id).id,
        },
        422,
      );
      const linkId = await command("custody-dossiers", coordinator, dossier);
      const linkPath = "/v1/customs/custody-dossiers/" + linkId + "/review";
      expect(
        (await change(linkPath, coordinator, 1, { approve: true })).statusCode,
      ).toBe(403);
      expect(
        (await change(linkPath, legal, 1, { approve: true })).statusCode,
      ).toBe(200);
      await actor("legal2.e4", "agd_juridico", org, null);
      const legal2 = await login("legal2.e4", true);
      const path = "cases/" + caseId + "/";
      const readOperations = async () => {
        const result = await get(
          "/v1/customs/" + path + "operations",
          coordinator,
        );
        expect(result.statusCode, result.body).toBe(200);
        return result.json();
      };
      const baseRule = {
        code: "IMP",
        source: "Fuente sintética",
        from: dates.start,
      };
      const ruleId = await command("regimes", legal, {
        ...baseRule,
        name: "Importación de prueba",
        direction: "importacion",
        requirements: [
          { type: "AGD-SID-DOC-INF-017", critical: true, stage: "liberacion" },
        ],
      });
      await command("regimes/" + ruleId + "/approve", legal, {}, 422);
      await command("regimes/" + ruleId + "/approve", legal2, {});
      const permissionId = await command("permit-requirements", legal, {
        ...baseRule,
        code: "PER",
        type: "AGD-SID-DOC-INF-003",
        prefix: "12",
      });
      await command(
        "permit-requirements/" + permissionId + "/approve",
        legal2,
        {},
      );
      await command(path + "regime", agent, { ruleId });
      const carrierOrg = await id(
        "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Naviera de prueba','Naviera de prueba','J-88300282-3','naviera','verificada') returning id",
      );
      const consolidatorOrg = await id(
        "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Consolidador de prueba','Consolidador de prueba','J-88300283-4','operador_logistico','verificada') returning id",
      );
      await actor("naviera.e4", "naviera", carrierOrg, null);
      await actor("consolida.e4", "operador_logistico", consolidatorOrg, null);
      const carrier = await login("naviera.e4");
      const consolidator = await login("consolida.e4");
      const inDays = (days: number) =>
        new Date(Date.now() + days * 86_400_000).toISOString();
      // Un minuto de margen: el reloj de la base puede ir por detrás del reloj del PC.
      const justNow = () => new Date(Date.now() - 60_000).toISOString();
      const manifestDraft = {
        mode: "maritimo",
        office: "5001",
        reference: "MAN-01",
        vehicle: "Buque",
        flag: "VE",
        voyage: "V1",
        loading: "USMIA",
        discharge: "VELAG",
        eta: inDays(3),
        packages: "100",
        weight: "1000",
      };
      const billBase = {
        issuer: "Naviera",
        issuedOn: dates.start,
        consignee: "Depositante",
        taxId: "j116023981",
        goods: "Mercancía",
        uom: "PAL",
      };
      await command("manifests", agent, manifestDraft, 403);
      const manifestId = await command("manifests", carrier, manifestDraft);
      const manifestPath = "manifests/" + manifestId + "/";
      await command(manifestPath + "transmit", carrier, {}, 422);
      const masterId = await command(manifestPath + "bills", carrier, {
        ...billBase,
        number: "MBL-1",
        consignee: "Consolidador de prueba",
        taxId: "J-88300283-4",
        packages: "100",
        weight: "1000",
        consolidatorId: consolidatorOrg,
        containers: [{ number: "MSKU1234565", seal: "S1", weight: "1000" }],
      });
      const readManifests = async (headers: Session) => {
        const response = await get("/v1/customs/manifests", headers);
        expect(response.statusCode, response.body).toBe(200);
        return response.json();
      };
      expect((await readManifests(consolidator)).manifests).toEqual([]);
      await command(
        manifestPath + "arrival",
        carrier,
        { arrivedAt: justNow() },
        422,
      );
      await command(manifestPath + "transmit", carrier, {});
      expect((await readManifests(consolidator)).manifests[0]).toMatchObject({
        role: "consolidador",
        status: "transmitido",
        late: false,
      });
      const housePath = "manifest-bills/" + masterId + "/houses";
      const houseB = {
        ...billBase,
        number: "HBL-B",
        packages: "40",
        weight: "400",
      };
      await command(housePath, consolidator, {
        ...billBase,
        number: "HBL-A",
        packages: "60",
        weight: "600",
      });
      await command(
        housePath,
        consolidator,
        { ...houseB, packages: "41" },
        422,
      );
      await command(housePath, consolidator, houseB);
      const child = await command(path + "bills-of-lading", agent, {
        caseId,
        number: "HBL-B",
        issuer: "Naviera",
        issuedOn: dates.start,
        loading: "USMIA",
        discharge: "VELAG",
        goods: "Mercancía",
        packages: "40",
        weight: "400",
        uom: "PAL",
      });
      expect((await readOperations()).transport).toContainEqual(
        expect.objectContaining({ title: "HBL-A", status: "en memoria" }),
      );
      const amounts = { fob: "10000", freight: "900", insurance: "100" };
      const draft = {
        ...amounts,
        kind: "DAI",
        blId,
        office: "5001",
        mode: "maritimo",
        arrivalOn: dates.finish,
        packages: "60",
        weight: "600",
        incoterm: "FOB",
        valuationMethod: 1,
        invoice: "FAC1",
        origin: "US",
        provenance: "US",
        currency: "USD",
        lines: [
          {
            ...amounts,
            description: "Carga",
            quantity: "60",
            weight: "600",
            uom: "PAL",
            tariff: "1234567890",
          },
        ],
      };
      const declare = (body: object) =>
        command(path + "declarations", agent, body);
      const registerDeclaration = (declaration: string, expected = 201) =>
        command(
          "declarations/" + declaration + "/register",
          agent,
          {},
          expected,
        );
      await registerDeclaration(await declare({ ...draft, fob: "119" }), 422);
      await registerDeclaration(await declare(draft));
      await command(path + "declarations", agent, draft, 422);
      const shipment = { ...draft, kind: "DUA" };
      // Sin arribo confirmado no hay DUA.
      await registerDeclaration(await declare(shipment), 422);
      await command(
        manifestPath + "arrival",
        carrier,
        { arrivedAt: inDays(1) },
        422,
      );
      await command(manifestPath + "arrival", carrier, {
        arrivedAt: justNow(),
      });
      const registered = (await readManifests(carrier)).manifests[0];
      expect(registered.registry).toMatch(/^M-5001-\d{4}-000001$/);
      await command(
        manifestPath + "bills",
        carrier,
        { ...houseB, number: "TARDE" },
        422,
      );
      const mismatched = await declare({
        ...shipment,
        lines: [{ ...shipment.lines[0], tariff: "9999999999" }],
      });
      await registerDeclaration(mismatched, 422);
      const declaration = await declare(shipment);
      await command(
        "declarations/" + declaration + "/validate",
        agent,
        {},
        422,
      );
      await registerDeclaration(declaration);
      await expect(
        admin.query("update customs.declarations set fob=1 where id=$1", [
          declaration,
        ]),
      ).rejects.toThrow("inalterable");
      const small = { fob: "100", freight: "10", insurance: "1" };
      const secondDai = {
        ...draft,
        ...small,
        blId: child,
        packages: "40",
        weight: "400",
        lines: [{ ...draft.lines[0], ...small, quantity: "40", weight: "400" }],
      };
      await registerDeclaration(await declare(secondDai));
      const secondDua = await declare({ ...secondDai, kind: "DUA" });
      await registerDeclaration(secondDua);
      expect((await readOperations()).status).toBe("en_tramite");
      expect(
        (await readOperations()).deadlines.map(
          (row: { status: string }) => row.status,
        ),
      ).toContain("cumplido");
      await actor("contador.e4", "erp_contador", org, null);
      const accountant = await login("contador.e4", true);
      const fiscalPost = async (
        path: string,
        headers: Session,
        payload: object,
        expected = 201,
      ) => {
        const response = await app.inject({
          method: "POST",
          url: "/v1/fiscal/" + path,
          headers: { ...headers, origin },
          payload,
        });
        expect(response.statusCode, path + " " + response.body).toBe(expected);
        return response.json();
      };
      const fiscalRead = async (headers = accountant) => {
        const response = await get("/v1/fiscal/workspace", headers);
        expect(response.statusCode, response.body).toBe(200);
        return response.json();
      };
      const fiscalState = async () =>
        (await fiscalRead()).cases.find(
          (item: { id: string }) => item.id === caseId,
        ).condition;
      expect(await fiscalState()).toBe("desconocido");
      const makeRule = async (
        concept: string,
        formula: string,
        price: object,
        code = concept,
      ) => {
        const rule = await fiscalPost("rules", accountant, {
          code,
          name: concept,
          concept,
          formula,
          ...price,
          source: "Ejemplo sintético E4",
          from: dates.start,
          until: dates.finish,
        });
        await fiscalPost("rules/" + rule.id + "/approve", accountant, {}, 403);
        await fiscalPost("rules/" + rule.id + "/approve", legal, {});
        return rule.id as string;
      };
      await command(
        "declarations/" + declaration + "/validate",
        agent,
        {},
        422,
      );
      // La edición la carga una persona y la publica otra. Las partidas sin tarifa la toman del nivel superior.
      const edition = {
        name: "Arancel sintético",
        source: "Ejemplo sintético E4",
        from: dates.start,
      };
      const tariffId = (
        await fiscalPost("tariff-editions", accountant, edition)
      ).id;
      const tariffPath = "tariff-editions/" + tariffId;
      const heading = { code: "1234", description: "Semillas de prueba" };
      await fiscalPost(tariffPath + "/publish", legal, {}, 422);
      await fiscalPost(tariffPath + "/lines", accountant, {
        lines: [
          heading,
          { code: "1234567890", description: "Las demás semillas", unit: "kg" },
        ],
      });
      await fiscalPost(tariffPath + "/publish", legal, {}, 422);
      await fiscalPost(tariffPath + "/lines", accountant, {
        lines: [{ ...heading, rate: "10" }],
      });
      expect((await get("/v1/fiscal/tariff", {})).json().edition).toBeNull();
      await fiscalPost(tariffPath + "/publish", accountant, {}, 403);
      await fiscalPost(tariffPath + "/publish", legal, {});
      await fiscalPost(
        tariffPath + "/lines",
        accountant,
        { lines: [heading] },
        422,
      );
      await expect(
        admin.query(
          "update fiscal.tariff_lines set rate=1 where edition_id=$1",
          [tariffId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      const lookup = async (query: string) => {
        const found = await get("/v1/fiscal/tariff?" + query, {});
        expect(found.statusCode, found.body).toBe(200);
        return found.json();
      };
      expect(await lookup("q=1234.56.78.90")).toMatchObject({
        publishers: [{ id: org }],
        chapters: ["12"],
        items: [{ code: "1234567890", rate: "10", inherited: "1234" }],
      });
      expect((await lookup("q=DEM%C3%81S%20semillas")).items).toHaveLength(1);
      expect((await lookup("q=tractor")).items).toEqual([]);
      await makeRule("tasa", "fijo", {
        fixed: "50",
        currency: "USD",
      });
      await makeRule("iva", "cif_mas_arancel_y_tasa", {
        rate: "16",
      });
      const validateDeclaration = (declaration: string, expected = 201) =>
        command(
          "declarations/" + declaration + "/validate",
          agent,
          {},
          expected,
        );
      // Sin matriz de riesgo publicada no hay canal ni validación.
      await validateDeclaration(declaration, 422);
      await actor("riesgo.e4", "riesgo_aduanero", org, null);
      await actor("reconocedor.e4", "reconocedor", org, null);
      const risk = await login("riesgo.e4", true);
      const inspector = await login("reconocedor.e4", true);
      const readChannels = async (headers = risk) => {
        const response = await get("/v1/customs/selectivity", headers);
        expect(response.statusCode, response.body).toBe(200);
        return response.json();
      };
      const matrix = {
        blueFrom: 20,
        yellowFrom: 50,
        redFrom: 80,
        source: "Criterios sintéticos de prueba",
        rules: [
          { criterion: "procedencia", value: "US", points: 25 },
          { criterion: "valor", value: "10000", currency: "USD", points: 60 },
          { criterion: "origen", value: "CN", points: 0, minChannel: "rojo" },
          { criterion: "aleatorio", value: "0", points: 100 },
          { criterion: "sin_dai", points: 40 },
        ],
      };
      await command("risk-matrices", coordinator, matrix, 403);
      await command("risk-matrices", risk, { ...matrix, redFrom: 40 }, 400);
      await command("risk-matrices", risk, matrix);
      const matrixId = await command("risk-matrices", risk, matrix);
      await command("risk-matrices/" + matrixId + "/publish", risk, {}, 403);
      await command("risk-matrices/" + matrixId + "/publish", legal, {});
      await expect(
        admin.query(
          "update customs.risk_rules set points=1 where matrix_id=$1",
          [matrixId],
        ),
      ).rejects.toThrow("inalterable");
      expect((await get("/v1/customs/selectivity", agent)).statusCode).toBe(
        403,
      );
      await validateDeclaration(declaration);
      await validateDeclaration(declaration, 422);
      await validateDeclaration(secondDua);
      const calculated = (await readOperations()).declarations.find(
        (item: { id: string }) => item.id === declaration,
      );
      expect(calculated).toMatchObject({
        status: "validada",
        cif: "11000.00",
        registry: expect.stringMatching(/^C-5001-/),
        assessment: { total: "3094.00" },
      });
      expect(calculated.assessment.lines[2].base).toBe("12150.00");
      expect(await fiscalState()).toBe("no_cumple");
      const channels = (await readChannels()).assignments;
      const red = channels.find((x: { score: number }) => x.score === 85);
      const blue = channels.find((x: { score: number }) => x.score === 25);
      expect(red).toMatchObject({
        channel: "rojo",
        releasedAt: null,
        reference: expect.stringMatching(/^R-5001-/),
      });
      expect(red.reasons).toHaveLength(2);
      expect(blue).toMatchObject({ channel: "azul", inspector: null });
      expect(blue.releasedAt).not.toBeNull();
      // El declarante ve el canal, pero no el puntaje ni los motivos.
      const agentView = (
        await get("/v1/customs/" + path + "operations", agent)
      ).json();
      const declaredRed = agentView.declarations.find(
        (item: { id: string }) => item.id === declaration,
      ).selectivity;
      expect(declaredRed).toMatchObject({ channel: "rojo", releasedAt: null });
      expect(declaredRed).not.toHaveProperty("score");
      // El canal rojo retiene el boletín.
      const readDua = async (dua: string) =>
        (await readOperations()).declarations.find(
          (item: { id: string }) => item.id === dua,
        );
      expect((await readDua(declaration)).bulletins).toEqual([]);
      const heldDoc = await evidence("AGD-SID-DOC-INF-017", "CANAL-0");
      const releasePath = "selectivity/" + red.id + "/act";
      const finding = {
        result: "conforme",
        findings: "Precintos, bultos y peso conformes",
      };
      await command(releasePath, legal, finding, 403);
      await actor("reconocedor2.e4", "reconocedor", org, null);
      const inspector2 = await login("reconocedor2.e4", true);
      await command(releasePath, inspector2, finding, 422);
      const idle = (await readChannels()).inspectors.find(
        (x: { pending: number }) => x.pending === 0,
      );
      await command("selectivity/" + red.id + "/inspector", risk, {
        userId: idle.id,
      });
      await command(releasePath, inspector, finding, 422);
      await command(releasePath, inspector2, finding, 422);
      await command("selectivity/" + red.id + "/confrontation", agent, {
        sets: 7,
      });
      await command(releasePath, inspector2, finding);
      await command(releasePath, inspector2, finding, 422);
      const auditPath = "selectivity/" + blue.id + "/audit";
      const auditResult = { result: "conforme", note: "Sin observaciones" };
      await command("selectivity/" + red.id + "/audit", risk, auditResult, 422);
      if (!workflowDemo) await command(auditPath, risk, auditResult);
      await command("selectivity/" + red.id + "/official", coordinator, {
        channel: "amarillo",
        versionId: heldDoc.version,
      });
      expect(
        (await readChannels()).assignments.find(
          (x: { id: string }) => x.id === red.id,
        ),
      ).toMatchObject({ channel: "rojo", official: "amarillo" });
      const {
        rows: [clock],
      } = await admin.query(
        "select (now() at time zone 'America/Caracas')::date::text as today,((now() at time zone 'America/Caracas')::date+1)::text as tomorrow",
      );
      let operation = 0;
      const payBulletin = async (
        bulletin: { id: string; total: string },
        changes: object = {},
        expected = 201,
      ) => {
        const number = String(++operation);
        const receipt = await evidence(
          "AGD-SEN-DOC-INF-008",
          "PAGO-" + number,
          agentOrg,
        );
        return command(
          "bulletins/" + bulletin.id + "/payment",
          agent,
          {
            bank: "Banco receptor",
            operation: "OP-" + number,
            securityCode: "CS-" + number,
            paidOn: clock.today,
            amount: bulletin.total,
            currency: "USD",
            versionId: receipt.version,
            ...changes,
          },
          expected,
        );
      };
      const decidePayment = (
        payment: string,
        payload: object = { confirm: true },
        headers = legal,
        expected = 201,
      ) =>
        command(
          "duty-payments/" + payment + "/decision",
          headers,
          payload,
          expected,
        );
      const [mainBulletin] = (await readDua(declaration)).bulletins;
      const [smallBulletin] = (await readDua(secondDua)).bulletins;
      expect(mainBulletin).toMatchObject({ total: "3094.00", payment: null });
      const wrongType = await evidence(
        "AGD-AGD-DOC-INF-015",
        "PAGO-NO",
        agentOrg,
      );
      await payBulletin(mainBulletin, { versionId: wrongType.version }, 422);
      await payBulletin(mainBulletin, { paidOn: clock.tomorrow }, 422);
      await payBulletin(mainBulletin, { currency: "EUR" }, 422);
      const shortPayment = await payBulletin(mainBulletin, {
        amount: "3000",
        securityCode: "CS-CORTO",
      });
      await payBulletin(mainBulletin, {}, 422);
      await payBulletin(smallBulletin, { securityCode: "CS-CORTO" }, 422);
      expect((await readDua(declaration)).bulletins[0].payment).toMatchObject({
        status: "por_confirmar",
        difference: "-94.00",
      });
      expect((await readDua(declaration)).exitPass).toBeNull();
      const bulletinsUrl = "/v1/customs/bulletins";
      expect((await get(bulletinsUrl, legal)).json().bulletins).toContainEqual(
        expect.objectContaining({
          id: mainBulletin.id,
          payment: expect.objectContaining({ id: shortPayment, mine: false }),
        }),
      );
      await decidePayment(shortPayment, { confirm: true }, agent, 403);
      await decidePayment(shortPayment, { confirm: true }, legal, 422);
      await decidePayment(shortPayment, { confirm: false }, legal, 400);
      await decidePayment(shortPayment, {
        confirm: false,
        note: "Faltan 94,00 USD",
      });
      await expect(
        admin.query("update customs.duty_payments set amount=1"),
      ).rejects.toThrow("inalterable");
      const finalPayment = await payBulletin(mainBulletin, {
        securityCode: "CS-CORTO",
      });
      await decidePayment(finalPayment);
      await decidePayment(finalPayment, { confirm: true }, legal, 422);
      expect((await readDua(declaration)).exitPass).toMatchObject({
        number: expect.stringMatching(/^S-5001-/),
        quantity: "60.0000",
        used: "0",
        official: null,
        valid: true,
      });
      // El expediente cumple cuando están pagadas todas sus declaraciones.
      expect(await fiscalState()).toBe("no_cumple");
      await decidePayment(await payBulletin(smallBulletin));
      expect(await fiscalState()).toBe("cumple");
      expect((await fiscalRead(depositor)).cases[0].condition).toBe("cumple");
      const obligation = await fiscalPost("obligations", accountant, {
        code: "OB-E4",
        concept: "Ejemplo",
        from: dates.start,
        until: dates.finish,
        due: dates.finish,
      });
      await fiscalPost(
        "obligations/" + obligation.id + "/close",
        legal,
        {},
        422,
      );
      const receipt = await evidence("AGD-SEN-DOC-INF-013", "ACU-E4");
      const acknowledgment = await fiscalPost("evidence", accountant, {
        obligationId: obligation.id,
        kind: "acuse",
        reference: "ACU-E4",
        versionId: receipt.version,
        issuedOn: dates.start,
      });
      await fiscalPost("evidence/" + acknowledgment.id + "/review", legal, {
        approve: true,
      });
      await fiscalPost("obligations/" + obligation.id + "/close", legal, {});
      expect((await fiscalRead()).obligations[0].status).toBe("cerrada");
      await fiscalPost("obligations", accountant, {
        code: "OB-ATRASADA",
        concept: "Prueba vencida",
        from: "2020-01-01",
        until: "2020-01-31",
        due: "2020-02-01",
      });
      const fiscalJobs = new FiscalJobs(worker, registry, new Outbox(worker));
      await worker.run({ mode: "worker" }, () => fiscalJobs.refresh());
      expect((await fiscalRead()).obligations[0].status).toBe("vencida");
      const notice = await evidence("AGD-SEN-DOC-INF-016", "REQ-E4");
      const responseDoc = await evidence("AGD-SEN-DOC-INF-016", "RESP-E4");
      const requestRecord = await fiscalPost("authority-requests", legal, {
        reference: "REQ-01",
        received: dates.start,
        due: dates.finish,
        subject: "Solicitud de prueba",
        versionId: notice.version,
      });
      const requestPath = "authority-requests/" + requestRecord.id;
      await fiscalPost(requestPath + "/close", legal, {}, 422);
      await fiscalPost(requestPath + "/respond", legal, {
        versionId: responseDoc.version,
      });
      await fiscalPost(requestPath + "/close", legal, {});
      expect((await fiscalRead(legal)).requests[0].status).toBe("cerrado");
      const customsDoc = await evidence("AGD-SID-DOC-INF-017", "PASE-1");
      const reqs = (await readOperations()).requirements;
      expect(reqs).toHaveLength(2);
      for (const req of reqs) {
        const route = "requirements/" + req.id;
        if (req.note.includes("017"))
          await command(route + "/document", coordinator, {
            versionId: customsDoc.version,
          });
        else {
          await command(route + "/waiver", agent, { reason: "Caso sintético" });
          await command(route + "/waiver/approve", legal, {});
        }
      }
      const eventId = await command(path + "official-events", coordinator, {
        reference: "SID-1",
        occurredAt: dates.start + "T12:00:00Z",
        versionId: customsDoc.version,
      });
      const reviewEvent = "official-events/" + eventId + "/review";
      await command(reviewEvent, coordinator, { approve: true }, 422);
      await command(reviewEvent, legal, { approve: true });
      const { exitPass } = await readDua(declaration);
      const officialPass = {
        number: "PASE-OFICIAL-1",
        versionId: customsDoc.version,
      };
      const officialPath = "exit-passes/" + exitPass.id + "/official";
      await command(officialPath, agent, officialPass, 403);
      await command(officialPath, coordinator, officialPass);
      expect((await readDua(declaration)).exitPass.official).toBe(
        "PASE-OFICIAL-1",
      );
      await expect(
        admin.query("update customs.exit_passes set quantity=1"),
      ).rejects.toThrow("inalterable");
      await command(path + "approve", legal, {});
      expect((await readOperations()).status).toBe("aprobado");
      const exits = app.get(ExitPassService);
      const usage = {
        passId: exitPass.id as string,
        custodyId: lot.id,
        releaseLineId: randomUUID(),
        quantity: "60",
        uom: "PAL",
      };
      const usePass = (
        quantity: string,
        releaseLineId = randomUUID(),
        custodyId = lot.id,
      ) =>
        app.get(Database).run({ mode: "tenant", orgId: org }, () =>
          exits.consume({
            ...usage,
            quantity,
            releaseLineId,
            custodyId,
          }),
        );
      await expect(usePass("61")).rejects.toMatchObject({
        code: "EXIT_PASS_UNAVAILABLE",
      });
      await expect(
        usePass(
          "1",
          randomUUID(),
          lots.find((item: { id: string }) => item.id !== lot.id).id,
        ),
      ).rejects.toMatchObject({ code: "EXIT_PASS_UNAVAILABLE" });
      await actor("despacho.e4", "agd_despacho");
      const dispatchUser = await login("despacho.e4", true);
      const dispatchDashboard = await get(
        "/v1/dashboards/despacho",
        dispatchUser,
      );
      expect(dispatchDashboard.statusCode, dispatchDashboard.body).toBe(200);
      expect(dispatchDashboard.json().metrics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ label: "Bloqueos", section: "blocked" }),
          expect.objectContaining({
            label: "Autorizaciones que vencen hoy",
            section: "due",
          }),
        ]),
      );
      await admin.query(
        "update core.users set national_id='V-1234567' where id=$1",
        [buyerId],
      );
      const salida = async (
        route: string,
        headers: Session,
        payload: object = {},
        expected = 201,
      ) => {
        const r = await app.inject({
          method: "POST",
          url: "/v1/agd/" + route,
          headers: { ...headers, origin },
          payload,
        });
        expect(r.statusCode, route + " " + r.body).toBe(expected);
        return r.json();
      };
      const releaseBody = {
        contractId: contract,
        receiverLogin: "dueno.wms",
        receiverId: "V-1234567",
        versionId: (await evidence("AGD-AGD-DOC-INF-015", "RETIRO-1")).version,
        lines: [{ custodyId: lot.id, quantity: String(outgoing) }],
      };
      const pickPath = (orderId: string) =>
        "release-orders/" + orderId + "/picking";
      const scanReserved = async (orderId: string) => {
        const response = await get("/v1/agd/" + pickPath(orderId), counter);
        expect(response.statusCode, response.body).toBe(200);
        const tasks = response.json() as { lpn: string; picked: boolean }[];
        expect(tasks.length).toBeGreaterThan(0);
        for (const task of tasks.filter((item) => !item.picked)) {
          await salida(pickPath(orderId), counter, { label: task.lpn }, 200);
        }
      };
      if (deliveryLoad) {
        await actor("supervisa.carga.e4", "agd_operaciones");
        const supervisor = await login("supervisa.carga.e4", true);
        await runDeliveryLoad({
          app,
          admin,
          org,
          site: recinto,
          contract,
          receiverId: releaseBody.receiverId,
          async prepareOrder() {
            const order = await salida("release-orders", operations, {
              ...releaseBody,
              lines: [{ custodyId: lot.id, quantity: "1" }],
            });
            expect(order.status).toBe("elegible");
            const route = "release-orders/" + order.id + "/";
            expect((await salida(route + "authorize", supervisor)).status).toBe(
              "autorizada",
            );
            await scanReserved(order.id);
            const prepared = await salida(route + "prepare", dispatchUser, {
              plate: "AB123",
              driverId: "V-8888",
              packages: 1,
              driver: "Persona de prueba",
              weight: "10",
            });
            expect(prepared.status).toBe("preparada");
            return order.id as string;
          },
        });
        return;
      }
      if (outgoing === 1) {
        const custodyId = lots.find((x: { id: string }) => x.id !== lot.id).id;
        const local = await salida("release-orders", operations, {
          ...releaseBody,
          lines: [{ custodyId, quantity: "1" }],
        });
        expect(local.status).toBe("pendiente");
        const declaration = await salida("non-subject/declare", coordinator, {
          custodyId,
          versionId: releaseBody.versionId,
          reason: "Mercancía local de prueba",
        });
        await salida("non-subject/review", legal, {
          declarationId: declaration.id,
        });
        const localPath = "release-orders/" + local.id + "/";
        // Sin declaración aduanera no hay tributo que exigir.
        expect((await salida(localPath + "evaluate", operations)).status).toBe(
          "elegible",
        );
        await salida(localPath + "cancel", operations, {
          reason: "Fin del caso de prueba",
        });
      }
      const buyerOrder = await salida("release-orders", depositor, {
        ...releaseBody,
        versionId: power.version,
        lines: [{ custodyId: lot.id, quantity: "60" }],
      });
      expect(buyerOrder.status).toBe("elegible");
      const buyerPath = "release-orders/" + buyerOrder.id + "/";
      await salida(
        buyerPath + "waivers",
        depositor,
        { condition: "P", reason: "No corresponde", versionId: power.version },
        403,
      );
      usage.releaseLineId = await id(
        "select id from agd.release_lines where release_order_id=$1",
        [buyerOrder.id],
      );
      await usePass("60", usage.releaseLineId);
      await expect(usePass("1")).rejects.toMatchObject({
        code: "EXIT_PASS_UNAVAILABLE",
      });
      await app
        .get(Database)
        .run({ mode: "tenant", orgId: org }, () =>
          exits.revert(usage.releaseLineId),
        );
      await salida(buyerPath + "cancel", depositor, {
        reason: "Sustituida por solicitud de operaciones",
      });
      const orderOut = await salida("release-orders", operations, releaseBody);
      const outPath = "release-orders/" + orderOut.id + "/";
      const panelOut = async () =>
        (await get("/v1/agd/release-orders", operations))
          .json()
          .orders.find((x: { id: string }) => x.id === orderOut.id);
      expect(orderOut.status, JSON.stringify(await panelOut())).toBe(
        "elegible",
      );
      await salida(outPath + "authorize", operations, {}, 422);
      await salida(outPath + "authorize", depositor, {}, 403);
      await actor("supervisa.e4", "agd_operaciones");
      const supervisorOut = await login("supervisa.e4", true);
      await salida(outPath + "authorize", supervisorOut);
      const truck = { plate: "AB123", driverId: "V-8888", packages: outgoing };
      if (!workflowDemo && outgoing === 60) {
        await actor("supervisa.wms", "wms_supervisor");
        const warehouseSupervisor = await login("supervisa.wms", true);
        const [reserved] = (
          await admin.query<{
            id: string;
            version: number;
            location: string;
          }>(
            `
          select h.id,h.row_version version,h.location_id location from wms.reservations r
          join wms.handling_units h on h.id=r.handling_unit_id
          join agd.release_authorizations a on a.id=r.source_id
          where a.release_order_id=$1 and r.status='activa' order by h.id limit 1
        `,
            [orderOut.id],
          )
        ).rows;
        const quarantinePath =
          "/v1/wms/handling-units/" + reserved!.id + "/quarantine";
        const reason = { reason: "Hallazgo durante la preparación" };
        expect(
          (await change(quarantinePath, otherSite, reserved!.version, reason))
            .statusCode,
        ).toBe(404);
        const quarantined = await change(
          quarantinePath,
          warehouseSupervisor,
          reserved!.version,
          reason,
        );
        expect(quarantined.statusCode, quarantined.body).toBe(200);
        const unit = quarantined.json();
        expect(unit).toMatchObject({
          stockStatus: "cuarentena",
          openQuarantine: reason,
        });
        await salida(
          outPath + "prepare",
          dispatchUser,
          { ...truck, driver: "Persona de prueba", weight: "10" },
          409,
        );
        expect(await panelOut()).toMatchObject({
          status: "bloqueada",
          pass: null,
        });
        expect(
          (
            await admin.query(
              `
          select count(*)::int as active from wms.reservations r join agd.release_authorizations a on a.id=r.source_id
          where a.release_order_id=$1 and r.status='activa'
        `,
              [orderOut.id],
            )
          ).rows[0],
        ).toEqual({ active: 0 });
        const acta = await evidence("AGD-WMS-DOC-INF-006", "ACTA-CUARENTENA");
        expect(
          (await get("/v1/wms/quarantine-evidence", supervisorOut)).json(),
        ).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: acta.version }),
          ]),
        );
        const reviewPath =
          "/v1/wms/quarantine-cases/" + unit.openQuarantine.id + "/resolve";
        const review = {
          locationId: reserved!.location,
          versionId: acta.version,
          resolution: "Inspección conforme y precintos verificados",
        };
        expect(
          (
            await change(
              reviewPath,
              warehouseSupervisor,
              unit.rowVersion,
              review,
            )
          ).statusCode,
        ).toBe(422);
        expect(
          (
            await change(reviewPath, supervisorOut, unit.rowVersion, {
              ...review,
              versionId: power.version,
            })
          ).statusCode,
        ).toBe(422);
        const restored = await change(
          reviewPath,
          supervisorOut,
          unit.rowVersion,
          review,
        );
        expect(restored.statusCode, restored.body).toBe(200);
        expect(restored.json()).toMatchObject({
          stockStatus: "disponible",
          openQuarantine: null,
        });
        expect(
          (
            await admin.query(
              "select name from ops.outbox_events where aggregate_id=$1 order by id",
              [unit.openQuarantine.id],
            )
          ).rows,
        ).toEqual([
          { name: "wms.stock.quarantined" },
          { name: "wms.stock.quarantine_resolved" },
        ]);
        expect((await salida(outPath + "evaluate", operations)).status).toBe(
          "elegible",
        );
        expect(
          (await salida(outPath + "authorize", supervisorOut)).status,
        ).toBe("autorizada");
      }
      const pack = {
        ...truck,
        driver: "Persona de prueba",
        weight: "10",
      };
      const noScan = await salida(outPath + "prepare", dispatchUser, pack, 422);
      expect(noScan.code).toBe("PICKING_INCOMPLETE");
      if (!workflowDemo && outgoing === 1) {
        expect(
          (await get("/v1/agd/" + pickPath(orderOut.id), otherSite)).statusCode,
        ).toBe(404);
        await salida(pickPath(orderOut.id), counter, { label: held.lpn }, 422);
        const [task] = (
          await get("/v1/agd/" + pickPath(orderOut.id), counter)
        ).json();
        const version = await admin.query(
          "select row_version from wms.handling_units where lpn=$1 and organization_id=$2",
          [task.lpn, org],
        );
        const sscc = "000000000000000024";
        const attached = await change(
          "/v1/wms/handling-units/" +
            (await id(
              "select id from wms.handling_units where lpn=$1 and organization_id=$2",
              [task.lpn, org],
            )) +
            "/sscc",
          counter,
          version.rows[0].row_version,
          { sscc },
        );
        expect(attached.statusCode, attached.body).toBe(200);
        const scans = await Promise.all([
          salida(
            pickPath(orderOut.id),
            counter,
            { label: "]C100" + sscc },
            200,
          ),
          salida(pickPath(orderOut.id), counter, { label: task.lpn }, 200),
        ]);
        expect(scans[1]).toMatchObject([{ picked: true }]);
        expect(
          (
            await admin.query(
              "select count(*)::int total from ops.audit_events where entity_id=$1 and action='wms.picking.confirm'",
              [task.id],
            )
          ).rows[0],
        ).toEqual({ total: 1 });
      }
      await scanReserved(orderOut.id);
      await salida(outPath + "prepare", dispatchUser, pack);
      await admin.query(
        "update agd.release_authorizations set valid_until=now()-interval '1 minute' where release_order_id=$1",
        [orderOut.id],
      );
      await salida(
        outPath + "deliver",
        dispatchUser,
        { receiverId: releaseBody.receiverId },
        409,
      );
      expect((await panelOut()).status).toBe("vencida");
      expect((await salida(outPath + "evaluate", operations)).status).toBe(
        "elegible",
      );
      expect((await salida(outPath + "authorize", supervisorOut)).status).toBe(
        "preparada",
      );
      if (outgoing === 60) {
        const duplicateOut = await salida(
          "release-orders",
          operations,
          releaseBody,
        );
        expect(duplicateOut.status).toBe("bloqueada");
        const preHold = await command("holds", coordinator, {
          caseId,
          origin: "interna",
          reason: "Retención antes de acta",
        });
        await salida(
          outPath + "deliver",
          dispatchUser,
          { receiverId: releaseBody.receiverId },
          409,
        );
        expect(await panelOut()).toMatchObject({
          status: "bloqueada",
          pass: null,
        });
        await command("holds/" + preHold + "/lift", legal, {});
        await command(path + "approve", legal, {});
        await salida(outPath + "evaluate", operations);
        await salida(outPath + "authorize", supervisorOut);
      }
      const deliverOut = () =>
        salida(outPath + "deliver", dispatchUser, {
          receiverId: releaseBody.receiverId,
        });
      await Promise.all([deliverOut(), deliverOut()]);
      const erp = async (
        route: string,
        headers: Session,
        payload: object = {},
        expected = 201,
      ) => {
        const r = await app.inject({
          method: "POST",
          url: "/v1/" + route,
          headers: { ...headers, origin },
          payload,
        });
        expect(r.statusCode, route + " " + r.body).toBe(expected);
        return r.json();
      };
      const verifyPilot = async (exits: number) => {
        const reportPlan = {
          name: "GOB-DEMO-001",
          sites: [recinto],
          locations: [{ id: recinto, name: "Prueba" }],
          requirementsVersion: "DOC-01",
          eventsVersion: "EVT-01",
          method: "AGD v1",
          from: new Date(Date.now() - 86400000).toISOString(),
          until: new Date(Date.now() - 1).toISOString(),
        };
        const pilotId = await id(
          "insert into ops.pilots(organization_id,created_by,legal_by,agreed_at,plan) select $1,a.id,b.id,now()-interval '2 days',$2 from core.users a,core.users b where a.login='operaciones.wms' and b.login='legal.e4' returning id",
          [org, JSON.stringify(reportPlan)],
        );
        const pilot = "pilots/" + pilotId;
        const reviewPilot = async () => {
          const r = await get("/v1/" + pilot, operations);
          expect(r.statusCode, r.body).toBe(200);
          return r.json();
        };
        await erp(pilot, legal, { action: "capture" }, 403);
        await erp(pilot, operations, { action: "capture" });
        const sample = (await reviewPilot()).snapshot;
        expect(sample.lines.length).toBeGreaterThanOrEqual(2);
        expect(sample.exits.length).toBe(exits);
        const truth = sample.lines.map(
          (l: { id: string; alerts: string[] }) => ({
            id: l.id,
            real: l.alerts,
          }),
        );
        await erp(
          pilot,
          operations,
          { action: "issue", truth: [], reason: "Revisado" },
          422,
        );
        await erp(pilot, operations, {
          action: "issue",
          truth,
          reason: "Cotejado contra actas de prueba",
        });
        const frozen = await reviewPilot();
        expect(frozen.report.metrics).toHaveLength(8);
        expect(frozen.report.metrics[4].value).toBe(100);
        expect(frozen.report.metrics[5].value).toBe(0);
        expect(frozen.report.metrics[6].value).toBe(exits ? 0 : null);
        const downloadPilot = () => get("/v1/" + pilot + "/report", operations);
        const originalPilot = await downloadPilot();
        expect(
          createHash("sha256").update(originalPilot.rawPayload).digest("hex"),
        ).toBe(frozen.digest);
        const decision = {
          action: "decide",
          accepted: true,
          reason: "Excepciones revisadas",
          digest: frozen.digest,
        };
        await erp(
          pilot,
          operations,
          { ...decision, digest: "0".repeat(64) },
          409,
        );
        await erp(pilot, operations, decision);
        await erp(pilot, operations, decision, 409);
        await erp(pilot, legal, decision);
        expect((await reviewPilot()).decisions).toHaveLength(2);
        expect((await downloadPilot()).body).toBe(originalPilot.body);
        const annex = await get(
          "/v1/" + pilot + "/report?format=csv",
          operations,
        );
        expect(annex.statusCode, annex.body).toBe(200);
        expect(annex.body).toContain(frozen.digest);
        expect(annex.body).toContain("Excepciones revisadas");
      };
      const passId = (await panelOut()).pass as string;
      const gatePath = "gate-passes/" + passId + "/exit";
      const plate = { plate: truck.plate };
      await actor("resguardo.e4", "resguardo");
      const guard = await login("resguardo.e4", true);
      const readPass = async (id = passId) => {
        const response = await get("/v1/agd/exit-controls", guard);
        expect(response.statusCode, response.body).toBe(200);
        return response
          .json()
          .passes.find((item: { id: string }) => item.id === id);
      };
      const cini = {
        gross: "8010",
        tare: "8000",
        scan: "ESC-1",
        finding: "sin_novedad",
      };
      // El recorrido completo de un vehículo: CINI, Resguardo y puerta.
      const crossGate = async (id: string, vehicle: typeof truck) => {
        const root = "gate-passes/" + id + "/";
        await salida(root + "inspection", guard, cini);
        expect((await salida(root + "control", guard, vehicle)).status).toBe(
          "verificado",
        );
        return salida(root + "exit", receiver, { plate: vehicle.plate });
      };
      if (outgoing === 60) {
        await salida(gatePath, receiver, plate, 409);
        await salida("gate-passes/" + passId + "/control", guard, truck, 422);
        await salida(
          "gate-passes/" + passId + "/control",
          receiver,
          truck,
          403,
        );
        expect(await readPass()).toMatchObject({
          customs: true,
          inspection: null,
          exitPasses: [{ number: exitPass.number, valid: true }],
        });
        expect((await crossGate(passId, truck)).status).toBe("salido");
        expect(await readPass()).toMatchObject({
          status: "salido",
          inspection: { net: "10.000", weightOk: true },
          control: { result: "conforme", inconsistencies: [] },
        });
        await salida(
          outPath + "revert",
          operations,
          { reason: "Cruce confirmado" },
          409,
        );
        await command("holds", legal, {
          custodyId: lot.id,
          origin: "juridica",
          reason: "Retención posterior al cruce",
        });
        expect((await panelOut()).gate).toBe("salido");
        await verifyPilot(1);
        expect(
          (
            await admin.query(
              "select sum(received_qty+adjusted_qty-released_qty)::text as balance from agd.custody_records where contract_id=$1",
              [contract],
            )
          ).rows[0].balance,
        ).toBe("38.0000");
        expect(
          (
            await admin.query(
              "select count(*)::int n from agd.delivery_acts where release_order_id=$1",
              [orderOut.id],
            )
          ).rows[0].n,
        ).toBe(1);
        return;
      }
      const controlPath = "gate-passes/" + passId + "/control";
      const resolutionPath = "gate-passes/" + passId + "/resolution";
      const gateRelease = { reason: "Pesaje repetido y documentos cotejados" };
      await salida(controlPath, guard, truck, 422);
      // Peso fuera del 3 %, placa distinta y precinto no declarado: se retiene y lo libera otra persona.
      await salida("gate-passes/" + passId + "/inspection", guard, {
        ...cini,
        gross: "8011",
      });
      expect(
        (
          await salida(controlPath, guard, {
            ...truck,
            plate: "OTRA",
            seal: "X-9",
          })
        ).status,
      ).toBe("retenido");
      const retained = await readPass();
      expect(retained.status).toBe("retenido");
      expect(retained.control.inconsistencies).toHaveLength(3);
      await salida(gatePath, receiver, plate, 409);
      await salida(resolutionPath, guard, gateRelease, 403);
      expect((await salida(resolutionPath, legal, gateRelease)).status).toBe(
        "emitido",
      );
      expect((await salida(controlPath, guard, truck)).status).toBe(
        "verificado",
      );
      await salida(gatePath, receiver, { plate: "OTRA" }, 409);
      expect((await panelOut()).gate).toBe("emitido");
      expect((await salida(controlPath, guard, truck)).status).toBe(
        "verificado",
      );
      const yardHold = await command("holds", coordinator, {
        caseId,
        origin: "interna",
        reason: "Retener vehículo en patio",
      });
      await salida(gatePath, receiver, plate, 409);
      expect((await salida(controlPath, guard, truck)).status).toBe("retenido");
      await salida(resolutionPath, legal, gateRelease, 409);
      await command("holds/" + yardHold + "/lift", legal, {});
      await command(path + "approve", legal, {});
      expect((await salida(resolutionPath, legal, gateRelease)).status).toBe(
        "emitido",
      );
      await salida(outPath + "revert", operations, {
        reason: "No cruzó el vehículo",
      });
      expect((await panelOut()).status).toBe("revertida");
      if (!workflowDemo) {
        // El banco reversa un pago ya confirmado: el pase pierde vigencia hasta que se pague de nuevo.
        await decidePayment(finalPayment, {
          confirm: false,
          note: "Operación reversada por el banco",
        });
        expect(await fiscalState()).toBe("no_cumple");
        expect((await readDua(declaration)).exitPass.valid).toBe(false);
        await expect(usePass("1")).rejects.toMatchObject({
          code: "EXIT_PASS_UNAVAILABLE",
        });
        await decidePayment(await payBulletin(mainBulletin));
        expect((await readDua(declaration)).exitPass).toMatchObject({
          id: exitPass.id,
          valid: true,
        });
      }
      const holdId = await command("holds", coordinator, {
        caseId,
        origin: "interna",
        reason: "Revisar evidencia",
      });
      expect((await readOperations()).status).toBe("observado");
      await command("holds/" + holdId + "/lift", coordinator, {}, 422);
      await command("holds/" + holdId + "/lift", legal, {});
      const direct = await command("holds", legal, {
        custodyId: lot.id,
        origin: "juridica",
        reason: "Revisión jurídica",
      });
      expect((await readOperations()).status).toBe("observado");
      await command("holds/" + direct + "/lift", legal2, {});
      expect((await readOperations()).status).toBe("en_tramite");
      const secondCase = await command("cases", agent, {
        mandateId,
        code: "EXP-DIF",
      });
      const secondPath = "cases/" + secondCase + "/";
      await command(secondPath + "bills-of-lading", agent, {
        caseId: secondCase,
        number: "HBL-A",
        issuer: "Naviera",
        issuedOn: dates.start,
        loading: "USMIA",
        discharge: "VELAG",
        goods: "Mercancía",
        packages: "50",
        weight: "600",
        uom: "PAL",
      });
      await command(secondPath + "regime", agent, { ruleId });
      const transportMismatch = (
        await get("/v1/customs/" + secondPath + "operations", legal)
      ).json();
      expect(transportMismatch.status).toBe("observado");
      expect(transportMismatch.issues).toContainEqual(
        expect.objectContaining({
          title: "manifiesto_bl",
          status: "abierta",
          note: expect.stringContaining("50.0000"),
        }),
      );
      const taxUnit = { fixed: "43", currency: "VES" };
      await admin.query(
        "insert into core.exchange_rates(from_currency,to_currency,rate,valid_on,source,approved_by) select 'USD','VES',100,current_date-2,'Tasa sintética',id from core.users limit 1 on conflict do nothing",
      );
      // Una importación completa hasta el canal, con su propio manifiesto y expediente.
      const importCargo = async (name: string, price = {}, country = "CN") => {
        const cargo = { packages: "20", weight: "500" };
        const manifest = await command("manifests", carrier, {
          ...manifestDraft,
          ...cargo,
          reference: "MAN-" + name,
          voyage: "V-" + name,
        });
        await command("manifests/" + manifest + "/bills", carrier, {
          ...billBase,
          ...cargo,
          number: "BL-" + name,
        });
        await command("manifests/" + manifest + "/transmit", carrier, {});
        const newCase = await command("cases", agent, {
          mandateId,
          code: "EXP-" + name,
        });
        const root = "cases/" + newCase + "/";
        await command(root + "regime", agent, { ruleId });
        const bill = await command(root + "bills-of-lading", agent, {
          ...cargo,
          caseId: newCase,
          number: "BL-" + name,
          issuer: "Naviera",
          issuedOn: dates.start,
          loading: "USMIA",
          discharge: "VELAG",
          goods: "Mercancía",
          uom: "PAL",
        });
        const body = {
          ...draft,
          ...cargo,
          origin: country,
          ...price,
          blId: bill,
        };
        const lines = [
          { ...draft.lines[0], ...price, quantity: "20", weight: "500" },
        ];
        await registerDeclaration(
          await command(root + "declarations", agent, { ...body, lines }),
        );
        await command("manifests/" + manifest + "/arrival", carrier, {
          arrivedAt: justNow(),
        });
        const dua = await command(root + "declarations", agent, {
          ...body,
          kind: "DUA",
          lines,
        });
        await registerDeclaration(dua);
        await validateDeclaration(dua);
        const read = async () =>
          (await get("/v1/customs/" + root + "operations", agent))
            .json()
            .declarations.find((item: { id: string }) => item.id === dua);
        return {
          caseId: newCase,
          lines,
          read,
          channel: (await read()).selectivity,
        };
      };
      const confront = (channel: string, sets = 7, expected = 201) =>
        command(
          "selectivity/" + channel + "/confrontation",
          agent,
          { sets },
          expected,
        );
      const recognized = (
        lines: object[],
        changes: object,
        extra: object[] = [],
      ) => ({
        result: "no_conforme",
        packages: "20",
        origin: "CN",
        lines: [
          ...lines.map((line, i) => ({ ...line, ...changes, declared: i + 1 })),
          ...extra,
        ],
      });
      if (!workflowDemo) {
        const wrong = await importCargo("ACTA");
        const actPath = "selectivity/" + wrong.channel.id + "/act";
        await command("selectivity/" + wrong.channel.id + "/inspector", risk, {
          userId: idle.id,
        });
        const findings = "Valor inferior al verificado y un bulto sin declarar";
        const undeclared = {
          ...wrong.lines[0],
          fob: "100",
          freight: "0",
          insurance: "0",
          quantity: "1",
          weight: "5",
        };
        const corrected = {
          ...recognized(wrong.lines, { fob: "11000" }, [undeclared]),
          findings,
        };
        // Sin confrontación no hay acta, y el expediente marítimo lleva siete juegos.
        await command(actPath, inspector2, corrected, 422);
        await confront(wrong.channel.id, 5, 422);
        await confront(wrong.channel.id);
        await confront(wrong.channel.id, 7, 422);
        await command(actPath, inspector, corrected, 422);
        await command(
          actPath,
          inspector2,
          { ...recognized(wrong.lines, {}), findings },
          422,
        );
        await command(actPath, inspector2, corrected);
        const underReview = await wrong.read();
        // Lo declarado queda intacto; los tributos se calculan sobre lo reconocido.
        expect(underReview).toMatchObject({
          cif: "11000.00",
          act: {
            result: "no_conforme",
            lines: [{ declared: 1 }, { declared: null }],
          },
          assessment: { total: "3397.60", declared: "3094.00" },
          bulletins: [],
        });
        expect(
          underReview.fines.map((x: { letter: string; amount: string }) => [
            x.letter,
            x.amount,
          ]),
        ).toEqual([
          ["b", "552.00"],
          ["d", "182.80"], // triple del gravamen más el valor: el código exige permiso
        ]);
        const [byValue, byCargo] = underReview.fines;
        await command(
          "fines/" + byValue.id + "/decision",
          inspector2,
          { issue: true },
          403,
        );
        await command("fines/" + byValue.id + "/decision", legal, {
          issue: true,
        });
        expect((await wrong.read()).bulletins).toEqual([]);
        await command(
          "fines/" + byCargo.id + "/decision",
          legal,
          { issue: false },
          400,
        );
        await command("fines/" + byCargo.id + "/decision", legal, {
          issue: false,
          note: "El bulto figura en una carta de corrección",
        });
        await command(
          "fines/" + byCargo.id + "/decision",
          legal,
          { issue: true },
          422,
        );
        const settled = await wrong.read();
        expect(settled.bulletins).toMatchObject([
          {
            kind: "principal",
            taxes: "3397.60",
            fines: "552.00",
            total: "3949.60",
            number: expect.stringMatching(/^L-5001-/),
          },
        ]);
        expect(settled.bulletins[0].lines).toContainEqual({
          form: "87",
          concept: "tasa",
          amount: "50.00",
        });
        await expect(
          admin.query("update fiscal.liquidation_bulletins set taxes=1"),
        ).rejects.toThrow("inalterable");
        // Control posterior del canal azul con hallazgos: boletín complementario y multa en unidades tributarias.
        const later = await importCargo("AZUL", small, "US");
        expect(later.channel.channel).toBe("azul");
        expect((await later.read()).bulletins).toHaveLength(1);
        const lighter = {
          ...recognized(later.lines, { weight: "300" }),
          origin: "US",
          findings: "El peso verificado es menor al declarado",
        };
        const laterPath = "selectivity/" + later.channel.id + "/";
        await command(laterPath + "act", inspector, lighter, 422);
        await command(laterPath + "audit", risk, {
          result: "hallazgo",
          note: "Peso distinto al de la romana",
        });
        await command(laterPath + "act", inspector, lighter);
        const [light] = (await later.read()).fines;
        expect(light).toMatchObject({ letter: "c", unitsMin: 1, unitsMax: 5 });
        const lightPath = "fines/" + light.id + "/decision";
        await command(lightPath, legal, { issue: true, units: 2 }, 422);
        await makeRule("unidad_tributaria", "fijo", taxUnit);
        await command(lightPath, legal, { issue: true }, 422);
        await command(lightPath, legal, { issue: true, units: 2 });
        expect((await later.read()).bulletins[1]).toMatchObject({
          kind: "complementario",
          taxes: "0.00",
          fines: "0.86",
        });
        const {
          rows: [hours],
        } = await admin.query(
          "select core.add_business_hours('2027-02-19 15:00-04',4,'08:00','16:00')='2027-02-22 11:00-04' as ok",
        );
        expect(hours.ok).toBe(true);
      }
      // The demo keeps a valid exit pass and an active mandate; the test checks revocation and expiry.
      if (!workflowDemo) {
        const {
          rows: [receipt],
        } = await admin.query(
          "select document_id doc,version_id version from customs.duty_payments where bulletin_id=$1 and status='confirmado'",
          [mainBulletin.id],
        );
        await admin.query(
          "update docs.document_versions set status='revocado' where id=$1",
          [receipt.version],
        );
        await worker.run({ mode: "worker" }, () =>
          new Outbox(worker).emit({
            organizationId: agentOrg,
            name: "docs.evidence.revoked",
            version: 1,
            aggregateId: receipt.doc,
            aggregateType: "document",
            payload: { documentVersionId: receipt.version },
          }),
        );
        await jobs.drain();
        expect((await readDua(declaration)).exitPass.valid).toBe(false);
        await expect(usePass("1")).rejects.toMatchObject({
          code: "EXIT_PASS_UNAVAILABLE",
        });
        const casesUrl = "/v1/customs/cases";
        expect((await get(casesUrl, agent)).json().links[0].status).toBe(
          "vigente",
        );
        expect((await get(casesUrl, depositor)).json().cases).toContainEqual(
          expect.objectContaining({ id: caseId }),
        );
        await admin.query(
          "update customs.mandates set valid_from=current_date-10,valid_until=current_date-2 where id=$1",
          [mandateId],
        );
        expect((await get(casesUrl, agent)).json().cases).toEqual([]);
        await command("cases", agent, { ...openCase, code: "EXP-02" }, 403);
        expect(
          (await change(reviewPath, legal, 2, { approve: false })).statusCode,
        ).toBe(200);
      }
      const holdsUrl = "/v1/agd/custody-reservations";
      const firstHold = {
        requestId: randomUUID(),
        custodyId: lot.id,
        quantity: "40",
        reason: "Prueba concurrencia A",
      };
      const secondHold = {
        ...firstHold,
        requestId: randomUUID(),
        reason: "Prueba concurrencia B",
      };
      const reserve = (request: object, headers = operations) =>
        app.inject({
          method: "POST",
          url: holdsUrl,
          headers: { ...headers, origin },
          payload: request,
        });
      expect((await reserve(firstHold, depositor)).statusCode).toBe(403);
      const results = await Promise.all([
        reserve(firstHold),
        reserve(secondHold),
      ]);
      expect(
        results.map((item) => item.statusCode).sort(),
        results.map((item) => item.body).join("\n"),
      ).toEqual([201, 422]);
      const heldStock = results.find((item) => item.statusCode === 201)!.json();
      expect(
        (
          await reserve(
            heldStock.reason === firstHold.reason ? firstHold : secondHold,
          )
        ).json().id,
      ).toBe(heldStock.id);
      const locked = (await get(stockUrl, operations))
        .json()
        .items.find((item: { id: string }) => item.id === lot.id);
      expect(locked).toMatchObject({
        available: "19.0000",
        reserved: "40.0000",
      });
      const release = () =>
        change(
          holdsUrl + "/" + heldStock.id + "/release",
          operations,
          heldStock.rowVersion,
          {},
        );
      expect((await release()).json().status).toBe("liberada");
      expect((await release()).json().status).toBe("liberada");
      const dueResponse = await reserve({
        ...firstHold,
        requestId: randomUUID(),
      });
      expect(dueResponse.statusCode, dueResponse.body).toBe(201);
      const due = dueResponse.json();
      await admin.query(
        "update agd.custody_reservations set expires_at=clock_timestamp()-interval '1 minute' where id=$1",
        [due.id],
      );
      const audit = new AuditWriter(worker);
      const expiry = new ReservationsService(
        worker,
        new WarehouseReservations(worker),
        audit,
        new Outbox(worker),
      );
      await worker.run({ mode: "worker" }, () => expiry.expire());
      const expired = (await get(holdsUrl + "?custodyId=" + lot.id, operations))
        .json()
        .items.find((item: { id: string }) => item.id === due.id);
      expect(expired?.status).toBe("vencida");
      const afterExpiry = (await get(stockUrl, operations))
        .json()
        .items.find((item: { id: string }) => item.id === lot.id);
      expect(afterExpiry.available).toBe("59.0000");

      const rates = await admin.query<{ id: string; charge_basis: string }>(
        `
      with items as (
        insert into market.order_items(organization_id,counterparty_org_id,seller_order_id,executor,description,charge_basis,
          quantity,days,uom_code,unit_price,line_total,quotation_line_id)
        values($1,$2,$3,'agd','Almacenaje','unidad_dia',100,3,'PAL',0.80,240,$5),
          ($1,$2,$3,'agd','Maniobra','unidad',100,null,'PAL',1.50,150,$6)
        returning id,description,charge_basis,unit_price
      )
      insert into agd.contract_rates(organization_id,counterparty_org_id,contract_id,source_item_id,concept,charge_basis,unit_price,uom_code)
      select $1,$2,$4,id,description,charge_basis,unit_price,'PAL' from items returning id,charge_basis
    `,
        [
          org,
          buyer,
          source,
          contract,
          quote?.storage ?? null,
          quote?.handling ?? null,
        ],
      );
      const period = (
        await admin.query<{ from: string; through: string }>(`
      with local_day as (select (now() at time zone 'America/Caracas')::date as today)
      select (today-2)::text as "from",today::text as through from local_day
    `)
      ).rows[0]!;
      await admin.query(
        `update agd.custody_records set started_at=($2::date::timestamp at time zone 'America/Caracas') where contract_id=$1`,
        [contract, period.from],
      );
      const calcUrl = "/v1/agd/charges/calculate";
      const chargesInput = {
        ...period,
        contractId: contract,
        rateIds: rates.rows.map((row) => row.id),
      };
      const calculate = (payload: object, headers = finance) =>
        app.inject({
          method: "POST",
          url: calcUrl,
          headers: { ...headers, origin },
          payload,
        });
      expect((await calculate(chargesInput, operations)).statusCode).toBe(403);
      const [charges, repeat] = await Promise.all([
        calculate(chargesInput),
        calculate(chargesInput),
      ]);
      expect(charges.statusCode, charges.body).toBe(200);
      expect(repeat.statusCode, repeat.body).toBe(200);
      expect(charges.json()).toMatchObject({
        total: "382.20",
        currency: "USD",
      });
      expect(charges.json().items).toHaveLength(4);
      expect(repeat.json().items).toEqual(charges.json().items);
      expect(
        charges
          .json()
          .items.map((item: { amount: string }) => item.amount)
          .sort(),
      ).toEqual(["144.00", "57.00", "90.00", "91.20"]);
      expect(
        (await calculate({ ...chargesInput, from: period.through })).json()
          .code,
      ).toBe("CHARGE_PERIOD_OVERLAP");
      const line = charges.json().items[0];
      const approved = await change(
        "/v1/agd/charges/" + line.id + "/approve",
        finance,
        line.rowVersion,
        {},
      );
      expect(approved.statusCode, approved.body).toBe(200);
      expect(approved.json().status).toBe("aprobado");
      expect(
        (
          await get("/v1/agd/contracts/" + contract + "/charges", depositor)
        ).json().items,
      ).toHaveLength(4);
      expect(
        (await get("/v1/agd/contracts/" + contract + "/charges", outsider))
          .statusCode,
      ).toBe(404);

      for (const item of charges.json().items.slice(1)) {
        const ok = await change(
          "/v1/agd/charges/" + item.id + "/approve",
          finance,
          item.rowVersion,
          {},
        );
        expect(ok.statusCode, ok.body).toBe(200);
      }
      const books = async (headers = accountant) => {
        const r = await get("/v1/erp/workspace", headers);
        expect(r.statusCode, r.body).toBe(200);
        return r.json();
      };
      const window5 = { from: dates.start, until: dates.finish };
      const fiscalPeriod = await erp("erp/periods", accountant, window5);
      const bankLedger = await erp("erp/accounts", accountant, {
        code: "110",
        name: "Banco",
        kind: "activo",
      });
      const receivable = await erp("erp/accounts", accountant, {
        code: "120",
        name: "Clientes",
        kind: "activo",
      });
      const revenue = await erp("erp/accounts", accountant, {
        code: "400",
        name: "Servicios",
        kind: "ingreso",
      });
      const bank5 = await erp("erp/bank-accounts", accountant, {
        name: "Banco de prueba",
        ending: "9876",
        account: bankLedger.id,
        currency: "USD",
      });
      await erp("market/commission-rules", accountant, {
        ...window5,
        rate: "0.05",
      });
      const inputs5 = {
        ids: charges.json().items.map((x: { id: string }) => x.id),
      };
      const inv5 = await erp("erp/invoices/from-charges", finance, inputs5);
      await erp("erp/invoices/from-charges", finance, inputs5, 422);
      await erp("erp/invoices/" + inv5.id + "/issue", finance, {
        due: dates.finish,
      });
      const firstBook = await books();
      expect(firstBook.invoices[0]).toMatchObject({
        amount: "382.20",
        balance: "382.20",
      });
      expect(firstBook.entries[0].status).toBe("borrador");
      for (const [event, debit, credit] of [
        ["factura", receivable.id, revenue.id],
        ["cobro", bankLedger.id, receivable.id],
        ["comision", revenue.id, receivable.id],
        ["nota_credito", revenue.id, receivable.id],
        ["nota_debito", receivable.id, revenue.id],
      ])
        await erp("erp/posting-rules", accountant, { event, debit, credit });
      await erp(
        "erp/journal-entries/" + firstBook.entries[0].id + "/post",
        accountant,
      );
      const proof5 = await evidence("AGD-LEV-MKT-011", "PAGO-CLIENTE");
      await admin.query(
        "update docs.documents set organization_id=$1 where id=$2",
        [buyer, proof5.doc],
      );
      await admin.query(
        "update docs.document_versions set organization_id=$1,uploaded_by=$3 where id=$2",
        [buyer, proof5.version, buyerId],
      );
      const payment5 = {
        requestId: randomUUID(),
        invoiceId: inv5.id,
        bank: "Banco X",
        reference: "ABC-001",
        currency: "USD",
        amount: "300.00",
        date: dates.start,
        versionId: proof5.version,
      };
      const payPath = "erp/payment-evidence";
      await erp(payPath, depositor, { ...payment5, currency: "EUR" }, 422);
      await erp(payPath, depositor, { ...payment5, amount: "400" }, 422);
      const receipt5 = await erp(payPath, depositor, payment5);
      expect((await erp(payPath, depositor, payment5)).id).toBe(receipt5.id);
      expect(
        (
          await erp(
            payPath,
            depositor,
            { ...payment5, requestId: randomUUID(), reference: "abc-001" },
            409,
          )
        ).code,
      ).toBe("DUPLICATE_REFERENCE");
      expect((await books(depositor)).invoices[0].balance).toBe("382.20");
      await erp("erp/payments/" + receipt5.id + "/review", finance, {
        approve: true,
      });
      expect((await books(depositor)).invoices[0]).toMatchObject({
        status: "parcial",
        balance: "82.20",
      });
      const close5 = "erp/periods/" + fiscalPeriod.id + "/close";
      await erp(close5, accountant, {}, 422);
      const statement5 = await erp("erp/bank-statements", accountant, {
        bankId: bank5.id,
        versionId: (await evidence("AGD-ERP-DOC-INF-008", "BANCO-1")).version,
        lines: [{ date: dates.start, reference: "ABC-001", amount: "300.00" }],
      });
      await erp("erp/reconciliations", accountant, {
        lineId: statement5.id,
        paymentId: receipt5.id,
      });
      await actor("ejecutor.e5", "agd_comercial", org, null);
      const executor5 = await login("ejecutor.e5", true);
      for (const amount of ["605", "220"]) {
        const parent5 = await id(
          "with cart5 as (insert into market.carts(organization_id,user_id,currency,status) values($3,$4,'USD','convertido') returning id),o5 as (insert into market.orders(organization_id,cart_id,code,currency,total,confirmed_by,confirmed_at,terms_hash,status) select $3,id,$1,'USD',$2,$4,now(),repeat('a',64),'en_ejecucion' from cart5 returning id) insert into market.seller_orders(organization_id,counterparty_org_id,order_id,code,seller_name,customer_name,currency,total,status) select organization_id,counterparty_org_id,(select id from o5),$1,seller_name,customer_name,currency,$2,'confirmado' from market.seller_orders where code='SUB-WMS' returning id",
          ["SUB-" + amount, amount, buyer, buyerId],
        );
        const item5 = await id(
          "insert into market.order_items(organization_id,counterparty_org_id,seller_order_id,executor,description,charge_basis,quantity,unit_price,line_total) values($1,$2,$3,'externo','Servicio de prueba','servicio',1,$4,$4) returning id",
          [org, buyer, parent5, amount],
        );
        const exec5 = await erp(
          "market/seller-orders/" + parent5 + "/executions",
          executor5,
          {
            itemId: item5,
            quantity: "1",
            date: dates.start,
            versionId: (await evidence("AGD-LEV-MKT-010", "ACEPTA-" + amount))
              .version,
          },
        );
        await erp(
          "erp/invoices/from-executions",
          finance,
          { ids: [exec5.id] },
          422,
        );
        await erp("market/executions/" + exec5.id + "/accept", depositor, {
          approve: true,
        });
        await erp("market/seller-orders/" + parent5 + "/reviews", depositor, {
          rating: 5,
          comment: "Servicio completado",
        });
        const sale5 = await erp("erp/invoices/from-executions", finance, {
          ids: [exec5.id],
        });
        await erp("erp/invoices/" + sale5.id + "/issue", finance, {
          due: dates.finish,
        });
      }
      const set5 = await erp("market/settlements", finance, {
        ...window5,
        currency: "USD",
      });
      await erp("market/settlements/" + set5.id + "/review", accountant);
      expect((await books()).settlements[0]).toMatchObject({
        amount: "1146.84",
        detail: "Bruto 1207.20 · Comisión 60.36 · Neto 1146.84",
      });
      const book5 = await erp("fiscal/books", accountant, {
        ...window5,
        kind: "ventas",
      });
      await erp("fiscal/books/" + book5.id + "/close", accountant);
      expect((await books()).extra.entriesFiscal).toHaveLength(3);
      await erp(
        "fiscal/withholdings",
        accountant,
        {
          invoiceId: inv5.id,
          number: "R-1",
          concept: "iva",
          base: "100",
          rate: "0.03",
          date: dates.finish,
          versionId: (await evidence("AGD-SEN-DOC-INF-009", "RET-1")).version,
        },
        422,
      );
      const today5 = (
        await admin.query(
          "select (clock_timestamp() at time zone 'America/Caracas')::date::text as day",
        )
      ).rows[0].day;
      await erp("fiscal/withholdings", accountant, {
        invoiceId: inv5.id,
        number: "R-1",
        concept: "iva",
        base: "100",
        rate: "0.03",
        date: today5,
        versionId: (await evidence("AGD-SEN-DOC-INF-009", "RET-2")).version,
      });
      await erp("fiscal/returns", accountant, {
        obligationId: obligation.id,
        bookId: book5.id,
        versionId: receipt.version,
        total: "1.00",
        date: today5,
      });
      expect((await books()).extra.withholdings[0].amount).toBe("3.00");
      expect((await books()).extra.returns[0].detail).toContain(
        "Diferencia 1.00",
      );
      await actor("certifica.e5", "agd_certificados", org, null);
      const certUser = await login("certifica.e5", true);
      const certificate = await erp("agd/certificates", certUser, {
        custodyId: lot.id,
        quantity: "1",
        until: dates.finish,
      });
      const certPath = "agd/certificates/" + certificate.id + "/issue";
      await erp(certPath, legal, { versionId: permit.version }, 422);
      const titleList = await get("/v1/agd/title-workspace", legal);
      expect(titleList.statusCode, titleList.body).toBe(200);
      expect(titleList.json().certificates[0].status).toBe("borrador");
      await erp(certPath, legal, {
        versionId: (await evidence("AGD-AGD-DOC-JUR-001", "DICT-E5")).version,
      });
      const lenderOrg = await id(
        "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Financiera','Financiera','J-88300289-2','financiera','verificada') returning id",
      );
      await actor("acreedor.e5", "acreedor", lenderOrg, null);
      const lender = await login("acreedor.e5", true);
      const lenderView = async () =>
        (await get("/v1/agd/title-workspace", lender)).json();
      const pledge5 = await erp("agd/pledges", certUser, {
        certificateId: certificate.id,
        creditorId: lenderOrg,
        amount: "40",
        currency: "USD",
        quantity: "1",
        due: dates.finish,
      });
      expect((await lenderView()).pledges).toEqual([]);
      await erp("agd/pledges/" + pledge5.id + "/activate", legal, {
        versionId: (await evidence("AGD-AGD-DOC-INF-011", "PRENDA-E5")).version,
      });
      expect(await lenderView()).toMatchObject({
        certificates: [{ id: certificate.id, status: "emitido" }],
        pledges: [{ id: pledge5.id, status: "vigente" }],
      });
      await erp("agd/pledges/" + pledge5.id + "/release", legal, {
        versionId: (await evidence("AGD-AGD-DOC-INF-011", "LIBERA-E5")).version,
      });
      await admin.query(
        "update core.access_grants set revoked_at=now() where source_type='garantia' and source_id=$1",
        [pledge5.id],
      );
      expect(await lenderView()).toMatchObject({
        certificates: [],
        pledges: [],
      });

      const managerId = await actor("gerente.e5", "agd_gerente", org, null);
      const manager = await login("gerente.e5", true);
      const procurement = async () => {
        const response = await get("/v1/erp/procurement", accountant);
        expect(response.statusCode, response.body).toBe(200);
        return response.json();
      };
      const center5 = await erp("erp/cost-centers", accountant, {
        code: "LOG",
        name: "Logística",
      });
      const expense5 = await erp("erp/accounts", accountant, {
        code: "501",
        name: "Insumos",
        kind: "gasto",
      });
      const payable5 = await erp("erp/accounts", accountant, {
        code: "201",
        name: "Proveedores",
        kind: "pasivo",
      });
      await erp("erp/posting-rules", accountant, {
        event: "factura_proveedor",
        debit: expense5.id,
        credit: payable5.id,
      });
      await erp("erp/posting-rules", accountant, {
        event: "pago_proveedor",
        debit: payable5.id,
        credit: bankLedger.id,
      });
      const budgetBody = {
        ...window5,
        centerId: center5.id,
        accountId: expense5.id,
        currency: "USD",
        amount: "30",
      };
      const budget5 = await erp("erp/budgets", accountant, budgetBody);
      await erp("erp/budgets", accountant, budgetBody, 409);
      await erp("erp/budgets/" + budget5.id + "/approve", manager);
      const supplier5 = await erp("erp/suppliers", finance, {
        name: "Insumos del Sur",
        taxId: "J-123",
        country: "VE",
      });
      const req5 = await erp("erp/purchase-requests", accountant, {
        centerId: center5.id,
        justification: "Reposición de insumos",
        currency: "USD",
        lines: [{ description: "Cinta", quantity: "2", price: "10.25" }],
      });
      const order5 = await erp("erp/purchase-orders", finance, {
        requestId: req5.id,
        supplierId: supplier5.id,
      });
      const poPath = "erp/purchase-orders/" + order5.id;
      await erp(poPath + "/approve", manager, {}, 422);
      const roleId = (await procurement()).roles.find(
        (r: { detail: string }) => r.detail === "agd_gerente",
      ).id;
      for (const operation of ["compra", "pago"])
        await erp("erp/approval-limits", accountant, {
          roleId,
          operation,
          currency: "USD",
          amount: "50",
        });
      await actor("gerente.externo", "agd_gerente", branches[1].org, null);
      const externalManager = await login("gerente.externo", true);
      expect(
        (await get("/v1/erp/procurement", externalManager)).json().orders,
      ).toEqual([]);
      await erp(poPath + "/approve", externalManager, {}, 422);
      await erp(poPath + "/approve", manager);
      const lineId = (await procurement()).lines[0].id;
      const acceptance = {
        lineId,
        quantity: "1",
        versionId: (await evidence("AGD-ERP-DOC-INF-005", "REC-5")).version,
      };
      await erp(poPath + "/acceptances", accountant, acceptance);
      await erp(
        poPath + "/acceptances",
        accountant,
        { ...acceptance, quantity: "2" },
        422,
      );
      const vendorBody = {
        orderId: order5.id,
        supplierId: supplier5.id,
        number: "FAC-5",
        currency: "USD",
        subtotal: "20.50",
        dueOn: today5,
        versionId: (await evidence("AGD-ERP-DOC-INF-006", "FAC-5")).version,
        lines: [{ lineId, quantity: "2", price: "10.25" }],
      };
      await erp("erp/vendor-bills", finance, vendorBody, 422);
      await erp(poPath + "/acceptances", accountant, {
        ...acceptance,
        versionId: (await evidence("AGD-ERP-DOC-INF-005", "REC-6")).version,
      });
      await erp(
        "erp/vendor-bills",
        finance,
        { ...vendorBody, lines: [{ lineId, quantity: "2", price: "11" }] },
        422,
      );
      const bill5 = await erp("erp/vendor-bills", finance, vendorBody);
      await erp("erp/vendor-bills/" + bill5.id + "/approve", manager);
      expect((await procurement()).budgets[0]).toMatchObject({
        actual: "20.50",
        variance: "-9.50",
      });
      const paymentBody = { billId: bill5.id, amount: "20.50" };
      await admin.query(
        "insert into core.memberships(user_id,organization_id,role_id) select $1,$2,id from core.roles where code='finanzas'",
        [managerId, org],
      );
      const outgoing5 = await erp("erp/payment-orders", manager, paymentBody);
      await erp("erp/payment-orders", finance, paymentBody, 422);
      const paymentPath = "erp/payment-orders/" + outgoing5.id;
      await erp(paymentPath + "/authorize", manager, {}, 422);
      const managerTwoId = await actor("gerente.dos", "agd_gerente", org, null);
      const secondManager = await login("gerente.dos", true);
      await admin.query(
        "update core.sessions set mfa_verified_at=now()-interval '16 minutes' where user_id=$1",
        [managerTwoId],
      );
      expect(
        (await erp(paymentPath + "/authorize", secondManager, {}, 403)).code,
      ).toBe("MFA_STALE");
      await admin.query(
        "update core.sessions set mfa_verified_at=now() where user_id=$1",
        [managerTwoId],
      );
      await erp(paymentPath + "/authorize", secondManager);
      const execution5 = {
        bankId: bank5.id,
        date: today5,
        reference: "EGRESO-5",
        versionId: (await evidence("AGD-ERP-DOC-INF-009", "PAGO-5")).version,
      };
      await erp(paymentPath + "/execute", finance, execution5);
      await erp(paymentPath + "/execute", finance, execution5, 422);
      expect((await procurement()).bills[0].status).toBe("pagada");

      const beforeClose = await books();
      expect(
        beforeClose.entries.every(
          (x: { status: string }) => x.status === "contabilizado",
        ),
      ).toBe(true);
      const totals5 = await admin.query(
        "select entry_id from erp.journal_lines where organization_id=$1 group by entry_id having sum(debit)<>sum(credit)",
        [org],
      );
      expect(totals5.rowCount).toBe(0);
      await erp(close5, accountant);
      await expect(
        admin.query(
          "update erp.accounting_periods set status='abierto' where id=$1",
          [fiscalPeriod.id],
        ),
      ).rejects.toMatchObject({ code: "23514" });
      await erp(
        "erp/invoices/" + inv5.id + "/credit-notes",
        finance,
        { reason: "Período cerrado", amount: "2.00" },
        422,
      );
      const earlier = (
        await admin.query<{ from: string; through: string }>(
          `
      select ($1::date-4)::text as "from",($1::date-2)::text as through
    `,
          [period.from],
        )
      ).rows[0]!;
      await admin.query(
        `update agd.deposit_contracts set day_count_rule='periodos_24h' where id=$1`,
        [contract],
      );
      await admin.query(
        `update agd.custody_records
      set started_at=(($2::date+time '18:00') at time zone 'America/Caracas'),
          ended_at=(($3::date+time '09:00') at time zone 'America/Caracas') where contract_id=$1`,
        [contract, earlier.from, earlier.through],
      );
      const elapsed = await calculate({
        ...earlier,
        contractId: contract,
        rateIds: [
          rates.rows.find((row) => row.charge_basis === "unidad_dia")!.id,
        ],
      });
      expect(elapsed.statusCode, elapsed.body).toBe(200);
      expect(elapsed.json().total).toBe("156.80");
      expect(elapsed.json().items).toHaveLength(2);
      for (const item of elapsed.json().items) {
        expect(item).toMatchObject({
          days: 2,
          calculation: { dayCountRule: "periodos_24h" },
        });
      }
      await admin.query(
        `update agd.custody_records set ended_at=null,
      started_at=($2::date::timestamp at time zone 'America/Caracas') where contract_id=$1`,
        [contract, period.from],
      );

      const reconciliation = new ReconciliationService(
        worker,
        new AuditWriter(worker),
      );
      const localSchedule = new Date();
      localSchedule.setUTCDate(localSchedule.getUTCDate() - 1);
      localSchedule.setUTCHours(5, 0, 0, 0);
      const scheduler = new JobScheduler(worker, (_, time) =>
        time === custodyReconciliationTime ? [custodyReconciliationJob] : [],
      );
      await scheduler.schedule(localSchedule);
      const runner = new JobRunner(worker, {
        [custodyReconciliationJob]: () => reconciliation.runNightly(),
      });
      await runner.drain();
      const reportUrl = "/v1/agd/custody-reconciliation";
      const clean = await get(reportUrl, operations);
      expect(clean.statusCode, clean.body).toBe(200);
      expect(clean.json()).toMatchObject([
        { siteId: site, checkedLots: 2, differences: [], incidentCode: null },
      ]);
      expect((await get(reportUrl, depositor)).statusCode).toBe(403);
      await admin.query(
        "update agd.custody_reconciliations set local_day=local_day-1 where site_id=$1",
        [site],
      );
      await admin.query(
        "update agd.custody_records set adjusted_qty=1 where contract_id=$1 and received_qty=38",
        [contract],
      );
      const runNightly = () =>
        worker.run({ mode: "worker" }, () => reconciliation.runNightly());
      await runNightly();
      await runNightly();
      const mismatch = (await get(reportUrl, operations)).json();
      expect(mismatch).toMatchObject([
        {
          checkedLots: 2,
          incidentCode: expect.stringMatching(/^CONC-/),
          differences: [{ wms: "38.0000", agd: "39.0000", uom: "PAL" }],
        },
      ]);
      const incidents = await admin.query(
        "select code from ops.incident_reports where organization_id=$1 and code like 'CONC-%'",
        [org],
      );
      expect(incidents.rows).toEqual([{ code: mismatch[0].incidentCode }]);

      await verifyPilot(0);
      const nightly = new NightlyComparisons(worker, nightlyDefinitions);
      const compare = () => worker.run({ mode: "worker" }, () => nightly.run());
      const inbox = "/v1/reconciliation-items";
      const differences = async () => {
        const response = await get(inbox, operations);
        expect(response.statusCode, response.body).toBe(200);
        return response
          .json()
          .items.filter((x: { kind: string }) => x.kind === "wms_agd");
      };
      await compare();
      await compare();
      expect((await get(inbox, depositor)).statusCode).toBe(403);
      const found = await differences();
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({
        expected: "39.0000 PAL",
        found: "38.0000 PAL",
        status: "abierta",
      });
      const explain = "reconciliation-items/" + found[0].id + "/explain";
      await erp(explain, operations, { explanation: "   " }, 400);
      await erp(explain, depositor, { explanation: "Fuera de alcance" }, 403);
      await erp(explain, operations, { explanation: "Conteo pendiente" });
      await erp(explain, operations, { explanation: "Segundo intento" }, 409);
      await compare();
      expect(await differences()).toMatchObject([
        { status: "explicada", explanation: "Conteo pendiente" },
      ]);
      await admin.query(
        "update agd.custody_records set adjusted_qty=2 where contract_id=$1 and received_qty=38",
        [contract],
      );
      await compare();
      expect(await differences()).toMatchObject([
        { status: "abierta", expected: "40.0000 PAL", explanation: null },
        { status: "corregida", explanation: "Conteo pendiente" },
      ]);
      await admin.query(
        "update agd.custody_records set adjusted_qty=0 where contract_id=$1 and received_qty=38",
        [contract],
      );
      await compare();
      expect(await differences()).toMatchObject([
        { status: "corregida", explanation: null },
        { status: "corregida", explanation: "Conteo pendiente" },
      ]);

      {
        const port = await id(
          "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Puerto','Puerto','J-11602398-2','terminal','verificada') returning id",
        );
        const yard = await id(
          "insert into core.recintos(organization_id,code,name,address,kind) values($1,'P1','Puerto 1','Costa','terminal') returning id",
          [port],
        );
        await actor("plan.tos", "tos_planificador", port, yard);
        const approver = await actor("admin.tos", "org_admin", port, null);
        const driver = await actor("operador.tos", "tos_patio", port, yard);
        const planner = await login("plan.tos"),
          boss = await login("admin.tos", true);
        const permit6 = await evidence("AGD-SID-DOC-INF-001", "PERMISO", port);
        await erp("tos/terminals", planner, { capacity: 100 }, 422);
        await admin.query(
          "insert into core.org_authorizations(organization_id,recinto_id,kind,number,issued_by,valid_from,valid_until,document_id,document_version_id,status,reviewed_by) values($1,$2,'Operación','HAB','Emisor',current_date-1,current_date+90,$3,$4,'vigente',$5)",
          [port, yard, permit6.doc, permit6.version, approver],
        );
        await erp("tos/terminals", planner, { capacity: 100 });
        const berth = await erp("tos/berths", planner, {
          code: "M1",
          length: "200",
          draft: "10",
        });
        const hour = (x: number) =>
          new Date(Date.now() + x * 3600000).toISOString();
        const time = { from: hour(1), until: hour(5) };
        const plans = [];
        const ship = { length: "180", draft: "9", etd: time.until };
        const visiting = {
          ...ship,
          terminalId: port,
          imo: "1234561",
          name: "Barco 1",
          flag: "VE",
          voyage: "V1",
          eta: time.from,
        };
        const boxes = ["MSCU6639870", "CSQU3054383"];
        const cargo6 = await command("manifests", carrier, {
          ...manifestDraft,
          reference: "MAN-TOS",
          vehicle: "Barco 2",
          imo: "1234562",
          voyage: "V2",
          eta: time.from,
          terminalId: port,
        });
        for (const [i, number] of boxes.entries())
          await command("manifests/" + cargo6 + "/bills", carrier, {
            ...billBase,
            number: "BL" + i,
            packages: "50",
            weight: "500",
            containers: [
              { number, seal: "S" + i, weight: "500", isoType: "42G1" },
            ],
          });
        const announcePath = "manifests/" + cargo6 + "/announce";
        await command(announcePath, carrier, ship, 422);
        await command("manifests/" + cargo6 + "/transmit", carrier, {});
        // El buque 1 viene solo a cargar: se anuncia sin manifiesto. El 2 se anuncia con el suyo.
        const notices = [
          await command("vessel-calls", carrier, visiting),
          await command(announcePath, carrier, ship),
        ];
        expect(await command("vessel-calls", carrier, visiting)).toBe(
          notices[0],
        );
        expect(
          (await get("/v1/tos/plan", planner)).json().announcements,
        ).toHaveLength(2);
        for (const notice of notices) {
          await erp(
            "messages/" + notice + "/answer",
            planner,
            { accept: true },
            422,
          );
          const call = await erp(
            "tos/announcements/" + notice + "/accept",
            planner,
          );
          await erp(
            "tos/announcements/" + notice + "/accept",
            planner,
            {},
            409,
          );
          const plan = await erp(
            "tos/vessel-calls/" + call.id + "/berth-plans",
            planner,
            { ...time, berthId: berth.id },
          );
          plans.push({ call, plan });
        }
        const approve6 = (n: number, status = 201) =>
          erp(
            "tos/berth-plans/" + plans[n]!.plan.id + "/approve",
            boss,
            {},
            status,
          );
        await approve6(0);
        await approve6(1, 409);
        const crane = await erp("tos/equipment", planner, {
          code: "G1",
          kind: "grua_muelle",
        });
        const cert = await evidence("AGD-LMS-DOC-INF-014", "FORMACION", port);
        await erp("tos/qualifications", boss, {
          operatorId: driver,
          versionId: cert.version,
          kind: "grua_muelle",
        });
        const job = {
          ...time,
          equipmentId: crane.id,
          callId: plans[0]!.call.id,
          kind: "Descarga",
          operatorId: driver,
          credentialId: cert.version,
        };
        await erp("tos/equipment-jobs", planner, job, 422);
        await erp("tos/equipment/" + crane.id + "/inspections", planner, {
          result: "apto",
          findings: "OK",
          until: hour(8),
          versionId: (await evidence("AGD-TOS-DOC-INF-010", "REV", port))
            .version,
        });
        await admin.query(
          "insert into lms.task_requirements(organization_id,permission_code,competency_code,enforced_from) values($1,'tos.job.manage','GRUA-MUELLE',current_date-1)",
          [port],
        );
        await erp("tos/equipment-jobs", planner, job, 422);
        await admin.query(
          "update lms.task_requirements set enforced_from=current_date+2 where organization_id=$1",
          [port],
        );
        await erp("tos/equipment-jobs", planner, job);
        await erp("tos/equipment-jobs", planner, job, 409);
        // Un aviso nuevo del mismo viaje reprograma la escala y anula lo que estaba planificado.
        const moved = await command("vessel-calls", carrier, {
          ...visiting,
          eta: hour(6),
          etd: hour(10),
        });
        expect(
          (await erp("tos/announcements/" + moved + "/accept", planner)).id,
        ).toBe(job.callId);
        await approve6(1);
        new NotificationConsumers(worker, registry).onModuleInit();
        await jobs.drain(200);
        expect(
          (
            await admin.query(
              "select id from ops.notifications where organization_id=$1 and entity_id=$2 and title='Escala reprogramada'",
              [port, job.callId],
            )
          ).rowCount,
        ).toBe(1);
        const agenda6 = await get("/v1/tos/plan", planner);
        expect(agenda6.statusCode, agenda6.body).toBe(200);
        expect(agenda6.json().jobs[0].status).toBe("cancelado");
        expect(
          (await get("/v1/tos/approvals", boss)).json().plans,
        ).toHaveLength(2);
        const handler = await login("operador.tos");
        const callId = plans[1]!.call.id;
        const callPath = "tos/vessel-calls/" + callId;
        const mail = async (
          session: Session,
          type: string,
          box = "recibidos",
        ) => {
          const page = await get(
            "/v1/messages?box=" + box + "&type=" + type,
            session,
          );
          expect(page.statusCode, page.body).toBe(200);
          return Promise.all(
            page.json().items.map(async (item: { id: string }) => {
              const detail = await get("/v1/messages/" + item.id, session);
              expect(detail.statusCode, detail.body).toBe(200);
              return detail.json();
            }),
          );
        };
        const lists = async () =>
          (await get("/v1/tos/yard", handler)).json().lists as {
            id: string;
            parent: string;
          }[];
        const [discharging] = await lists();
        expect(discharging!.parent).toBe(callId);
        const first = await erp(
          "tos/cargo-lists/" + discharging!.id + "/accept",
          planner,
        );
        await erp("tos/stowage-plans/" + first.id + "/approve", boss);
        await expect(
          admin.query(
            "update tos.stowage_plans set positions='[]' where id=$1",
            [first.id],
          ),
        ).rejects.toMatchObject({ code: "23514" });
        const loadPath = "vessel-calls/" + notices[1] + "/load-list";
        const loading = (numbers: string[], iso = "42G1") => ({
          containers: numbers.map((number, i) => ({
            number,
            isoType: iso,
            seal: "S" + i,
            booking: "RES" + i,
          })),
        });
        await command(loadPath, carrier, loading(["MSCU6639871"]), 422);
        const cold = await command(loadPath, carrier, loading(boxes, "42R1"));
        await erp("tos/cargo-lists/" + cold + "/accept", planner, {}, 422);
        await erp(
          "messages/" + cold + "/answer",
          planner,
          { accept: false },
          400,
        );
        await erp(
          "messages/" + cold + "/answer",
          planner,
          { accept: false, reason: "Sin conexión para refrigerados" },
          200,
        );
        expect((await mail(carrier, "COPRAR", "enviados"))[0]).toMatchObject({
          status: "rechazado",
          reason: "Sin conexión para refrigerados",
        });
        const loadList = await command(loadPath, carrier, loading(boxes));
        const shift = await erp("tos/equipment-jobs", planner, {
          ...job,
          callId,
        });
        await admin.query(
          "update tos.berth_plans set period=tstzrange(now()-interval '1 hour',upper(period)) where vessel_call_id=$1",
          [callId],
        );
        await admin.query(
          "update tos.equipment_jobs set period=tstzrange(now()-interval '1 hour',upper(period)) where id=$1",
          [shift.id],
        );
        await erp(callPath + "/dock", planner, {}, 422);
        const second = await erp(
          "tos/cargo-lists/" + loadList + "/accept",
          planner,
        );
        await erp(callPath + "/dock", planner, {}, 422);
        await erp("tos/stowage-plans/" + second.id + "/approve", boss);
        await erp(callPath + "/dock", planner);
        await erp("tos/yard-blocks", planner, {
          code: "A",
          bays: 2,
          rows: 1,
          tiers: 2,
          maxTeu: "2",
          cargoClass: "GENERAL",
        });
        const snapshot = async () => {
          const r = await get("/v1/tos/yard", handler);
          expect(r.statusCode, r.body).toBe(200);
          return r.json();
        };
        const { visits, slots } = await snapshot();
        const path6 = (i: number) => "tos/container-visits/" + visits[i].id;
        const craneJob = { jobId: shift.id };
        for (const i of [0, 1]) {
          const op = await erp(path6(i) + "/discharge", handler, craneJob);
          expect(
            (await erp(path6(i) + "/discharge", handler, craneJob)).id,
          ).toBe(op.id);
        }
        expect((await snapshot()).occupied).toBe(4);
        const place6 = (i: number, s: number, status = 201) =>
          erp(path6(i) + "/place", handler, { slotId: slots[s].id }, status);
        await place6(0, 0, 422);
        const attempts = await Promise.all(
          [0, 1].map((i) =>
            app.inject({
              method: "POST",
              url: "/v1/" + path6(i) + "/place",
              headers: { ...handler, origin },
              payload: { slotId: slots[1].id },
            }),
          ),
        );
        expect(attempts.map((x) => x.statusCode).sort()).toEqual([201, 409]);
        const bottom = attempts[0]!.statusCode === 201 ? 0 : 1;
        await place6(1 - bottom, 0);
        await place6(bottom, 3, 422);
        await erp(path6(bottom) + "/load", handler, craneJob, 422);
        await place6(1 - bottom, 3);
        await erp(path6(bottom) + "/load", handler, craneJob);
        expect((await snapshot()).occupied).toBe(2);
        await erp("tos/equipment-jobs/" + shift.id + "/finish", handler);
        // El cierre del turno informa a la naviera lo descargado, lo cargado y lo que falta.
        const reports = await mail(carrier, "COARRI");
        const discharged = reports.find((m) => m.data.operation === "descarga");
        expect(discharged).toMatchObject({
          title: expect.stringContaining("2 de 2"),
          body: expect.stringContaining(
            "BGM+98+" + discharged.reference + "+9'",
          ),
          receipt: expect.stringContaining("CONTRL"),
          data: { voyage: "V2", pending: [] },
        });
        expect(reports.find((m) => m.data.operation === "carga")).toMatchObject(
          {
            body: expect.stringContaining("BGM+270+"),
            data: {
              containers: [{ number: visits[bottom].title }],
              pending: [visits[1 - bottom].title],
            },
          },
        );
        await erp(
          "messages/" + discharged.id + "/answer",
          carrier,
          { accept: true },
          200,
        );
        await erp(
          "messages/" + discharged.id + "/answer",
          carrier,
          { accept: true },
          409,
        );
        const carrierId = await id(
          "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Transporte','Transporte','J-11602398-3','transportista','verificada') returning id",
        );
        await actor("viajes.tos", "transportista", carrierId, null);
        await actor("puerta.tos", "tos_puerta", port, yard);
        await actor("control.tos", "org_admin", port, null);
        const haulier = await login("viajes.tos"),
          gate = await login("puerta.tos"),
          control = await login("control.tos", true);
        const visitId = visits[1 - bottom].id;
        const pickup = await erp("tos/gate-assignments", planner, {
          visitId,
          carrierId,
        });

        await admin.query(
          "update agd.agd_sites set capacity_units=500 where id=$1",
          [site],
        );
        const receiving6 = await id(
          "insert into agd.inbound_orders(organization_id,counterparty_org_id,code,contract_id,expected_at,origin,status,authorized_by,authorized_at,authorization_id) values($1,$2,'ING-TOS',$3,clock_timestamp(),'Terminal','autorizada',$4,clock_timestamp(),$5) returning id",
          [org, buyer, contract, receiverId, authorization],
        );
        await admin.query(
          "insert into agd.inbound_lines(organization_id,counterparty_org_id,inbound_order_id,line_no,description,expected_qty,uom_code,bl_reference) values($1,$2,$3,1,'Pallets',98,'PAL','TOS')",
          [org, buyer, receiving6],
        );
        const transferView = async (
          session: Session,
          route = "agd/terminal-intakes",
        ) => {
          const r = await get("/v1/" + route, session);
          expect(r.statusCode, r.body).toBe(200);
          return r.json();
        };
        const intake6 = await erp("agd/terminal-intakes", receiver, {
          terminalId: port,
          orderId: receiving6,
          number: visits[1 - bottom].title,
        });
        const equipment = {
          number: visits[1 - bottom].title as string,
          seal: "S" + boxes.indexOf(visits[1 - bottom].title),
        };
        const notice = discharged.reference;
        const transfer6 = await erp("tos/transfer-orders", gate, {
          intakeId: intake6.id,
          visitId,
          packages: "100",
        });
        const departPath = "tos/transfer-orders/" + transfer6.id + "/depart";
        await erp(departPath, gate, {}, 422);
        const receivePath = "/v1/agd/inbound-orders/" + receiving6;
        expect(
          (await change(receivePath + "/arrive", receiver, 1, arrival)).json()
            .code,
        ).toBe("TRANSFER_PENDING");
        const delivery = await erp("tos/gate-deliveries", planner, {
          number:
            "CSQU3054383" === visits[bottom].title
              ? "CSQU3054383"
              : "MSCU6639870",
          isoType: "42G1",
          cargoClass: "GENERAL",
          bl: "TR-1",
          seal: "TR1",
          carrierId,
        });
        const window6 = await erp("tos/gate-windows", planner, {
          from: hour(-1),
          until: hour(1),
          capacity: 1,
        });
        const agenda = async (session: Session) => {
          const result = await get("/v1/tos/gate/agenda", session);
          expect(result.statusCode, result.body).toBe(200);
          return result.json();
        };
        expect((await agenda(haulier)).assignments).toHaveLength(2);
        const truck = { plate: "ABC123", driverId: "V12345" };
        const booking = {
          ...truck,
          windowId: window6.id,
          driver: "Carlos Pérez",
        };
        const requests6 = await Promise.all(
          [pickup, delivery].map((assignment) =>
            app.inject({
              method: "POST",
              url: "/v1/tos/gate-appointments",
              headers: { ...haulier, origin },
              payload: { ...booking, assignmentId: assignment.id },
            }),
          ),
        );
        expect(
          requests6.map((r) => r.statusCode).sort(),
          requests6.map((r) => r.body).join(" "),
        ).toEqual([201, 409]);
        const winner = requests6.find((r) => r.statusCode === 201)!.json();
        await erp("tos/gate-appointments/" + winner.id + "/cancel", haulier);
        expect((await agenda(planner)).windows[0].available).toBe(1);
        const ticket = await erp("tos/gate-appointments", haulier, {
          ...booking,
          assignmentId: pickup.id,
        });
        const enter = { ...truck, appointmentId: ticket.id };
        const exit = {
          ...enter,
          seal: equipment.seal,
        };
        await erp("tos/gate/out", gate, exit, 422);
        await erp("tos/gate/in", gate, { ...enter, plate: "XYZ" }, 422);
        await erp("tos/gate/in", gate, enter);
        expect(await mail(carrier, "CODECO")).toEqual([]);
        await erp(
          "tos/gate-appointments/" + ticket.id + "/cancel",
          haulier,
          {},
          422,
        );
        await erp("tos/gate/out", gate, exit, 422);
        const scale = await erp("tos/equipment", planner, {
          code: "B1",
          kind: "bascula",
        });
        const weight = {
          appointmentId: ticket.id,
          equipmentId: scale.id,
          gross: "21200",
          tare: "3200",
        };
        await erp("tos/weighings", gate, weight, 422);
        await erp("tos/equipment/" + scale.id + "/inspections", planner, {
          result: "apto",
          findings: "OK",
          until: hour(8),
          versionId: (await evidence("AGD-TOS-DOC-INF-010", "REV-B1", port))
            .version,
        });
        await erp("tos/weighings", gate, weight);
        await erp("tos/gate/out", gate, exit, 422);
        await erp("tos/eir-records", gate, {
          appointmentId: ticket.id,
          seal: exit.seal,
          condition: "bueno",
          damages: "",
          representative: booking.driver,
        });
        const hold6 = await erp(
          "tos/container-visits/" + visitId + "/holds",
          boss,
          { origin: "aduana", reason: "Revisión aduanera" },
        );
        const lift6 = "tos/container-holds/" + hold6.id + "/lift";
        await erp(lift6, boss, { reason: "Revisión conforme" }, 422);
        await erp("tos/gate/out", gate, exit, 422);
        expect((await snapshot()).occupied).toBe(2);
        expect(
          (await get("/v1/tos/gate/controls", control)).json().holds[0].status,
        ).toBe("activa");
        await erp(lift6, control, { reason: "Revisión conforme" });
        await erp("tos/gate/out", gate, { ...exit, seal: "XYZ" }, 422);
        // Sin levante ni solicitud del almacén autorizado, el contenedor manifestado no sale.
        await admin.query(
          "update agd.transfer_intakes set linked_at=now() where id=$1",
          [intake6.id],
        );
        await erp("tos/gate/out", gate, exit, 422);
        await admin.query(
          "update agd.transfer_intakes set linked_at=null where id=$1",
          [intake6.id],
        );
        await erp("tos/gate/out", gate, exit);
        const [codeco] = await mail(carrier, "CODECO");
        expect(codeco).toMatchObject({ mine: false, status: "entregado" });
        for (const segment of [
          "BGM+36+" + codeco.reference + "+9'",
          "EQD+CN+" + equipment.number,
          "SEL+" + exit.seal,
          "MEA+AAE+VGM+KGM:18000'",
        ])
          expect(codeco.body).toContain(segment);
        expect(await mail(haulier, "CODECO")).toEqual([]);
        expect(
          (await get("/v1/messages/" + codeco.id, haulier)).statusCode,
        ).toBe(404);
        await erp(departPath, gate);
        await erp(departPath, gate, {}, 422);
        await jobs.drain(200);
        expect((await transferView(receiver)).transfers[0]).toMatchObject({
          status: "en_transito",
          order: "ING-TOS",
          custody: false,
          codecoReference: codeco.reference,
          coarri: {
            reference: notice,
            voyage: "V2",
            seal: equipment.seal,
          },
        });
        const arrived6 = await change(
          receivePath + "/arrive",
          receiver,
          1,
          arrival,
        );
        expect(arrived6.statusCode, arrived6.body).toBe(200);
        const receipt6 = "/v1/wms/receipts/" + arrived6.json().receiptId;
        const task6 = (await get(receipt6, counter)).json();
        const count6 = await change(
          receipt6 + "/count",
          counter,
          task6.rowVersion,
          {
            lineId: task6.lines[0].id,
            stage: "conteo",
            quantity: "98",
            damaged: "0",
          },
        );
        expect(count6.statusCode, count6.body).toBe(200);
        const confirm6 = await change(receivePath + "/confirm", receiver, 2, {
          ...body,
          storageLocationId: await location("TOS-1", "almacenaje", 120),
          receivedSeal: "PRECINTO-OBSERVADO",
        });
        expect(confirm6.statusCode, confirm6.body).toBe(200);
        expect(confirm6.json()).toMatchObject({
          receivedSeal: "PRECINTO-OBSERVADO",
          codecoReference: codeco.reference,
          coarri: {
            reference: notice,
            voyage: "V2",
            container: equipment.number,
            seal: equipment.seal,
            sealMismatch: true,
          },
        });
        await jobs.drain(200);
        expect(
          (await transferView(gate, "tos/transfer-orders")).transfers[0],
        ).toMatchObject({
          status: "con_discrepancia",
          difference: "-2.0000",
          observed: "PRECINTO-OBSERVADO",
          responsible: "por_determinar",
          custody: false,
        });
        const custody6 = async () =>
          (
            await admin.query(
              "select k.status from agd.custody_records k join agd.inbound_lines l on l.id=k.inbound_line_id where l.inbound_order_id=$1",
              [receiving6],
            )
          ).rows[0].status;
        expect(await custody6()).toBe("en_proceso");
        const act6 = (await get(receivePath + "/reception", receiver)).json()
          .act;
        const sign6 = await change(
          receivePath + "/signed-act",
          receiver,
          act6.rowVersion,
          {
            versionId: (await evidence("AGD-AGD-DOC-INF-006", "FIRMA-TOS"))
              .version,
          },
          "PATCH",
        );
        expect(sign6.statusCode, sign6.body).toBe(200);
        await jobs.drain(200);
        expect((await transferView(receiver)).transfers[0].custody).toBe(true);
        expect(await custody6()).toBe("en_custodia");
        await admin.query(
          "insert into ops.outbox_events(id,name,version,organization_id,aggregate_type,aggregate_id,payload,created_at) select uuidv7(),name,version,organization_id,aggregate_type,aggregate_id,payload,clock_timestamp() from ops.outbox_events where aggregate_id in ($1,$2) and name in ('tos.transfer.departed','agd.reception.confirmed','agd.reception.signed')",
          [transfer6.id, act6.id],
        );
        await jobs.drain(200);
        expect(
          (
            await admin.query(
              "select id from tos.transfer_discrepancies where transfer_id=$1",
              [transfer6.id],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await admin.query(
              "select id from ops.outbox_events where aggregate_id=$1 and name='tos.transfer.reconciled'",
              [transfer6.id],
            )
          ).rowCount,
        ).toBe(1);
        expect((await snapshot()).occupied).toBe(0);
        const desk = async (session: Session) => {
          const response = await get("/v1/tos/gate", session);
          expect(response.statusCode, response.body).toBe(200);
          return response.json().events as Record<string, string>[];
        };
        expect(
          (await desk(gate)).filter((x) => x.status === "rechazo"),
        ).toHaveLength(7);
        expect((await agenda(haulier)).bookings[0].status).toBe("atendida");
        const otherCarrierId = await id(
          "insert into core.organizations(legal_name,trade_name,tax_id,kind,status) values('Otro flete','Otro flete','J-11602398-4','transportista','verificada') returning id",
        );
        await actor("otro.viajes", "transportista", otherCarrierId, null);
        const stranger6 = await login("otro.viajes");
        expect((await agenda(stranger6)).bookings).toHaveLength(0);
        await erp(
          "tos/gate-appointments",
          stranger6,
          { ...booking, assignmentId: delivery.id },
          404,
        );
        await admin.query(
          "update tos.gate_windows set period=tstzrange(now()-interval '2 hours',now()-interval '1 hour') where id=$1",
          [window6.id],
        );
        const freshWindow = await erp("tos/gate-windows", planner, {
          from: hour(-0.5),
          until: hour(1),
          capacity: 2,
        });
        const deliveryTicket = await erp("tos/gate-appointments", planner, {
          ...booking,
          assignmentId: delivery.id,
          windowId: freshWindow.id,
        });
        await erp("tos/gate/in", gate, {
          ...truck,
          appointmentId: deliveryTicket.id,
        });
        await erp("tos/weighings", gate, {
          ...weight,
          appointmentId: deliveryTicket.id,
        });
        await erp("tos/eir-records", gate, {
          appointmentId: deliveryTicket.id,
          seal: "TR1",
          condition: "danado",
          damages: "Puerta abollada",
          representative: booking.driver,
        });
        const deliveredContainer = await erp("tos/gate/out", gate, {
          ...truck,
          appointmentId: deliveryTicket.id,
          seal: "TR1",
        });
        const [gateIn] = await mail(haulier, "CODECO");
        expect(gateIn).toMatchObject({
          title: expect.stringContaining("Entrada de"),
          body: expect.stringContaining("BGM+34+"),
        });
        expect(
          (await desk(gate)).find((x) => x.id === deliveredContainer.id),
        ).toMatchObject({
          messageId: gateIn.id,
          codecoReference: gateIn.reference,
        });
        expect((await snapshot()).occupied).toBe(2);
        expect((await agenda(haulier)).records[0].status).toBe("danado");

        const reloaded = (await snapshot()).visits[0];
        await erp("tos/container-visits/" + reloaded.id + "/place", handler, {
          slotId: slots[1].id,
        });
        const assignment = await erp("tos/gate-assignments", planner, {
          visitId: reloaded.id,
          carrierId,
        });
        const pickup2 = await erp("tos/gate-appointments", haulier, {
          ...booking,
          assignmentId: assignment.id,
          windowId: freshWindow.id,
        });
        const draftIntake = await erp("agd/terminal-intakes", receiver, {
          terminalId: port,
          contractId: contract,
          expectedAt: hour(1),
          number: reloaded.title,
        });
        const transfer2 = await erp("tos/transfer-orders", gate, {
          intakeId: draftIntake.id,
          visitId: reloaded.id,
          packages: "4",
        });
        const depart2 = "tos/transfer-orders/" + transfer2.id + "/depart";
        await erp(depart2, gate, {}, 422);
        await erp("tos/gate/in", gate, { ...truck, appointmentId: pickup2.id });
        await erp("tos/weighings", gate, {
          ...weight,
          appointmentId: pickup2.id,
        });
        await erp("tos/eir-records", gate, {
          appointmentId: pickup2.id,
          seal: "TR1",
          condition: "bueno",
          damages: "",
          representative: booking.driver,
        });
        await erp("tos/gate/out", gate, {
          ...truck,
          appointmentId: pickup2.id,
          seal: "TR1",
        });
        await erp(depart2, gate);
        await jobs.drain(200);
        const draftRow = await admin.query(
          "select o.* from agd.inbound_orders o join agd.transfer_intakes i on i.inbound_order_id=o.id where i.id=$1",
          [draftIntake.id],
        );
        expect(draftRow.rows[0]).toMatchObject({
          status: "borrador",
          contract_id: contract,
        });
        const draftPath = "/v1/agd/inbound-orders/" + draftRow.rows[0].id;
        const authorized6 = await change(
          draftPath + "/authorize",
          operations,
          1,
          {},
        );
        expect(authorized6.statusCode, authorized6.body).toBe(200);
        const arrived7 = await change(
          draftPath + "/arrive",
          receiver,
          2,
          arrival,
        );
        expect(arrived7.statusCode, arrived7.body).toBe(200);
        const url7 = "/v1/wms/receipts/" + arrived7.json().receiptId;
        const task7 = (await get(url7, counter)).json();
        await change(url7 + "/count", counter, task7.rowVersion, {
          lineId: task7.lines[0].id,
          stage: "conteo",
          quantity: "4",
          damaged: "0",
        });
        const check7 = {
          ...body,
          storageLocationId: await location("TOS-2", "almacenaje", 10),
        };
        expect(
          (await change(draftPath + "/confirm", receiver, 3, check7)).json()
            .code,
        ).toBe("SEAL_REQUIRED");
        const confirmed7 = await change(draftPath + "/confirm", receiver, 3, {
          ...check7,
          receivedSeal: outgoing === 1 ? "OTRO" : "TR1",
        });
        expect(confirmed7.statusCode, confirmed7.body).toBe(200);
        await jobs.drain(200);
        expect((await transferView(receiver)).transfers[0]).toMatchObject({
          status: outgoing === 1 ? "con_discrepancia" : "conciliada",
          difference: outgoing === 1 ? "0.0000" : null,
          observed: outgoing === 1 ? "OTRO" : "TR1",
          custody: false,
        });
      }
      {
        // Buzón del depositante: recepción, despacho, embarque y factura salen solos de los hechos del almacén.
        const inbox = async (session: Session, type: string) => {
          const page = await get("/v1/messages?type=" + type, session);
          expect(page.statusCode, page.body).toBe(200);
          const [first] = page.json().items;
          expect(first, type).toBeDefined();
          const detail = await get("/v1/messages/" + first.id, session);
          expect(detail.json().receipt).toContain("AK5*A~");
          return detail.json();
        };
        await jobs.drain(200);
        expect((await inbox(depositor, "944")).body).toMatch(
          /W07\*\d+\*PL\*\*LT\*/,
        );
        expect((await inbox(depositor, "945")).body).toContain("W12*CC*");
        expect((await inbox(depositor, "856")).body).toContain("HL*1**S*1~");
        expect((await inbox(depositor, "810")).body).toMatch(/TDS\*\d+~/);
        const stockPath = "agd/contracts/" + contract + "/inventory-messages";
        const stock = await erp(stockPath, depositor);
        expect((await erp(stockPath, operations)).id).toBe(stock.id);
        expect((await inbox(depositor, "846")).body).toContain("QTY*17*");
        await erp(stockPath, agent, {}, 403);

        const contractCode = (
          await admin.query(
            "select code from agd.deposit_contracts where id=$1",
            [contract],
          )
        ).rows[0].code as string;
        const envelope = {
          reference: "0000000000000A01",
          from: "J-11602398-1",
          to: "J-11602398-0",
          at: "202612221000",
          replaces: false,
        };
        const arrival943 = new Date(Date.now() + 86_400_000)
          .toISOString()
          .slice(0, 10)
          .replaceAll("-", "");
        const incoming = x12(envelope, "943", [
          ["W06", "N", "TRASLADO-1"],
          ["N1", "SF", "Planta del depositante"],
          ["N9", "CT", contractCode],
          ["G62", "17", arrival943, "8", "0900"],
          ["W04", 5, "PL"],
          ["G69", "Pallets anunciados por archivo"],
          ["N9", "BM", "BL-943"],
        ]);
        const created = await erp("agd/inbound-files", depositor, {
          message: incoming,
        });
        const announced = (
          await get("/v1/agd/inbound-orders/" + created.id, depositor)
        ).json();
        expect(announced).toMatchObject({
          status: "borrador",
          origin: "Planta del depositante",
          lines: [{ quantity: "5.0000", uom: "PAL", blReference: "BL-943" }],
        });
        await erp("agd/inbound-files", depositor, { message: incoming }, 422);
        await erp(
          "agd/inbound-files",
          depositor,
          { message: incoming.replace("SE*9", "SE*8") },
          422,
        );
        const custodyCode = (
          await admin.query(
            "select code from agd.custody_records where id=$1",
            [lot.id],
          )
        ).rows[0].code as string;
        const outgoingFile = (order: string, custody: string) =>
          x12(envelope, "940", [
            ["W05", "N", order],
            ["N9", "CT", contractCode],
            ["LX", 1],
            ["W01", 1, "PL", "", "LT", custody],
          ]);
        const authority = await evidence(
          "AGD-AGD-DOC-INF-015",
          "RETIRO-940",
          buyer,
        );
        const ordered = (message: string, expected = 201) =>
          erp(
            "agd/release-files",
            depositor,
            {
              message,
              receiverLogin: releaseBody.receiverLogin,
              receiverId: releaseBody.receiverId,
              versionId: authority.version,
            },
            expected,
          );
        await ordered(outgoingFile("DESPACHO-0", "NO-EXISTE"), 422);
        const shipped = await ordered(outgoingFile("DESPACHO-1", custodyCode));
        await ordered(outgoingFile("DESPACHO-1", custodyCode), 422);
        expect(
          (
            await admin.query(
              "select count(*)::int as n from agd.release_lines where release_order_id=$1 and quantity=1",
              [shipped.id],
            )
          ).rows[0].n,
        ).toBe(1);
        expect((await inbox(operations, "940")).title).toContain("DESPACHO-1");

        // XML de aduana: lo que se exporta se puede volver a importar.
        const exported = async (route: string, session: Session) => {
          const file = await get("/v1/customs/" + route + "/xml", session);
          expect(file.statusCode, file.body).toBe(200);
          return file.json().body as string;
        };
        const filed = await exported("manifests/" + manifestId, carrier);
        expect(filed).toContain("<Awmds>");
        const houses = await exported(
          "manifest-bills/" + masterId,
          consolidator,
        );
        expect(houses).toContain("HBL-A");
        const declared = await id(
          "select id from customs.declarations where kind='DUA' and registry_number is not null order by id limit 1",
        );
        const sad = await exported("declarations/" + declared, coordinator);
        expect(sad).toContain("<Commodity_code>12345678</Commodity_code>");
        if (!workflowDemo) {
          const copy = await command("manifests/import", carrier, {
            message: filed,
            reference: "MAN-XML",
          });
          expect(await exported("manifests/" + copy, carrier)).toContain(
            "MSKU1234565",
          );
          await command(
            "manifests/import",
            carrier,
            { message: "<Awmds>", reference: "MAN-MAL" },
            422,
          );
        }
        // Levante: cada pase de salida avisa a la terminal que espera la carga.
        const terminal6 = await id(
          "select organization_id as id from tos.terminals limit 1",
        );
        const pass6 = (
          await admin.query<{ caseId: string; org: string; manifest: string }>(
            `select p.case_id as "caseId",p.organization_id as org,h.manifest_id as manifest from customs.exit_passes p
             join customs.duty_state s on s.declaration_id=p.declaration_id and s.settled
             join customs.bills_of_lading b on b.id=p.bl_id join customs.manifest_bills h on h.number=b.number order by p.id limit 1`,
          )
        ).rows[0]!;
        // Aquel manifiesto se llenó antes de que existiera la terminal: se le asigna sin pasar por sus reglas.
        await admin.query("set session_replication_role=replica");
        await admin.query(
          "update customs.manifests set counterparty_org_id=$1 where id=$2",
          [terminal6, pass6.manifest],
        );
        await admin.query("set session_replication_role=origin");
        await worker.run({ mode: "worker" }, () =>
          new Outbox(worker).emit({
            organizationId: pass6.org,
            name: "customs.exit.issued",
            version: 1,
            aggregateId: pass6.caseId,
            aggregateType: "customs_case",
            payload: { id: pass6.caseId },
          }),
        );
        await jobs.drain(200);
        const release6 = await get(
          "/v1/messages?type=CUSRES",
          await login("puerta.tos"),
        );
        // La demostración conserva vigente un segundo pase de salida.
        const notice6 = {
          title: expect.stringContaining("Levante del conocimiento"),
        };
        expect(release6.json().items).toMatchObject(
          workflowDemo ? [notice6, notice6] : [notice6],
        );
      }
      await runRegimes({
        demo: !!workflowDemo,
        admin,
        buyer,
        buyerId,
        agentOrg,
        authorization,
        warehouse,
        draft,
        small,
        manifestDraft,
        billBase,
        cini,
        dates,
        users: {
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
          supervisor: supervisorOut,
          dispatch: dispatchUser,
          guard,
          planner: await login("plan.tos"),
        },
        id,
        location,
        evidence,
        get,
        change,
        command,
        salida,
        scanReserved,
        payBulletin,
        decidePayment: (payment) => decidePayment(payment),
        remind: () =>
          worker.run({ mode: "worker" }, () =>
            new CustomsJobs(worker, new Outbox(worker)).remind(),
          ),
      });
      // Las DUA sin tributos dejan liquidaciones sin renglones: la vista fiscal debe seguir abriendo.
      expect(
        (await fiscalRead()).runs.some(
          (run: { lines: unknown[] }) => run.lines.length === 0,
        ),
      ).toBe(true);
      if (workflowDemo) {
        // Keep a successful delivery alongside the reversal required by the integration test.
        const localCustody = lots.find(
          (item: { id: string }) => item.id !== lot.id,
        ).id;
        const completed = await salida("release-orders", operations, {
          ...releaseBody,
          lines: [{ custodyId: localCustody, quantity: "1" }],
        });
        const finalRoute = "release-orders/" + completed.id + "/";
        expect(completed.status).toBe("elegible");
        await salida(finalRoute + "authorize", supervisorOut);
        await scanReserved(completed.id);
        await salida(finalRoute + "prepare", dispatchUser, {
          ...truck,
          driver: "Conductor de demostración",
          weight: "10",
        });
        await salida(finalRoute + "deliver", dispatchUser, {
          receiverId: releaseBody.receiverId,
        });
        const {
          rows: [pass],
        } = await admin.query(
          "select id from agd.gate_passes where release_order_id=$1",
          [completed.id],
        );
        expect((await crossGate(pass.id, truck)).status).toBe("salido");
        // A second delivery is still inside the site, waiting for the CINI and the Resguardo.
        const pending = await salida("release-orders", operations, {
          ...releaseBody,
          lines: [{ custodyId: localCustody, quantity: "1" }],
        });
        const pendingRoute = "release-orders/" + pending.id + "/";
        expect(pending.status).toBe("elegible");
        await salida(pendingRoute + "authorize", supervisorOut);
        await scanReserved(pending.id);
        await salida(pendingRoute + "prepare", dispatchUser, {
          ...truck,
          plate: "CD456",
          driver: "Conductor en espera de salida",
          weight: "10",
        });
        await salida(pendingRoute + "deliver", dispatchUser, {
          receiverId: releaseBody.receiverId,
        });
        const pendingPicking = await salida("release-orders", operations, {
          ...releaseBody,
          lines: [{ custodyId: localCustody, quantity: "1" }],
        });
        const pickingRoute = "release-orders/" + pendingPicking.id + "/";
        expect(pendingPicking.status).toBe("elegible");
        await salida(pickingRoute + "authorize", supervisorOut);
        // With the holds lifted, legal approves the customs case again.
        await command(path + "approve", legal, {});
        expect((await readOperations()).status).toBe("aprobado");
        // Un segundo manifiesto en camino deja trabajo pendiente a cada actor.
        const next = await command("manifests", carrier, {
          ...manifestDraft,
          reference: "MAN-02",
          voyage: "V2",
          eta: inDays(6),
          packages: "80",
          weight: "8000",
        });
        await command("manifests/" + next + "/bills", carrier, {
          ...billBase,
          number: "MBL-2",
          consignee: "Consolidador de prueba",
          taxId: "J-88300283-4",
          packages: "80",
          weight: "8000",
          consolidatorId: consolidatorOrg,
        });
        await command("manifests/" + next + "/transmit", carrier, {});
        // Una DUA en canal rojo queda esperando al reconocedor.
        await importCargo("ROJO");
        // Otra ya tiene acta no conforme y espera que Jurídico decida las multas.
        await makeRule("unidad_tributaria", "fijo", taxUnit);
        const fined = await importCargo("MULTA");
        await confront(fined.channel.id);
        await command("selectivity/" + fined.channel.id + "/inspector", risk, {
          userId: idle.id,
        });
        await command("selectivity/" + fined.channel.id + "/act", inspector2, {
          ...recognized(fined.lines, { fob: "11000" }),
          findings: "Valor declarado inferior al de la factura verificada",
        });
        // Un boletín espera pago y otro espera que se confirme contra CODA.
        await importCargo("PAGO", small, "US");
        const paid = await importCargo("CODA", small, "US");
        await payBulletin((await paid.read()).bulletins[0]);
        // Dos camiones con carga bajo control aduanero: uno espera al CINI y otro quedó retenido con un bulto de más.
        const loaded: string[] = [];
        for (const plate of ["EF789", "GH012"]) {
          const next = await salida("release-orders", operations, releaseBody);
          expect(next.status).toBe("elegible");
          const root = "release-orders/" + next.id + "/";
          await salida(root + "authorize", supervisorOut);
          await scanReserved(next.id);
          await salida(root + "prepare", dispatchUser, {
            ...truck,
            plate,
            driver: "Conductor de demostración",
            weight: "10",
          });
          await salida(root + "deliver", dispatchUser, {
            receiverId: releaseBody.receiverId,
            seal: "PR-" + plate,
          });
          loaded.push(
            await id(
              "select id from agd.gate_passes where release_order_id=$1",
              [next.id],
            ),
          );
        }
        const heldPass = "gate-passes/" + loaded[1] + "/";
        await salida(heldPass + "inspection", guard, cini);
        const heldTruck = { ...truck, plate: "GH012", seal: "PR-GH012" };
        expect(
          (
            await salida(heldPass + "control", guard, {
              ...heldTruck,
              packages: 2,
            })
          ).status,
        ).toBe("retenido");
        await completeWorkflowDemo(admin, workflowDemo.files);
      } else {
        const splitLocation = await location("SPLIT-01", "almacenaje", 2);
        const grouped = await id(
          `
          with unit as (
            insert into wms.handling_units(organization_id,counterparty_org_id,lpn,lot_id,quantity,
              gross_weight_kg,stock_status,location_id,created_by)
            select $1,$2,'HU-SPLIT-FIXTURE',lot_id,3,30,'disponible',$3,$4
            from wms.handling_units where id=$5 returning id,lot_id
          )
          insert into wms.stock_moves(organization_id,counterparty_org_id,handling_unit_id,lot_id,
            kind,delta,to_location_id,to_status,source_type,source_id,performed_by,created_by,performed_at)
          select $1,$2,id,lot_id,'entrada',3,$3,'disponible','fixture',id,$4,$4,'2020-01-01T00:00:00Z' from unit
          returning handling_unit_id as id
          `,
          [org, buyer, splitLocation, counterId, held.id],
        );
        const splitPath = "/v1/wms/handling-units/" + grouped + "/split";
        expect(
          (await change(splitPath, counter, 1, { quantity: "1" })).statusCode,
        ).toBe(422);
        expect(
          (await change(splitPath, otherSite, 1, { quantity: "1" })).statusCode,
        ).toBe(404);
        const body = {
          quantity: "1",
          weights: { remainingKg: "20", splitKg: "10" },
        };
        const splitAttempts = await Promise.all([
          change(splitPath, counter, 1, body),
          change(splitPath, counter, 1, body),
        ]);
        expect(
          splitAttempts.map((response) => response.statusCode).sort(),
        ).toEqual([200, 409]);
        const divided = splitAttempts
          .find((response) => response.statusCode === 200)!
          .json();
        expect(divided).toMatchObject({
          original: {
            id: grouped,
            lot: expect.any(String),
            quantity: "2.0000",
            location: "SPLIT-01",
          },
          child: {
            lot: expect.any(String),
            quantity: "1.0000",
            location: "SPLIT-01",
          },
        });
        expect(divided.child.lot).toBe(divided.original.lot);
        expect(divided.child.lpn).not.toBe(divided.original.lpn);
        expect(
          (
            await change(splitPath, counter, divided.original.rowVersion, {
              quantity: "1",
              weights: { remainingKg: "10", splitKg: "10" },
            })
          ).json().code,
        ).toBe("LOCATION_CAPACITY_EXCEEDED");
        const splitMoves = await get(
          "/v1/wms/kardex?lpn=" + divided.child.lpn,
          counter,
        );
        expect(splitMoves.json().items).toMatchObject([
          { kind: "division", delta: "1.0000", balance: "1.0000" },
        ]);
        const filtered = await get(
          "/v1/wms/kardex?from=2021-01-01&lpn=" + divided.original.lpn,
          counter,
        );
        expect(filtered.json().items).toMatchObject([
          { kind: "division", delta: "-1.0000", balance: "2.0000" },
        ]);
        const ssccPath = "/v1/wms/handling-units/" + divided.child.id + "/sscc";
        const sscc = "000000000000000017";
        expect(
          (
            await change(ssccPath, counter, divided.child.rowVersion, {
              sscc: "000000000000000018",
            })
          ).statusCode,
        ).toBe(400);
        const label = await change(
          ssccPath,
          counter,
          divided.child.rowVersion,
          { sscc: "]C100" + sscc },
        );
        expect(label.statusCode, label.body).toBe(200);
        expect(label.json()).toMatchObject({ sscc, lpn: divided.child.lpn });
        const search = "/v1/wms/handling-units?sscc=" + sscc;
        expect((await get(search, counter)).json().items).toMatchObject([
          { id: divided.child.id },
        ]);
        expect((await get(search, otherSite)).json().items).toEqual([]);
        expect(
          (
            await change(
              "/v1/wms/handling-units/" + grouped + "/sscc",
              counter,
              divided.original.rowVersion,
              { sscc },
            )
          ).statusCode,
        ).toBe(409);
        {
          await actor("conteos.wms", "wms_supervisor");
          const countManager = await login("conteos.wms", true);
          const open = await erp("wms/count-sessions", countManager, {
            warehouseId: warehouse,
            locationId: splitLocation,
          });
          expect(open).toMatchObject({
            status: "abierta",
            total: 2,
            pending: 2,
          });
          const countUrl = "/v1/wms/count-sessions/" + open.id;
          expect((await get(countUrl, otherSite)).statusCode).toBe(404);
          const blind = (await get(countUrl, counter)).json();
          expect(blind.lines).toMatchObject([
            { expected: null, first: null, second: null, difference: null },
            { expected: null, first: null, second: null, difference: null },
          ]);
          const groupedLine = open.lines.find(
            (line: { lpn: string }) => line.lpn === divided.original.lpn,
          );
          const childLine = open.lines.find(
            (line: { lpn: string }) => line.lpn === divided.child.lpn,
          );
          const linePath = (line: { id: string }) =>
            "/v1/wms/count-lines/" + line.id + "/register";
          const reading = await change(
            linePath(groupedLine),
            counter,
            open.rowVersion,
            { stage: "conteo", quantity: "1" },
          );
          expect(reading.statusCode, reading.body).toBe(200);
          const first = reading.json();
          expect(first.status).toBe("en_reconteo");
          expect(
            (
              await change(linePath(groupedLine), counter, first.rowVersion, {
                stage: "reconteo",
                quantity: "1",
              })
            ).statusCode,
          ).toBe(422);
          expect(
            (
              await change(linePath(childLine), counter, open.rowVersion, {
                stage: "conteo",
                quantity: "1",
              })
            ).statusCode,
          ).toBe(409);
          const second = await change(
            linePath(groupedLine),
            recount,
            first.rowVersion,
            { stage: "reconteo", quantity: "1" },
          );
          expect(second.statusCode, second.body).toBe(200);
          const fourth = await change(
            linePath(childLine),
            counter,
            second.json().rowVersion,
            { stage: "conteo", quantity: "1" },
          );
          expect(fourth.statusCode, fourth.body).toBe(200);
          const closed = await change(
            countUrl + "/close",
            countManager,
            fourth.json().rowVersion,
            {},
          );
          expect(closed.statusCode, closed.body).toBe(200);
          expect(closed.json()).toMatchObject({
            status: "cerrada",
            lines: expect.arrayContaining([
              expect.objectContaining({
                id: groupedLine.id,
                expected: "2.0000",
                first: "1.0000",
                second: "1.0000",
                difference: "-1.0000",
                stale: false,
              }),
              expect.objectContaining({
                id: childLine.id,
                expected: "1.0000",
                difference: "0.0000",
              }),
            ]),
          });
          const unchanged = await get(
            "/v1/wms/handling-units?lpn=" + divided.original.lpn,
            counter,
          );
          expect(unchanged.json().items[0].quantity).toBe("2.0000");
          await admin.query(
            `
            update agd.custody_records set adjusted_qty=adjusted_qty+3
            where lot_id=(select lot_id from wms.handling_units where id=$1)
          `,
            [grouped],
          );
          const paper = await evidence(
            "AGD-WMS-DOC-INF-012",
            "ACTA-AJUSTE-WMS",
          );
          const adjustment = await erp("wms/adjustments", countManager, {
            countLineId: groupedLine.id,
            versionId: paper.version,
            cause: "merma",
          });
          expect(adjustment).toMatchObject({
            status: "solicitado",
            delta: "-1.0000",
          });
          const approvalPath =
            "/v1/wms/adjustments/" + adjustment.id + "/approve";
          expect(
            (await change(approvalPath, otherSite, adjustment.rowVersion, {}))
              .statusCode,
          ).toBe(403);
          const approved = await change(
            approvalPath,
            supervisorOut,
            adjustment.rowVersion,
            { grossWeightKg: "10" },
          );
          expect(approved.statusCode, approved.body).toBe(200);
          expect(approved.json().status).toBe("aprobado");
          const after = await get(
            "/v1/wms/kardex?lpn=" + divided.original.lpn,
            counter,
          );
          expect(after.json().items[0]).toMatchObject({
            kind: "ajuste",
            delta: "-1.0000",
            balance: "1.0000",
          });
          const totalsAfter = await admin.query(
            `
            select (k.received_qty+k.adjusted_qty-k.released_qty)::text custody,
              (select sum(quantity)::text from wms.handling_units where lot_id=k.lot_id) stock
            from agd.custody_records k join wms.handling_units h on h.lot_id=k.lot_id where h.id=$1
          `,
            [grouped],
          );
          expect(totalsAfter.rows[0].custody).toBe(totalsAfter.rows[0].stock);
        }
      }
    } finally {
      await app.close();
      await worker.onApplicationShutdown();
      await admin.end();
      await new Promise<void>((resolve) => scanner.close(() => resolve()));
      if ("close" in fixture) await fixture.close();
      if (!workflowDemo) await rm(root, { recursive: true, force: true });
    }
  },
  deliveryLoad ? 240_000 : 120_000,
);
