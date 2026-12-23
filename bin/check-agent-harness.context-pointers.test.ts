// @vitest-environment node
import { afterEach, expect, test } from "vitest";
import {
  createContextFixture,
  removeFixtureRoots,
} from "./agentHarnessCheckerFixtures";
import { repositoryRoot, runHarness } from "./agentHarnessFixtures";

afterEach(removeFixtureRoots);

/** The one case that checks `--context-root`; the context rules live in `agentHarnessChecker.context-*.test.ts`. */
test("reports a broken reference-style Markdown pointer", async () => {
  const fixtureRoot = await createContextFixture({
    "AGENTS.md": "Load [the guide][guide].\n\n[guide]: missing.md\n",
  });

  const result = await runHarness(repositoryRoot, fixtureRoot);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    "AGENTS.md points to missing internal destination missing.md",
  );
});
