import { forbidden, unauthorized } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { listAllAds } from "@/features/ads/actions/listAllAds";
import { adminGetAdvertiserProfile } from "@/features/advertiser-profile/actions/adminGetAdvertiserProfile";
import { getAllAdvertiserProfiles } from "@/features/advertiser-profile/actions/getAllAdvertiserProfiles";
import { listUsers } from "@/features/users/actions/listUsers";
import { requireAdministrator } from "./requireAdministrator";

vi.mock("next/navigation", () => ({
  forbidden: vi.fn(() => {
    throw new Error("forbidden");
  }),
  unauthorized: vi.fn(() => {
    throw new Error("unauthorized");
  }),
}));

vi.mock("@/features/authentication/actions/getCurrentUser", () => ({
  getCurrentUser: vi.fn(),
}));

const signedInUser = { uid: "user-1", email: "user@example.com", emailVerified: true, isAdmin: false, isEditor: false };

describe("requireAdministrator", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects an anonymous caller", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);

    await expect(requireAdministrator()).rejects.toThrow("unauthorized");
    expect(unauthorized).toHaveBeenCalledOnce();
  });

  it("rejects a signed-in non-administrator", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(signedInUser);

    await expect(requireAdministrator()).rejects.toThrow("forbidden");
    expect(forbidden).toHaveBeenCalledOnce();
  });

  it("allows an administrator", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      uid: "admin-1",
      email: "admin@example.com",
      emailVerified: true,
      isAdmin: true,
      isEditor: false,
    });

    await expect(requireAdministrator()).resolves.toMatchObject({ uid: "admin-1" });
    expect(unauthorized).not.toHaveBeenCalled();
    expect(forbidden).not.toHaveBeenCalled();
  });
});

it.each([
  ["listUsers", () => listUsers()],
  ["listAllAds", () => listAllAds()],
  ["getAllAdvertiserProfiles", () => getAllAdvertiserProfiles()],
  ["adminGetAdvertiserProfile", () => adminGetAdvertiserProfile("profile-1")],
])("%s answers only an administrator", async (_, read) => {
  vi.mocked(getCurrentUser).mockResolvedValue(signedInUser);

  await expect(read()).rejects.toThrow("forbidden");
});
