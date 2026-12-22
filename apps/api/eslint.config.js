import { config } from "@repo/eslint-config/base";

export default [
  { ignores: ["dist-worker/**"] },
  ...config,
  { files: ["**/*.cjs"], languageOptions: { sourceType: "commonjs" } },
  {
    files: ["src/platform/config.ts", "dev/seed-demo.mjs"],
    rules: { "turbo/no-undeclared-env-vars": "off" },
  },
];
