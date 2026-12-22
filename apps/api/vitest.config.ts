import { defineConfig } from "vitest/config";
import swc from "unplugin-swc";

export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    hookTimeout: 60_000,
    testTimeout: 60_000,
    globalSetup: "test/setup/global.ts",
  },
});
