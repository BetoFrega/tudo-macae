import { beforeEach, vi } from "vitest";

/** Import this before `./PublicationJourney`: its mocks apply only to modules loaded after it. */
const hoisted = vi.hoisted(() => ({
  emailVerified: false,
  query: "",
  recoverPending: vi.fn(),
  processPhoto: vi.fn(),
  contextProfiles: vi.fn(),
  contextCategories: vi.fn(),
  getProfiles: vi.fn(),
  savePending: vi.fn(),
  saveImages: vi.fn(),
  publishPending: vi.fn(),
  saveProfile: vi.fn(),
}));

// `vi.hoisted` results cannot be exported directly.
export const mocks = hoisted;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(hoisted.query),
}));
vi.mock("@/features/authentication/AuthContext", () => ({
  useAuth: () => ({ user: { uid: "user", email: "user@example.com", emailVerified: hoisted.emailVerified } }),
}));
vi.mock("@/features/authentication/LoginModalContext", () => ({
  useLoginModal: () => ({ openLoginModal: vi.fn() }),
}));
vi.mock("@/features/advertiser-profile/actions/getUserAdvertiserProfiles", () => ({
  getUserAdvertiserProfiles: hoisted.getProfiles,
}));
vi.mock("../actions/publication", () => ({
  savePendingPublication: hoisted.savePending,
  publishPendingPublication: hoisted.publishPending,
  savePublicationProfile: hoisted.saveProfile,
}));
vi.mock("../client/savePendingPhotos", () => ({ savePendingPhotos: hoisted.saveImages }));
vi.mock("../client/readPendingPublication", () => ({ readPendingPublication: hoisted.recoverPending }));
vi.mock("@tudomacae/media/imageProcessing", async importOriginal => ({
  ...await importOriginal<typeof import("@tudomacae/media/imageProcessing")>(),
  processImage: hoisted.processPhoto,
}));
vi.mock("../contexts/AdFormContext", () => ({
  useAdFormContext: () => ({ profiles: hoisted.contextProfiles(), categories: hoisted.contextCategories(), actions: { uploadAdImage: vi.fn() } }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.query = "";
  mocks.emailVerified = false;
  mocks.recoverPending.mockResolvedValue({ publication: null, profiles: [] });
  mocks.contextProfiles.mockReturnValue([]);
  mocks.contextCategories.mockReturnValue([]);
  mocks.savePending.mockResolvedValue({ success: true });
  mocks.saveImages.mockResolvedValue({ success: true, images: [] });
  mocks.saveProfile.mockResolvedValue({ success: true, profileId: "profile" });
  mocks.publishPending.mockResolvedValue({ success: true, adId: "pending", slug: "bicicleta" });
  mocks.getProfiles.mockResolvedValue([{ id: "profile", title: "Ana", contacts: [{ number: "22999999999", isWhatsapp: true }] }]);
});
