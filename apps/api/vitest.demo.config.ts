import { defineConfig } from "vitest/config";
import swc from "unplugin-swc";

export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/deposit/reception.test.ts"],
    globalSetup: "dev/workflow-setup.ts",
    hookTimeout: 120_000,
  },
});
