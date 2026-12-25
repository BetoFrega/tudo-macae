import { beforeEach, vi } from "vitest";

/** Import this before `./AuthContext`: its mocks apply only to modules loaded after it. */
const mocks = vi.hoisted(() => ({
  applyEmailVerification: vi.fn(async () => ({ status: "confirmed", email: "ana@example.com" })),
  identify: vi.fn(),
  refresh: vi.fn(),
  capture: vi.fn(),
  readBrowserSession: vi.fn(),
  readBrowserSessionAfterMutation: vi.fn(),
  loginWithPasswordRequest: vi.fn(),
  register: vi.fn(),
  clearSessionCookie: vi.fn(),
}));

// `vi.hoisted` results cannot be exported directly.
export const { capture, clearSessionCookie, identify, loginWithPasswordRequest, readBrowserSession, readBrowserSessionAfterMutation, refresh, register } = mocks;

vi.mock("@/integrations/analytics/posthog", () => ({ default: {
  identify: mocks.identify, capture: mocks.capture, reset: vi.fn(),
  get_property: vi.fn(), getSessionProperty: vi.fn(),
} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }), redirect: vi.fn() }));
vi.mock("./readBrowserSession", async importOriginal => ({
  ...await importOriginal<typeof import("./readBrowserSession")>(),
  readBrowserSession: mocks.readBrowserSession,
  readBrowserSessionAfterMutation: mocks.readBrowserSessionAfterMutation,
}));
vi.mock("./passwordLoginRequest", () => ({ loginWithPasswordRequest: mocks.loginWithPasswordRequest }));
vi.mock("./actions/emailVerification", () => ({ applyEmailVerification: mocks.applyEmailVerification }));
vi.mock("./actions/register", () => ({ register: mocks.register }));
vi.mock("./actions/clearSessionCookie", () => ({ clearSessionCookie: mocks.clearSessionCookie }));

beforeEach(() => {
  vi.unstubAllEnvs();
  readBrowserSession.mockReset();
  readBrowserSessionAfterMutation.mockReset();
  loginWithPasswordRequest.mockReset();
  register.mockReset();
  refresh.mockReset();
  vi.clearAllMocks();
  clearSessionCookie.mockResolvedValue({ success: true });
  readBrowserSessionAfterMutation.mockResolvedValue(null);
  readBrowserSession.mockResolvedValue(null);
});
