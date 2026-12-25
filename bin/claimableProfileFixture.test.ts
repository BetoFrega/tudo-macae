import { AdvertiserProfileAdministrationError } from "@tudomacae/advertiser-identity/administration";
import { beforeEach, expect, test, vi } from "vitest";
import { createClaimableProfileFixture } from "../tests/e2e/_helpers/advertiser-profile/profileFixtures";

const write = vi.hoisted(() => vi.fn<(operation: string, input: { idempotencyKey: string; duplicateConfirmationToken?: string }) => Promise<{ profileId: string }>>());

vi.mock("../tests/e2e/_helpers/ads/classifiedsFixtureClient", () => ({
  classifiedsFixtureClient: vi.fn(),
  withClassifiedsAdministrator: (run: (client: { write: typeof write }) => unknown) => run({ write }),
}));

const input = { title: "Padaria", description: "Pães.", contacts: [{ number: "22999999999", isWhatsapp: true }], activityAreas: [], sourceUrl: "https://example.com" };

beforeEach(() => {
  write.mockReset();
});

test("answers each duplicate refusal with its own token", async () => {
  write
    .mockRejectedValueOnce(new AdvertiserProfileAdministrationError("possibleDuplicate", "", { confirmationToken: "first" }))
    .mockRejectedValueOnce(new AdvertiserProfileAdministrationError("duplicateConfirmationChanged", "", { confirmationToken: "second" }))
    .mockResolvedValueOnce({ profileId: "business" });

  await expect(createClaimableProfileFixture(input)).resolves.toEqual({ id: "business" });

  expect(write.mock.calls.map(([, sent]) => sent.duplicateConfirmationToken)).toEqual([undefined, "first", "second"]);
});

test("stops at the first refusal that is not about duplicates", async () => {
  const refusal = new AdvertiserProfileAdministrationError("stateMismatch", "");
  write.mockRejectedValue(refusal);

  await expect(createClaimableProfileFixture(input)).rejects.toBe(refusal);

  expect(write).toHaveBeenCalledOnce();
});
