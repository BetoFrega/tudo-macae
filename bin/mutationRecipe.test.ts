// @vitest-environment node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";
import pure from "../stryker.pure.config.mjs";
import component from "../stryker.component.config.mjs";
import { unitMutationTierByName } from "./mutationTiers";

// These tests run real processes, which the Workers runtime (quality-flare's Tests check) lacks.
const inWorkers = globalThis.navigator?.userAgent === "Cloudflare-Workers";

const skill = readFileSync(".agents/skills/kill-mutants/SKILL.md", "utf8");
const commands = skill.match(/```bash\n([\s\S]*?)```/)?.[1].trim().split("\n") ?? [];
const configs = { pure, component };

// Run the documented shell quoting with an inert pnpm; no Stryker process starts.
function captureArguments(command: string): string[] {
  return execFileSync("bash", ["-c", `
    pnpm() { printf '%s\\n' "$@"; }
    ${command}
  `], { encoding: "utf8" }).trim().split("\n");
}

describe("documented focal mutation commands", () => {
  it.each(Object.entries(configs))("names the Vitest runner plugin in the %s tier", (_tier, config) => {
    expect(config.plugins).toContain("@stryker-mutator/vitest-runner");
  });
  it("mutates ad management rules in the pure tier", () => {
    expect(pure.mutate).toContain("packages/ads/management.ts");
    expect(unitMutationTierByName.pure.tests).toContain("packages/ads/tests/management.test.ts");
  });

  it.skipIf(inWorkers)("delivers only the representative changed files and ranges to each tier", () => {
    expect(commands).toHaveLength(2);
    const expected = [
      ["pure", "packages/text-normalization/slugify.ts"],
      ["component", "src/features/navigation/UserSidebar.tsx:24-28,src/features/navigation/UserSidebar.tsx:30-37"],
    ];
    for (const [index, [tier, scope]] of expected.entries()) {
      expect(captureArguments(commands[index])).toEqual([
        "run", `test:mutation:${tier}`, "--mutate", scope,
      ]);
      for (const entry of scope.split(",")) {
        const file = entry.split(":")[0];
        const owners = Object.entries(configs).filter(([, config]) => {
          const patterns = (config.mutate ?? []).filter(
            (pattern): pattern is string => typeof pattern === "string",
          );
          return patterns.some(pattern => !pattern.startsWith("!") && matchesGlob(file, pattern))
            && !patterns.some(pattern => pattern.startsWith("!") && matchesGlob(file, pattern.slice(1)));
        }).map(([name]) => name);
        expect(owners).toEqual([tier]);
      }
    }
  });
});
