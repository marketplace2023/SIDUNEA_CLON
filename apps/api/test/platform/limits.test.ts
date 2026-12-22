import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const bin = fileURLToPath(
  new URL(
    "../../node_modules/dependency-cruiser/bin/dependency-cruiser.mjs",
    import.meta.url,
  ),
);

it.each([
  ["module-internal", "use-index-identity"],
  ["wrong-level", "level-identity"],
  ["domain-infra", "domain-infra"],
  ["platform-to-module", "platform-to-module"],
  ["cycle", "no-cycles"],
])("rechaza %s con la regla %s", (fixture, rule) => {
  const result = spawnSync(
    process.execPath,
    [
      bin,
      "test/fixtures/limits/" + fixture,
      "--config",
      ".dependency-cruiser.cjs",
      "--output-type",
      "err",
    ],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).toContain("error " + rule + ":");
});
