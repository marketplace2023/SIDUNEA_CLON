import { expect, it } from "vitest";
import {
  conditions,
  decision,
  type Result,
} from "../../src/modules/agd-release/application/decision.js";
it("solo permite la combinación completa y falla de forma segura si falta una comprobación", () => {
  const keys = Object.keys(conditions) as (keyof typeof conditions)[];
  const complete = Object.fromEntries(
    keys.map((key) => [key, "cumple"]),
  ) as Record<keyof typeof conditions, Result>;
  for (let i = 0; i < 256; i++) {
    const values = { ...complete };
    keys.forEach((key, j) => {
      if (i & (1 << j)) values[key] = "no_cumple";
    });
    expect(decision(values)).toBe(i ? "bloqueada" : "autorizada");
  }
  for (const key of keys)
    expect(decision({ ...complete, [key]: "desconocido" })).toBe("pendiente");
});
