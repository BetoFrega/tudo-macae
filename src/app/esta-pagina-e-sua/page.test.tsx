import { expect, test, vi } from "vitest";
import ClaimableBusinessSearchPage from "./page";

vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", () => ({ businessClaimPreviewVisible: async () => false }));

test("while the release is off, the search does not exist", async () => {
  await expect(ClaimableBusinessSearchPage({ params: Promise.resolve({}), searchParams: Promise.resolve({ nome: "Padaria" }) })).rejects.toThrow("NEXT_NOT_FOUND");
});
