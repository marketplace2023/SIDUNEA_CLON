import { expect, it } from "vitest";
import { toProblem } from "../../src/platform/http/problem.filter.js";

it.each([
  ["23505", 409, "CONFLICT"],
  ["23P01", 409, "CONFLICT"],
  ["23514", 422, "RULE_VIOLATION"],
  ["40001", 409, "CONCURRENT_UPDATE"],
  ["40P01", 409, "CONCURRENT_UPDATE"],
  ["42501", 404, "NOT_FOUND"],
  ["XX000", 500, "INTERNAL"],
])(
  "normaliza SQLSTATE %s sin adjuntar mensajes internos",
  (code, status, publicCode) => {
    const cause = Object.assign(new Error("private"), { code });
    const error = new Error("wrapped", { cause });
    expect(toProblem(error, "trace")).toMatchObject({
      status,
      code: publicCode,
      traceId: "trace",
    });
    expect(JSON.stringify(toProblem(error, "trace"))).not.toContain("private");
  },
);
