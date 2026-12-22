import { Client } from "pg";
import { expect, it } from "vitest";
import {
  cart,
  order,
  rfqDetail,
  receivedRfq,
} from "@repo/contracts/market/purchasing";
import { createApp } from "../../src/create-app.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import { createTestDatabase, testConfig } from "../setup/database.js";
import {
  origin,
  post,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";

it("convierte una cotización y tarifas revalidadas en un solo pedido de 1.215 con tres subpedidos privados", async () => {
  const fixture = await createTestDatabase();
  const app = await createApp(testConfig(fixture.appUrl));
  const db = new Client({ connectionString: fixture.adminUrl });
  try {
    await db.connect();
    const digest = await createPasswordHash(strongPassword);
    async function company(
      login: string,
      kind: string,
      role: string,
      rif: string,
      existingOrg?: string,
    ) {
      const org =
        existingOrg ??
        (
          await db.query(
            `insert into core.organizations(legal_name,trade_name,tax_id,kind,status)
        values($1,$1,$2,$3,'verificada') returning id`,
            [login, rif, kind],
          )
        ).rows[0].id;
      await db.query(
        `with actor as (insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id)
        insert into core.memberships(user_id,organization_id,role_id)
        select u.id,$3,r.id from actor u cross join core.roles r where r.code=$4`,
        [login, digest, org, role],
      );
      const response = await post(app, "login", {
        login,
        password: strongPassword,
      });
      expect(response.statusCode, response.body).toBe(200);
      return { org, headers: sessionFrom(response), login };
    }
    const buyer = await company(
      "comprador.demo",
      "cliente",
      "comprador",
      "J-10010010-0",
    );
    const peer = await company(
      "otra.persona",
      "cliente",
      "comprador",
      "J-10010010-0",
      buyer.org,
    );
    const agd = await company(
      "deposito.demo",
      "agd",
      "vendedor",
      "J-10010011-0",
    );
    const terminal = await company(
      "terminal.demo",
      "terminal",
      "vendedor",
      "J-10010012-0",
    );
    const carrier = await company(
      "transporte.demo",
      "transportista",
      "vendedor",
      "J-10010013-0",
    );
    type Actor = typeof buyer;
    function get(path: string, actor?: Actor) {
      return app.inject({ url: "/v1/market/" + path, headers: actor?.headers });
    }
    function send(
      method: "POST" | "PUT" | "DELETE",
      path: string,
      actor: Actor,
      payload?: object,
      version?: number,
      key?: string,
    ) {
      return app.inject({
        method,
        url: "/v1/market/" + path,
        headers: {
          ...actor.headers,
          origin,
          ...(version === undefined ? {} : { "if-match": `"${version}"` }),
          ...(key ? { "idempotency-key": key } : {}),
        },
        payload,
      });
    }
    async function profile(actor: Actor, slug: string) {
      const result = await send("POST", "seller-profile", actor, {
        slug,
        headline: actor.login,
        description: "Prestador verificado de la prueba.",
        coverage: ["Caracas"],
      });
      expect(result.statusCode, result.body).toBe(201);
    }
    await profile(agd, "deposito-demo");
    await profile(terminal, "terminal-demo");
    await profile(carrier, "transporte-demo");
    const catalog = (await get("categories")).json();
    async function tariff(
      actor: Actor,
      slug: string,
      category: string,
      amount: string,
      chargeBasis: string,
      currency = "USD",
    ) {
      const result = await send("POST", "listings", actor, {
        title: slug,
        slug,
        description: "Servicio de prueba con una tarifa verificada.",
        categoryId: catalog.find(
          (item: { slug: string }) => item.slug === category,
        ).id,
        mode: "tarifa",
        uomCode: "PAL",
        tariff: { currency, amount, chargeBasis, validFrom: "2020-01-01" },
      });
      expect(result.statusCode, result.body).toBe(201);
      const saved = result.json();
      await db.query(
        "update market.listings set status='publicada',is_public=true where id=$1",
        [saved.id],
      );
      await db.query(
        "update market.catalog_items set is_public=true where id=(select catalog_item_id from market.listings where id=$1)",
        [saved.id],
      );
      await db.query(
        "update market.catalog_variants set is_public=true where catalog_item_id=(select catalog_item_id from market.listings where id=$1)",
        [saved.id],
      );
      for (const table of ["listing_categories", "price_lists", "offers"])
        await db.query(
          `update market.${table} set is_public=true where listing_id=$1`,
          [saved.id],
        );
      return saved.id as string;
    }
    const storage = await tariff(
      agd,
      "almacenaje-demo",
      "almacenaje",
      "0.80",
      "unidad_dia",
    );
    const handling = await tariff(
      agd,
      "maniobra-demo",
      "operaciones-de-almacen",
      "145",
      "servicio",
    );
    await tariff(
      terminal,
      "terminal-servicio",
      "servicios-de-terminal",
      "605",
      "servicio",
    );
    const localListing = await tariff(
      terminal,
      "terminal-local",
      "servicios-de-terminal",
      "100",
      "servicio",
      "VES",
    );

    const termDate = new Date(Date.now() + 14 * 86400000);
    const slots = await send(
      "PUT",
      `listings/${storage}/availability`,
      agd,
      {
        slots: [
          {
            start: termDate.toISOString(),
            end: new Date(termDate.getTime() + 3600000).toISOString(),
            capacity: "100",
          },
        ],
      },
      1,
    );
    expect(slots.statusCode, slots.body).toBe(200);
    const slotId = slots.json()[0].id;
    const request = await send("POST", "rfqs", buyer, {
      subject: "Transporte de pallets",
      requirements: "Retiro de 100 pallets en Caracas.",
      respondBy: new Date(Date.now() + 86400000).toISOString(),
      sellers: ["transporte-demo", "terminal-demo"],
    });
    expect(request.statusCode, request.body).toBe(201);
    const requested = rfqDetail.parse(request.json());
    expect(requested.invitations).toHaveLength(2);
    const carrierInvitation = requested.invitations.find(
      (item) => item.supplier === carrier.login,
    )!;
    const terminalInvitation = requested.invitations.find(
      (item) => item.supplier === terminal.login,
    )!;
    expect((await get("rfq-invitations", carrier)).json().items).toHaveLength(
      1,
    );
    expect(
      (await get(`rfq-invitations/${terminalInvitation.id}`, carrier))
        .statusCode,
    ).toBe(404);
    expect((await get(`rfqs/${requested.id}`, carrier)).statusCode).toBe(403);
    const draft = {
      currency: "USD",
      validUntil: new Date(Date.now() + 172800000).toISOString(),
      terms: "Incluye la maniobra y el traslado.",
      lines: [
        {
          description: "Transporte y traslado",
          chargeBasis: "servicio",
          quantity: "1",
          unitPrice: "225",
        },
      ],
    };
    const issued = await send(
      "POST",
      `rfq-invitations/${carrierInvitation.id}/quotations`,
      carrier,
      draft,
      1,
    );
    expect(issued.statusCode, issued.body).toBe(201);
    const firstVersion = receivedRfq.parse(issued.json()).quotations[0]!;
    const revised = await send(
      "POST",
      `rfq-invitations/${carrierInvitation.id}/quotations`,
      carrier,
      { ...draft, lines: [{ ...draft.lines[0], unitPrice: "220" }] },
      2,
    );
    expect(revised.statusCode, revised.body).toBe(201);
    const secondVersion = receivedRfq.parse(revised.json()).quotations[0]!;
    expect(secondVersion.version).toBe(2);
    const old = await send(
      "POST",
      `quotations/${firstVersion.id}/accept`,
      buyer,
      undefined,
      1,
    );
    expect(old.statusCode, old.body).toBe(409);
    const accepted = await send(
      "POST",
      `quotations/${secondVersion.id}/accept`,
      buyer,
      undefined,
      1,
    );
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(rfqDetail.parse(accepted.json()).status).toBe("adjudicada");
    expect(
      (
        await send(
          "POST",
          `rfq-invitations/${carrierInvitation.id}/quotations`,
          carrier,
          draft,
          3,
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (await get(`rfq-invitations/${terminalInvitation.id}`, terminal)).json()
        .quotations,
    ).toEqual([]);
    for (let index = 0; index < 2; index++) {
      const added = await send("POST", "cart/items", buyer, {
        source: "quotation",
        quotationId: secondVersion.id,
      });
      expect(added.statusCode, added.body).toBe(201);
      expect(cart.parse(added.json()).items).toHaveLength(1);
    }
    async function add(
      slug: string,
      quantity = "1",
      days?: number,
      slot?: string,
    ) {
      const service = await get("services/" + slug);
      expect(service.statusCode, service.body).toBe(200);
      const result = await send("POST", "cart/items", buyer, {
        source: "offer",
        listingSlug: slug,
        offerId: service.json().tariff.offerId,
        quantity,
        ...(days ? { days } : {}),
        ...(slot ? { slotId: slot } : {}),
      });
      expect(result.statusCode, result.body).toBe(201);
      return cart.parse(result.json());
    }
    await add("almacenaje-demo", "100", 3, slotId);
    await add("maniobra-demo");
    await add("terminal-servicio");
    await add("terminal-local");
    const carts = cart.array().parse((await get("cart", buyer)).json());
    expect(carts.map((row) => row.currency)).toEqual(["USD", "VES"]);
    expect((await get("cart", peer)).json()).toEqual([]);
    const usd = carts[0]!;
    expect(usd.total).toBe("1210.00");
    const changedOn = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Caracas",
    }).format(new Date());
    const draftRate = await send(
      "POST",
      `listings/${handling}/price-lists`,
      agd,
      {
        currency: "USD",
        amount: "150",
        validFrom: changedOn,
        chargeBasis: "servicio",
      },
      1,
    );
    expect(draftRate.statusCode, draftRate.body).toBe(201);
    const rateId = draftRate
      .json()
      .tariffs.find(
        (item: { status: string }) => item.status === "borrador",
      ).id;
    const activated = await send(
      "POST",
      `price-lists/${rateId}/activate`,
      agd,
      undefined,
      1,
    );
    expect(activated.statusCode, activated.body).toBe(200);
    const rejected = await send(
      "POST",
      "orders/confirm",
      buyer,
      { cartId: usd.id, rowVersion: usd.rowVersion },
      undefined,
      "demo-confirmar",
    );
    expect(rejected.statusCode, rejected.body).toBe(409);
    expect(rejected.json().code).toBe("PRICE_CHANGED");
    expect(rejected.json().priceChanges[0].previous.amount).toBe("145.000000");
    expect(rejected.json().priceChanges[0].current.amount).toBe("150.000000");
    expect((await get("orders", buyer)).json().items).toEqual([]);
    const update = rejected.json().priceChanges[0];
    const adjusted = await send(
      "PUT",
      `cart/items/${update.itemId}`,
      buyer,
      { offerId: update.current.offerId, quantity: "1" },
      usd.rowVersion,
    );
    expect(adjusted.statusCode, adjusted.body).toBe(200);
    const ready = cart.parse(adjusted.json());
    expect(ready.total).toBe("1215.00");
    const results = await Promise.all(
      [1, 2].map(() =>
        send(
          "POST",
          "orders/confirm",
          buyer,
          { cartId: ready.id, rowVersion: ready.rowVersion },
          undefined,
          "demo-confirmar",
        ),
      ),
    );
    for (const result of results)
      expect(result.statusCode, result.body).toBe(201);
    expect(results[0]!.json()).toEqual(results[1]!.json());
    const delivered = order.parse(results[0]!.json());
    expect(delivered.total).toBe("1215.00");
    expect(delivered.sellerOrders.map((row) => row.total).sort()).toEqual([
      "220.00",
      "390.00",
      "605.00",
    ]);
    const remaining = cart.array().parse((await get("cart", buyer)).json());
    expect(remaining.map((row) => row.currency)).toEqual(["VES"]);
    const replaced = await send(
      "POST",
      `listings/${localListing}/price-lists`,
      terminal,
      {
        currency: "USD",
        amount: "80",
        validFrom: changedOn,
        chargeBasis: "servicio",
      },
      1,
    );
    expect(replaced.statusCode, replaced.body).toBe(201);
    const dollarRate = replaced
      .json()
      .tariffs.find((item: { status: string }) => item.status === "borrador");
    const dollarActive = await send(
      "POST",
      `price-lists/${dollarRate.id}/activate`,
      terminal,
      undefined,
      1,
    );
    expect(dollarActive.statusCode, dollarActive.body).toBe(200);
    const ves = remaining[0]!;
    const otherCurrency = await send(
      "POST",
      "orders/confirm",
      buyer,
      {
        cartId: ves.id,
        rowVersion: ves.rowVersion,
      },
      undefined,
      "demo-otra-moneda",
    );
    expect(otherCurrency.statusCode, otherCurrency.body).toBe(409);
    expect(otherCurrency.json().priceChanges[0].current.currency).toBe("USD");
    const moved = await send(
      "PUT",
      `cart/items/${ves.items[0]!.id}`,
      buyer,
      {
        offerId: otherCurrency.json().priceChanges[0].current.offerId,
        quantity: "1",
      },
      ves.rowVersion,
    );
    expect(moved.statusCode, moved.body).toBe(200);
    expect(cart.parse(moved.json()).currency).toBe("USD");
    expect(
      cart
        .array()
        .parse((await get("cart", buyer)).json())
        .find((row) => row.id === ves.id)?.items,
    ).toEqual([]);
    const agdOrders = (await get("seller-orders", agd)).json().items;
    expect(agdOrders).toHaveLength(1);
    expect(agdOrders[0].total).toBe("390.00");
    expect(agdOrders[0]).not.toHaveProperty("orderId");
    expect((await get(`orders/${delivered.id}`, agd)).statusCode).toBe(404);
    expect(
      (await get(`seller-orders/${agdOrders[0].id}`, carrier)).statusCode,
    ).toBe(404);
    expect(
      (
        await send("POST", "cart/items", buyer, {
          source: "quotation",
          quotationId: secondVersion.id,
        })
      ).statusCode,
    ).toBe(409);
    const state = await db.query(
      "select committed::text from market.availability_slots where id=$1",
      [slotId],
    );
    expect(state.rows[0].committed).toBe("100.0000");
    const canceled = await send(
      "POST",
      `seller-orders/${agdOrders[0].id}/cancel`,
      agd,
      { reason: "El prestador acordó cancelar." },
      1,
    );
    expect(canceled.statusCode, canceled.body).toBe(200);
    expect(canceled.json().status).toBe("cancelado");
    expect(
      (
        await db.query(
          "select committed::text from market.availability_slots where id=$1",
          [slotId],
        )
      ).rows[0].committed,
    ).toBe("0.0000");
    expect(
      (await db.query("select count(*)::int as n from market.orders")).rows[0]
        .n,
    ).toBe(1);
    expect(
      (
        await db.query(
          "select count(*)::int as n from ops.outbox_events where name='market.order.confirmed'",
        )
      ).rows[0].n,
    ).toBe(3);
  } finally {
    await app.close();
    await db.end();
    await fixture.close();
  }
});
