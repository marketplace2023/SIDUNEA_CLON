import { describe, expect, it } from "vitest";
import { uuidSchema } from "../src/common/ids.js";
import { moneySchema } from "../src/common/money.js";
import { pageQuerySchema } from "../src/common/page.js";

describe("contratos compartidos", () => {
  it("interpreta el límite HTTP y aplica los límites de paginación", () => {
    expect(pageQuerySchema.parse({ limit: "200" })).toEqual({ limit: 200 });
    expect(pageQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(pageQuerySchema.safeParse({ limit: "201" }).success).toBe(false);
  });

  it("mantiene importes decimales como texto", () => {
    expect(moneySchema.parse({ amount: "382.20", currency: "UM" }).amount).toBe(
      "382.20",
    );
    expect(
      moneySchema.safeParse({ amount: 382.2, currency: "UM" }).success,
    ).toBe(false);
  });

  it("rechaza un identificador que no es UUID", () => {
    expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});
