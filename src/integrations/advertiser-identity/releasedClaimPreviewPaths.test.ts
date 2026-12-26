import type { SiteSearchResponse } from "@tudomacae/site-search/search";
import { describe, expect, test, vi } from "vitest";
import { releasedClaimPreviewPaths } from "./releasedClaimPreviewPaths";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/packages/classifieds-api", () => ({ getBusinessUseCase: read }));
vi.mock("./businessClaimVisibility", () => ({ businessClaimPreviewVisible: async () => true }));

const response: SiteSearchResponse = {
  outcome: "results",
  results: [{ type: "business", path: "/negocio/a/padaria", title: "Padaria", snippet: "" }],
};

describe("releasedClaimPreviewPaths", () => {
  test("leaves the results alone when a Business cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    read.mockRejectedValue(new Error("unavailable"));
    await expect(releasedClaimPreviewPaths(response, "ray")).resolves.toEqual({});
    expect(log).toHaveBeenCalledOnce();
  });
});
