import { expect, it } from "vitest";
import { readApiConfig, readWorkerConfig } from "../../src/platform/config.js";

it("valida el entorno sin incluir valores privados en el mensaje", () => {
  expect(() => readApiConfig({ DATABASE_URL: "private-value" })).toThrow(
    "DATABASE_URL",
  );
  expect(() => readApiConfig({ DATABASE_URL: "private-value" })).not.toThrow(
    "private-value",
  );
  expect(() =>
    readWorkerConfig({ DATABASE_URL: "postgres://localhost/agd" }),
  ).toThrow("DATABASE_WORKER_URL");
});
