import { expect, test, vi } from "vitest";

const doubles = vi.hoisted(() => ({ register: vi.fn(async () => ({ success: true })), claimDestination: vi.fn() }));
vi.mock("@/integrations/authentication/accountAccess", () => ({ accountAccess: { register: doubles.register } }));
vi.mock("../emailVerificationReads", async () => ({
  ...await vi.importActual<typeof import("../emailVerificationReads")>("../emailVerificationReads"),
  claimDestination: doubles.claimDestination,
}));
import { register } from "./register";

test("a failed claim lookup still creates the account, without a return to the claim", async () => {
  doubles.claimDestination.mockRejectedValueOnce(new Error("Classifieds unavailable"));
  const credentials = { email: "ana@example.com", password: "abc123" };
  expect(await register(credentials, { claim: "business" })).toEqual({ success: true });
  expect(doubles.register).toHaveBeenCalledWith(credentials, undefined);
});
