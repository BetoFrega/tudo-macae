import path from "path";
import { fileURLToPath } from "url";
import { defineConfig, mergeConfig } from "vitest/config";

// Delivery sets this path on each test step and sends the reports to Rulark.
const jsonReport = process.env.TEST_JSON_REPORT;

/** Keeps the default reporters and also writes Vitest's JSON report when `TEST_JSON_REPORT` names a file. */
export const jsonReportConfig = jsonReport
  ? { reporters: ["default", ...(process.env.GITHUB_ACTIONS === "true" ? ["github-actions"] : []), "json"], outputFile: { json: jsonReport } }
  : {};

// Fixture startup and parallel workers contend for CPU at suite start;
// this is headroom against that contention, not an assertion budget. Every
// Vitest-driven tier extends this so the value only needs to change once.
export const sharedTestConfig = defineConfig({
  test: {
    testTimeout: 20_000,
    ...jsonReportConfig,
  },
});

/** Tiers that run application and package sources: test globals and the `@` alias to `src/`. */
export const sourceTestConfig = mergeConfig(sharedTestConfig, defineConfig({
  test: {
    globals: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "./src"),
    },
  },
}));
