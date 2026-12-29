import { beforeEach, expect, test, vi } from "vitest";
import { BusinessClaimError } from "@tudomacae/advertiser-identity/businessClaim";
import { startWhatsappClaim, submitBusinessClaim } from "./actions";

const claims = vi.hoisted(() => ({ startWhatsapp: vi.fn(), submit: vi.fn() }));
const session = vi.hoisted(() => ({ user: null as { uid: string } | null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => session.user }));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", () => ({ businessClaimPhotoVisible: async () => false }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: claims }));

beforeEach(() => vi.resetAllMocks());

function submission() {
  const form = new FormData();
  form.set("accountId", "ana");
  form.set("operationId", "op-1");
  return submitBusinessClaim("cafe", { status: "idle" }, form);
}

test.each([["nobody", null], ["another account", { uid: "bia" }]])("with %s signed in, a page rendered for an account opens and sends nothing", async (_case, user) => {
  session.user = user;

  expect(await startWhatsappClaim("cafe", "ana", "envio")).toEqual({ status: "other_session" });
  expect(await submission()).toMatchObject({ status: "error" });
  expect([claims.startWhatsapp.mock.calls, claims.submit.mock.calls]).toEqual([[], []]);
});

test("the account of the page opens and sends its requests, and learns when the path closed", async () => {
  session.user = { uid: "ana" };
  claims.startWhatsapp.mockResolvedValue(null);
  claims.submit.mockResolvedValue({ status: "pending", operationId: "op-1" });

  expect(await startWhatsappClaim("cafe", "ana", "envio")).toEqual({ status: "answered", claim: null });
  expect(await submission()).toEqual({ status: "submitted", opened: true });
});

test.each(["not_claimable", "owner"] as const)("a start refused as %s tells that the page is closed", async (outcome) => {
  session.user = { uid: "ana" };
  claims.startWhatsapp.mockRejectedValue(new BusinessClaimError(outcome));

  expect(await startWhatsappClaim("cafe", "ana", "envio")).toEqual({ status: "closed", owner: outcome === "owner" });
});
