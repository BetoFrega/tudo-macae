import { beforeEach, vi } from "vitest";

/** Import this before `./AdvertiserProfileForm`: its mocks apply only to modules loaded after it. */
const hoisted = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), update: vi.fn(), create: vi.fn(), classify: vi.fn(), upload: vi.fn(), capture: vi.fn(), reminder: vi.fn() }));

// `vi.hoisted` results cannot be exported directly.
export const mocks = hoisted;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: hoisted.push, refresh: hoisted.refresh }) }));
vi.mock("../actions/updateAdvertiserProfile", () => ({
  updateAdvertiserProfile: hoisted.update,
}));
vi.mock("../actions/createAdvertiserProfile", () => ({
  createAdvertiserProfile: hoisted.create,
}));
vi.mock("../actions/classifyAdvertiserProfile", () => ({
  classifyAdvertiserProfile: hoisted.classify,
}));
vi.mock("../actions/uploadProfilePhoto", () => ({
  uploadProfilePhoto: hoisted.upload,
}));
vi.mock("@tudomacae/media/imageProcessing", () => ({
  validateImageFile: vi.fn(),
  processImage: vi.fn(),
  VALID_IMAGE_TYPES_ACCEPT: "image/*",
}));
vi.mock("posthog-js", () => ({ default: { capture: hoisted.capture } }));
vi.mock("@/features/authentication/accountReminderEvents", () => ({ notifyAccountReminderChanged: hoisted.reminder }));

global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

export const categories = [
  {
    id: "category",
    name: "Serviços",
    isActive: true,
    subcategories: [{ id: "subcategory", name: "Reparos", isActive: true }],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
});
