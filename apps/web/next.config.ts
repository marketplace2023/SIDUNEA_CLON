import type { NextConfig } from "next";

const localDevelopment = process.env.NODE_ENV === "development";
const isE2E = process.env.AGD_E2E === "1";
const workflowDemo = process.env.AGD_WORKFLOW_DEMO === "1";
const apiUrl = process.env.API_URL || "http://127.0.0.1:4000";

const nextConfig: NextConfig = {
  transpilePackages: ["@repo/ui"],
  ...(isE2E ? { distDir: ".next-e2e" } : {}),
  ...(workflowDemo ? { distDir: ".next-workflow-demo" } : {}),
  async rewrites() {
    return localDevelopment || isE2E
      ? [
          {
            source: "/v1/:path*",
            destination: new URL("/v1/:path*", apiUrl).href,
          },
        ]
      : [];
  },
};

export default nextConfig;
