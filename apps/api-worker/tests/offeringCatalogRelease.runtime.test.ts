import { expect, test, vi } from "vitest";
import { offeringCatalogFlag } from "../lib/offeringCatalogRelease";

test.each([
  ["enabled", { value: true }],
  ["disabled", { value: false }],
  ["unavailable", { value: true, errorCode: "FLAG_NOT_FOUND" }],
])("the catalog release is %s", async (decision, details) => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  expect(await offeringCatalogFlag({ getBooleanDetails: async () => details })()).toBe(decision);
});
