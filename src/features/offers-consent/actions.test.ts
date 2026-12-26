import { beforeEach, expect, test, vi } from "vitest";
import { changeOffersConsent } from "./actions";

const mocks = vi.hoisted(() => ({ visible: vi.fn(), change: vi.fn() }));
vi.mock("@/integrations/advertiser-identity/businessPointsStoreVisibility", () => ({ businessPointsStoreVisible: mocks.visible }));
vi.mock("@/packages/classifieds-api/businessOfferNotices", () => ({ offersConsent: { change: mocks.change } }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

beforeEach(() => {
  mocks.visible.mockReset().mockResolvedValue(false);
  mocks.change.mockReset().mockImplementation(async ({ granted }: { granted: boolean }) => ({ granted }));
});

test("with the points store off, a consent can be revoked but not granted", async () => {
  expect(await changeOffersConsent(false, "preferences")).toEqual({ status: "saved", granted: false });
  expect(await changeOffersConsent(true, "preferences")).toEqual({ status: "error" });
  expect(mocks.change.mock.calls).toEqual([[{ granted: false, source: "preferences" }]]);
});
