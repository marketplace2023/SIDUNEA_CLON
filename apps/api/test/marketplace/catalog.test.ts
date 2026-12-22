import { TOTP } from "otpauth";
import { Client } from "pg";
import { expect, it } from "vitest";
import { publicListing, publicSeller } from "@repo/contracts/market/catalog";
import { createApp } from "../../src/create-app.js";
import { createPasswordHash } from "../../src/modules/identity/domain/password-policy.js";
import {
  branches,
  createTestDatabase,
  seedBranches,
  testConfig,
} from "../setup/database.js";
import {
  origin,
  post,
  sessionFrom,
  strongPassword,
} from "../identity/session-helper.js";

it("modera el catálogo público, protege los borradores y mantiene precios y favoritos aislados", async () => {
  const fixture = await createTestDatabase();
  const app = await createApp(testConfig(fixture.appUrl));
  const admin = new Client({ connectionString: fixture.adminUrl });
  try {
    await seedBranches(fixture.adminUrl);
    await admin.connect();
    const [first, second] = branches;
    const platform = (
      await admin.query(
        "select id from core.organizations where kind='plataforma'",
      )
    ).rows[0].id;
    const password = await createPasswordHash(strongPassword);
    for (const [login, org, role] of [
      ["proveedor", first.org, "vendedor"],
      ["empresa.ajena", second.org, "vendedor"],
      ["moderacion", platform, "moderador"],
    ]) {
      await admin.query(
        `
        with member as (insert into core.users(login,full_name,password_hash,status) values($1,$1,$2,'activo') returning id)
        insert into core.memberships(user_id,organization_id,role_id)
        select member.id,$3,r.id from member cross join core.roles r where r.code=$4
      `,
        [login, password, org, role],
      );
    }
    const seller = sessionFrom(
      await post(app, "login", {
        login: "proveedor",
        password: strongPassword,
      }),
    );
    const outsider = sessionFrom(
      await post(app, "login", {
        login: "empresa.ajena",
        password: strongPassword,
      }),
    );
    const pending = sessionFrom(
      await post(app, "login", {
        login: "moderacion",
        password: strongPassword,
      }),
    );
    const setup = await post(
      app,
      "mfa/setup",
      { password: strongPassword },
      pending,
    );
    const code = new TOTP({
      issuer: "AGD",
      label: "moderacion",
      secret: setup.json().secret,
    }).generate();
    const moderator = sessionFrom(
      await post(app, "mfa/confirm", { code }, pending),
    );
    const sellerData = {
      slug: "deposito-caracas",
      headline: "Depósito Caracas",
      description: "Depósito y custodia de carga.",
      coverage: ["Caracas", "La Guaira"],
    };
    const profile = () =>
      app.inject({
        method: "POST",
        url: "/v1/market/seller-profile",
        headers: { ...seller, origin },
        payload: sellerData,
      });
    expect((await profile()).json().code).toBe("SELLER_NOT_VERIFIED");
    await admin.query(
      "update core.organizations set status='verificada' where id=$1",
      [first.org],
    );
    const createdProfile = await profile();
    expect(createdProfile.statusCode, createdProfile.body).toBe(201);
    expect((await profile()).statusCode).toBe(409);
    const categories = await app.inject({ url: "/v1/market/categories" });
    const category = categories
      .json()
      .find((row: { slug: string }) => row.slug === "almacenaje");
    const input = {
      slug: "deposito-y-manipulacion",
      title: "Depósito y manipulación de pallets",
      description:
        "Custodia, preparación y manipulación de mercancía paletizada.",
      categoryId: category.id,
      uomCode: "PAL",
      recintoId: first.recintos[0],
      mode: "tarifa",
      tariff: {
        currency: "USD",
        amount: "0.80",
        minimum: "1",
        chargeBasis: "unidad_dia",
        validFrom: "2020-01-01",
      },
    };
    const created = await app.inject({
      method: "POST",
      url: "/v1/market/listings",
      headers: { ...seller, origin },
      payload: input,
    });
    expect(created.statusCode, created.body).toBe(201);
    const id = created.json().id;
    const state = (
      method: "PATCH" | "POST",
      suffix: string,
      actor: typeof seller,
      version: number,
      payload?: object,
    ) =>
      app.inject({
        method,
        url: `/v1/market/listings/${id}${suffix}`,
        headers: { ...actor, origin, "if-match": '"' + version + '"' },
        payload,
      });
    expect(
      (
        await app.inject({ url: "/v1/market/listings", headers: outsider })
      ).json().items,
    ).toEqual([]);
    expect(
      (await state("PATCH", "", outsider, 1, { ...input, tariff: undefined }))
        .statusCode,
    ).toBe(404);
    const browse = (query = "") =>
      app.inject({ url: "/v1/market/search" + query });
    const detail = () =>
      app.inject({ url: "/v1/market/services/" + input.slug });
    expect((await browse()).json().items).toEqual([]);
    expect((await detail()).statusCode).toBe(404);
    const sent = await state("POST", "/submit", seller, 1);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(
      (await state("POST", "/moderate", seller, 2, { action: "approve" }))
        .statusCode,
    ).toBe(403);
    expect(
      (await state("POST", "/moderate", moderator, 2, { action: "reject" }))
        .statusCode,
    ).toBe(400);
    const rejected = await state("POST", "/moderate", moderator, 2, {
      action: "reject",
      reason: "Precisa los requisitos de recepción.",
    });
    expect(rejected.statusCode, rejected.body).toBe(200);
    expect(rejected.json().moderationReason).toBe(
      "Precisa los requisitos de recepción.",
    );
    const amended = await state("PATCH", "", seller, 3, {
      ...input,
      description: "Custodia con recepción de pallets identificados.",
      tariff: undefined,
    });
    expect(amended.statusCode, amended.body).toBe(200);
    expect((await state("POST", "/submit", seller, 4)).statusCode).toBe(200);
    expect(
      (await state("POST", "/moderate", moderator, 4, { action: "approve" }))
        .statusCode,
    ).toBe(409);
    const approved = await state("POST", "/moderate", moderator, 5, {
      action: "approve",
    });
    expect(approved.statusCode, approved.body).toBe(200);
    expect(approved.json().status).toBe("publicada");
    for (const q of [
      "?q=deposito",
      "?q=dep%C3%B3sito",
      "?category=almacenaje&currency=USD&maxPrice=1",
    ]) {
      const publicResult = await browse(q);
      expect(publicResult.statusCode, publicResult.body).toBe(200);
      expect(
        publicListing.array().parse(publicResult.json().items)[0].slug,
      ).toBe(input.slug);
    }
    expect((await browse("?currency=VES")).json().items).toHaveLength(0);
    const visible = await detail();
    expect(visible.statusCode, visible.body).toBe(200);
    expect(publicListing.parse(visible.json()).tariff?.chargeBasis).toBe(
      "unidad_dia",
    );
    expect(visible.json()).not.toHaveProperty("organizationId");
    expect(visible.json()).not.toHaveProperty("moderationReason");
    const sellerPage = await app.inject({
      url: "/v1/market/sellers/" + sellerData.slug,
    });
    expect(publicSeller.parse(sellerPage.json()).coverage).toEqual(
      sellerData.coverage,
    );
    expect(sellerPage.json()).not.toHaveProperty("taxId");

    const saved = await app.inject({
      method: "PUT",
      url: "/v1/market/favorites/" + input.slug,
      headers: { ...outsider, origin },
    });
    expect(saved.statusCode, saved.body).toBe(204);
    expect(
      (
        await app.inject({ url: "/v1/market/favorites", headers: seller })
      ).json(),
    ).toEqual([]);
    expect(
      (
        await app.inject({ url: "/v1/market/favorites", headers: outsider })
      ).json(),
    ).toHaveLength(1);

    const next = await state("POST", "/price-lists", seller, 6, {
      currency: "USD",
      amount: "1.25",
      chargeBasis: "unidad_dia",
      validFrom: "2090-01-01",
    });
    expect(next.statusCode, next.body).toBe(201);
    const tariff = next
      .json()
      .tariffs.find((row: { status: string }) => row.status === "borrador");
    const activate = (id: string) =>
      app.inject({
        method: "POST",
        url: "/v1/market/price-lists/" + id + "/activate",
        headers: { ...seller, origin, "if-match": '"1"' },
      });
    expect((await activate(tariff.id)).statusCode).toBe(200);
    expect(publicListing.parse((await detail()).json()).tariff?.amount).toBe(
      "0.800000",
    );
    const latest = (
      await app.inject({ url: "/v1/market/listings", headers: seller })
    ).json().items[0];
    const occupied = {
      start: "2090-02-01T15:00:00Z",
      end: "2090-02-01T16:00:00Z",
      capacity: "12",
    };
    const slots = await app.inject({
      method: "PUT",
      url: `/v1/market/listings/${id}/availability`,
      headers: { ...seller, origin, "if-match": '"' + latest.rowVersion + '"' },
      payload: { slots: [occupied] },
    });
    expect(slots.statusCode, slots.body).toBe(200);
    expect(slots.json()[0].capacity).toBe("12.0000");
    const overlap = await app.inject({
      method: "PUT",
      url: `/v1/market/listings/${id}/availability`,
      headers: {
        ...seller,
        origin,
        "if-match": '"' + (latest.rowVersion + 1) + '"',
      },
      payload: { slots: [occupied, occupied] },
    });
    expect(overlap.statusCode, overlap.body).toBe(409);
    const stillReserved = await app.inject({
      url: `/v1/market/listings/${id}/availability`,
      headers: seller,
    });
    expect(stillReserved.json()).toHaveLength(1);
    const suspended = await state(
      "POST",
      "/moderate",
      moderator,
      latest.rowVersion + 1,
      { action: "suspend", reason: "Se revisa la disponibilidad." },
    );
    expect(suspended.statusCode, suspended.body).toBe(200);
    expect((await detail()).statusCode).toBe(404);
    expect(
      (await state("POST", "/resume", seller, suspended.json().rowVersion))
        .statusCode,
    ).toBe(409);
    const resumed = await state(
      "POST",
      "/moderate",
      moderator,
      suspended.json().rowVersion,
      { action: "resume" },
    );
    expect(resumed.statusCode, resumed.body).toBe(200);
    await admin.query(
      "update core.organizations set status='suspendida' where id=$1",
      [first.org],
    );
    expect((await detail()).statusCode).toBe(404);
    expect((await browse()).json().items).toEqual([]);
    expect(
      (await app.inject({ url: "/v1/market/sellers/" + sellerData.slug }))
        .statusCode,
    ).toBe(404);
  } finally {
    await admin.end();
    await app.close();
    await fixture.close();
  }
});
