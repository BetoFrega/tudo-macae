import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * The daily journey against production (docs/agents/production-journey.md). Screenshots
 * are its only artifact: a trace, video or HAR would record the journey token.
 */
export default defineConfig({
  testDir: fileURLToPath(new URL(".", import.meta.url)),
  testMatch: "*.journey.ts",
  timeout: 180_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  outputDir: fileURLToPath(new URL("results", import.meta.url)),
  use: {
    // iPhone 13 viewport and touch in Chromium, the only browser the workflow installs.
    ...devices["iPhone 13"],
    browserName: "chromium",
    ...(process.env.E2E_CHROMIUM_EXECUTABLE ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM_EXECUTABLE } } : {}),
    baseURL: "https://www.tudomacae.com.br",
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "off",
    video: "off",
    screenshot: "off",
  },
});
