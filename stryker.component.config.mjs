// @ts-check
// Agent invocations: .agents/skills/kill-mutants/SKILL.md.
import { unitMutationTierByName } from "./bin/mutationTiers.ts";

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  packageManager: "pnpm",
  // The default `@stryker-mutator/*` glob finds no runner in pnpm's isolated store.
  plugins: ["@stryker-mutator/vitest-runner"],
  testRunner: "vitest",
  vitest: {
    configFile: "vitest.mutation.component.config.mts",
  },
  reporters: ["html", "clear-text", "progress"],
  coverageAnalysis: "perTest",
  concurrency: "75%",
  ignorePatterns: [".claude", ".agents", ".stryker-tmp"],
  htmlReporter: { fileName: "reports/mutation-component/mutation.html" },
  mutate: [...unitMutationTierByName.component.mutate],
  // Full tier on 2026-08-28: 8m10s, 81.50% total. The scope has changed since, so
  // measure it again before treating `break` as calibrated:
  //
  //   pnpm run test:mutation:component
  //
  // Expected survivors, not gaps: emptied Tailwind class strings, which a test
  // would pin as styling, and the `parsed.error.issues[0]?.message ?? "..."`
  // fallback, because Zod always fills that message.
  thresholds: {
    high: 80,
    low: 40,
    break: 74,
  },
};

export default config;
