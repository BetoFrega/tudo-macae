import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ flag: vi.fn(), cookie: vi.fn(), read: vi.fn(), user: vi.fn(), own: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => mocks.cookie() }) }));
vi.mock("@/integrations/advertiser-identity/businessReferralVisibility", () => ({ businessReferralProgramVisible: mocks.flag }));
vi.mock("@/packages/classifieds-api", () => ({ getBusinessUseCase: mocks.read, getUserAdvertiserProfilesUseCase: mocks.own }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: mocks.user }));

import { readLinkedReferrer, readReferralInvite } from "./readReferralInvite";

const publicBusinesses = new Map([
  ["trilhas-01", { id: "trilhas-01", title: "Trilhas do Sana" }],
  ["bolos-02", { id: "bolos-02", title: "Bolos da Bia" }],
]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.flag.mockResolvedValue(true);
  mocks.cookie.mockReturnValue(undefined);
  mocks.user.mockResolvedValue(null);
  mocks.read.mockImplementation(async ({ id }: { id: string }) => publicBusinesses.get(id) ?? null);
});

test("names the linked Business on a first visit", async () => {
  await expect(readReferralInvite("trilhas-01")).resolves.toEqual({ referrerTitle: "Trilhas do Sana", signedIn: false });
});

test("invites a signed-in person, but never to refer their own Business to themselves", async () => {
  mocks.user.mockResolvedValue({ uid: "owner" });
  mocks.own.mockResolvedValue([{ id: "bolos-02" }]);
  await expect(readReferralInvite("trilhas-01")).resolves.toEqual({ referrerTitle: "Trilhas do Sana", signedIn: true });
  await expect(readReferralInvite("bolos-02")).resolves.toBeNull();
});

test("names the Business an earlier invite left in the browser, while the link preview keeps the linked one", async () => {
  mocks.cookie.mockReturnValue({ value: "bolos-02" });
  await expect(readReferralInvite("trilhas-01")).resolves.toMatchObject({ referrerTitle: "Bolos da Bia" });
  await expect(readLinkedReferrer("trilhas-01")).resolves.toMatchObject({ title: "Trilhas do Sana" });
});

test("shows no invite when the kept Business can no longer receive the referral", async () => {
  mocks.cookie.mockReturnValue({ value: "apagado-03" });
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
});

test.each([undefined, "<script>", "apagado-03"])("shows no invite for a link without a public Business (%s)", async (link) => {
  mocks.cookie.mockReturnValue({ value: "bolos-02" });
  await expect(readReferralInvite(link)).resolves.toBeNull();
});

test("shows no invite and reads no Business while the flag is off", async () => {
  mocks.flag.mockResolvedValue(false);
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
  expect(mocks.read).not.toHaveBeenCalled();
});

test("shows no invite when the session cannot be read, since the viewer may own the Business", async () => {
  mocks.user.mockRejectedValue(new Error("unavailable"));
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
});

test("keeps the catalog without the invite when the read fails, and records the failure", async () => {
  mocks.read.mockRejectedValueOnce(new Error("unavailable"));
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
  expect(JSON.parse(String(vi.mocked(console.error).mock.calls[0]![0]))).toMatchObject({ event: "business.referral_invite.read_failed", outcome: "failed", route: "/negocios" });
});
