// @vitest-environment node
import { afterEach, describe, expect, test } from "vitest";
import {
  alteredHash,
  createLockedSkillFixture,
  expectedHash,
  removeFixtureRoots,
  runChecker,
} from "./agentHarnessCheckerFixtures";

// These tests run real processes, which the Workers runtime (quality-flare's Tests check) lacks.
const inWorkers = globalThis.navigator?.userAgent === "Cloudflare-Workers";

afterEach(removeFixtureRoots);

describe("locked skill integrity", () => {
  test.skipIf(inWorkers)("accepts a skill directory matching its npx skills hash", async () => {
    const fixtureRoot = await createLockedSkillFixture("# Locked skill\n");

    const result = await runChecker(fixtureRoot);

    expect(result).toEqual({ failures: [], ok: true });
  });

  test("reports the expected and obtained hashes for an altered skill", async () => {
    const fixtureRoot = await createLockedSkillFixture("# Altered skill\n");

    const result = await runChecker(fixtureRoot);

    expect(result.ok).toBe(false);
    const [failure] = result.failures;
    expect(failure).toContain("locked-skill");
    expect(failure).toContain(`expected ${expectedHash}`);
    expect(failure).toContain(`obtained ${alteredHash}`);
  });

  test("reports the expected hash and a missing obtained value", async () => {
    const fixtureRoot = await createLockedSkillFixture();

    const result = await runChecker(fixtureRoot);

    expect(result.ok).toBe(false);
    const [failure] = result.failures;
    expect(failure).toContain("locked-skill");
    expect(failure).toContain(`expected ${expectedHash}`);
    expect(failure).toContain("obtained <missing>");
  });
});
