import { expect, it } from "vitest";
import { createApp } from "../../src/create-app.js";
import { createTestDatabase, testConfig } from "../setup/database.js";

it("responde degradado con la base disponible y sin antivirus", async () => {
  const database = await createTestDatabase();
  const app = await createApp(testConfig(database.appUrl));
  try {
    const reply = await app.inject({ url: "/v1/health" });
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toEqual({
      status: "degraded",
      database: true,
      antivirus: false,
    });
    const openapi = await app.inject({ url: "/v1/openapi.json" });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().paths).toHaveProperty([
      "/v1/health",
      "get",
      "responses",
      "200",
    ]);
    expect(openapi.json().paths).toHaveProperty([
      "/v1/documents/{id}/versions",
      "post",
      "requestBody",
      "content",
      "multipart/form-data",
    ]);
    expect(
      openapi.json().paths["/v1/platform/org-authorizations/{id}/review"].post[
        "x-agd-permission"
      ],
    ).toBe("identity.authorization.review");
  } finally {
    await app.close();
    await database.close();
  }
});

it("responde 503 problem+json cuando no hay base de datos", async () => {
  const database = await createTestDatabase();
  const url = new URL(database.appUrl);
  url.pathname += "_missing";
  const app = await createApp(testConfig(url.href));
  try {
    const reply = await app.inject({ url: "/v1/health" });
    expect(reply.statusCode).toBe(503);
    expect(reply.headers["content-type"]).toContain("application/problem+json");
    expect(reply.json()).toMatchObject({
      code: "DEPENDENCY_UNAVAILABLE",
      status: 503,
    });
  } finally {
    await app.close();
    await database.close();
  }
});
