import { expect, test, vi } from "vitest";
import { OffersPreference } from "./page";

/** `unauthorized()` stops rendering by throwing, so the test asserts on the interrupt rather than on the call. */
const { currentUser, mine } = vi.hoisted(() => ({
  currentUser: { value: null as { uid: string } | null },
  mine: vi.fn(async () => ({ granted: true })),
}));

vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  unauthorized: () => {
    throw new Error("NEXT_UNAUTHORIZED");
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => currentUser.value }));
vi.mock("@/integrations/advertiser-identity/businessPointsStoreVisibility", () => ({ businessPointsStoreVisible: async () => false }));
vi.mock("@/packages/classifieds-api/businessOfferNotices", () => ({ offersConsent: { mine } }));

test("a visitor with no session gets the sign-in page and no consent read, which would fail the render", async () => {
  currentUser.value = null;

  await expect(OffersPreference()).rejects.toThrow("NEXT_UNAUTHORIZED");
  expect(mine).not.toHaveBeenCalled();
});

test("with the store closed, an account that consented still reaches the switch to revoke", async () => {
  currentUser.value = { uid: "account" };

  await expect(OffersPreference()).resolves.toBeTruthy();
});
