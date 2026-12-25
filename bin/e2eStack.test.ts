import { relative } from "node:path";
import { expect, test } from "vitest";
import playwrightConfig from "../tests/e2e/playwright.config";
import { E2E_AUTHENTICATION_FIXTURE_PATH, E2E_SITE_SEARCH_FAKE_PATH, reusedRendererMismatch } from "./e2eStack";

test("a reused server serves the run only when it was started with the same renderer", () => {
  expect(reusedRendererMismatch("vinext", "vinext")).toBeUndefined();
  expect(reusedRendererMismatch("vinext", "next")).toContain("E2E_RENDERER=next");
  expect(reusedRendererMismatch("next", undefined)).toContain("E2E_RENDERER=unknown");
});

test.each([E2E_AUTHENTICATION_FIXTURE_PATH, E2E_SITE_SEARCH_FAKE_PATH])(
  "a second run that reuses the server keeps %s, which Playwright does not clean",
  (path) => {
    expect(relative(playwrightConfig.outputDir!, path)).toMatch(/^\.\.\//);
  },
);
