import { beforeEach, expect, test, vi } from "vitest";
import { claimHref } from "./claimHref";

const releases = vi.hoisted(() => ({ contestable: false }));
vi.mock("@/features/business-claim/BusinessContestLink", () => ({ businessContestOpen: async () => releases.contestable }));
vi.mock("@/features/business-claim/releasedClaimEntryPath", () => ({ releasedClaimEntryPath: async () => () => "/assumir" }));

const business = { id: "padaria", title: "Padaria" };
beforeEach(() => {
  releases.contestable = false;
});

test("a page that can be assumed or contested has where to take it, and no other (TDM-093 v1)", async () => {
  expect(await claimHref({ ...business, isClaimable: true })).toBe("/assumir");
  expect(await claimHref(business)).toBeUndefined();
  releases.contestable = true;
  expect(await claimHref(business)).toBe("/negocio/padaria/padaria/reivindicar");
});
