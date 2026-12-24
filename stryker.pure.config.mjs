// @ts-check
// Agent invocations: .agents/skills/kill-mutants/SKILL.md.
import { fileURLToPath } from "node:url";
import { unitMutationTierByName } from "./bin/mutationTiers.ts";

// The checker reads the harness inputs that Stryker deliberately omits from
// its sandbox. Mutants stay sandboxed; direct tests inspect the source checkout.
process.env.AGENT_HARNESS_SOURCE_ROOT = fileURLToPath(new URL(".", import.meta.url));

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  packageManager: "pnpm",
  // The default `@stryker-mutator/*` glob finds no runner in pnpm's isolated store.
  plugins: ["@stryker-mutator/vitest-runner"],
  testRunner: "vitest",
  vitest: {
    configFile: "vitest.mutation.pure.config.mts",
  },
  reporters: ["html", "clear-text", "progress"],
  coverageAnalysis: "perTest",
  concurrency: "25%",
  ignorePatterns: [".claude", ".agents", ".stryker-tmp"],
  htmlReporter: { fileName: "reports/mutation-pure/mutation.html" },
  mutate: [...unitMutationTierByName.pure.mutate],
  // Full tier on 2026-08-28: 1m12s, 63.98% total. The scope has changed since, so
  // measure it again before treating `break` as calibrated:
  //
  //   pnpm run test:mutation:pure
  thresholds: {
    high: 80,
    low: 40,
    break: 56,
  },
};

export default config;
