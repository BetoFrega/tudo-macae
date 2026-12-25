import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), user: vi.fn(), profiles: vi.fn(), cookie: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.cookie }) }));
vi.mock("@/integrations/advertiser-identity/businessReferralVisibility", () => ({ businessReferralProgramVisible: async () => true }));
vi.mock("@/packages/classifieds-api", () => ({ getBusinessUseCase: mocks.read, getUserAdvertiserProfilesUseCase: mocks.profiles }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: mocks.user }));

import { ClassifiedsRequestError } from "@tudomacae/classifieds-client/protocol";
import { readReferralInvite } from "./readReferralInvite";

beforeEach(() => {
  vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
  mocks.read.mockResolvedValue({ id: "trilhas-01", title: "Trilhas do Sana" });
  mocks.user.mockResolvedValue(null);
  mocks.profiles.mockResolvedValue([]);
  mocks.cookie.mockReturnValue(undefined);
});

test.each(["read", "user"] as const)("keeps the catalog without the invite and records the failure when a source is down (%s)", async (source) => {
  await expect(readReferralInvite("trilhas-01")).resolves.toEqual({ referrerTitle: "Trilhas do Sana", signedIn: false });
  mocks[source].mockRejectedValue(new Error("unavailable"));
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
  expect(vi.mocked(console.error).mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
    expect.objectContaining({ event: "business.referral_invite.read_failed", outcome: "failed", route: "/negocios" }),
  ]);
});

test("hides the invite the browser kept when the signed-in person owns that Business", async () => {
  mocks.cookie.mockImplementation((name: string) => name === "indicacao" ? { value: "bolos-02" } : undefined);
  mocks.read.mockImplementation(async ({ id }: { id: string }) => ({ id, title: id }));
  mocks.user.mockResolvedValue({ uid: "owner" });
  await expect(readReferralInvite("trilhas-01")).resolves.toEqual({ referrerTitle: "bolos-02", signedIn: true });
  mocks.profiles.mockImplementation(async (uid: string) => uid === "owner" ? [{ id: "bolos-02" }] : []);
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
});

test.each(["read", "profiles"] as const)("records a Classifieds failure under its own request id, unless the Worker already logged it (%s)", async (source) => {
  mocks.user.mockResolvedValue({ uid: "owner" });
  mocks[source].mockRejectedValue(new ClassifiedsRequestError("unavailable", "request-1"));
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
  expect(JSON.parse(String(vi.mocked(console.error).mock.calls[0]?.[0]))).toMatchObject({ cause: "unavailable", correlationId: "request-1" });
  mocks[source].mockRejectedValue(new ClassifiedsRequestError("unavailable", "request-2", true));
  await expect(readReferralInvite("trilhas-01")).resolves.toBeNull();
  expect(console.error).toHaveBeenCalledTimes(1);
});

test("records a session failure under the correlation id of the authentication failure", async () => {
  const authenticationCorrelationId = "3f0c1f5e-7f7b-4c1d-9a51-0d6a2b9f4e11";
  mocks.user.mockRejectedValue(Object.assign(new Error("unavailable"), { authenticationCorrelationId }));
  await readReferralInvite("trilhas-01");
  expect(JSON.parse(String(vi.mocked(console.error).mock.calls[0]?.[0]))).toMatchObject({ correlationId: authenticationCorrelationId });
});
