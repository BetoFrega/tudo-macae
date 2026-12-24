import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), user: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/integrations/advertiser-identity/businessReferralVisibility", () => ({ businessReferralProgramVisible: async () => true }));
vi.mock("@/packages/classifieds-api", () => ({ getBusinessUseCase: mocks.read, getUserAdvertiserProfilesUseCase: async () => [] }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: mocks.user }));

import { readReferralInvite } from "./readReferralInvite";

beforeEach(() => {
  vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
  mocks.read.mockResolvedValue({ id: "trilhas-01", title: "Trilhas do Sana" });
  mocks.user.mockResolvedValue(null);
});

test.each(["read", "user"] as const)("keeps the catalog without the invite and records the failure when a source is down (%s)", async (source) => {
  await expect(readReferralInvite("trilhas-01")).resolves.toEqual({ referrerTitle: "Trilhas do Sana", signedIn: false });
  mocks[source].mockRejectedValue(new Error("unavailable"));
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
  expect(vi.mocked(console.error).mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    expect.objectContaining({ event: "business.referral_invite.read_failed", outcome: "failed", route: "/negocios" }),
  ]);
});
