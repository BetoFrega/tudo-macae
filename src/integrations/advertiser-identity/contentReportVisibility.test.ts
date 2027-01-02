import { expect, test, vi } from "vitest";
import { contentReportsVisible } from "./contentReportVisibility";

const flags = vi.hoisted(() => new Map<string, boolean>());
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/integrations/release-control/flagshipFlag", () => ({ readFlagshipFlag: async (key: string) => flags.get(key) }));

test.each([
  [true, true, true],
  [true, false, false],
  [false, true, false],
])("reports %s and hiding %s show the form: %s", async (reports, moderation, visible) => {
  flags.set("content-reports", reports).set("content-moderation", moderation);
  expect(await contentReportsVisible()).toBe(visible);
});
