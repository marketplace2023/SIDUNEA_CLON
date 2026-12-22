import { defineConfig } from "@playwright/test";

const apiUrl = "http://127.0.0.1:4400";
const webUrl = "http://127.0.0.1:3300";

export default defineConfig({
  testDir: "./e2e",
  workers: 2,
  expect: { timeout: 15_000 },
  use: { baseURL: webUrl, browserName: "chromium", actionTimeout: 15_000 },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { viewport: { width: 360, height: 800 } } },
  ],
  webServer: [
    {
      command:
        "node --env-file-if-exists=../api/.env.api ../api/test/e2e-server.mjs",
      url: apiUrl + "/v1/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "pnpm exec next dev --hostname 127.0.0.1 --port 3300",
      env: { API_URL: apiUrl, AGD_E2E: "1" },
      url: webUrl,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
