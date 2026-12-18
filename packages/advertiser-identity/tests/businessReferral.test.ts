import { describe, expect, test } from "vitest";
import { createBusinessReferralProgress } from "../businessReferral";
import type { AdvertiserProfileData } from "../model";
import { profileFixture } from "./profileFixtures";

const area = { categoryId: "food", subcategoryId: "cakes" };
const whatsapp = [{ number: "22999999999", isWhatsapp: true }];

function business(id: string, fields: Partial<AdvertiserProfileData> = {}): AdvertiserProfileData {
  return { id, userId: `owner-of-${id}`, title: id, description: "", contacts: whatsapp, activityAreas: [area], createdAt: 1, updatedAt: 1, ...fields };
}

describe("referral attribution on creation", () => {
  const creation = { title: "Bolos da Ana", description: "", contacts: [], activityAreas: [] };

  test("keeps a public Business owned by another account as the referrer and reports it with the creation", async () => {
    const { profiles, seedRecord, identitiesCreated, referralsIgnored } = profileFixture();
    seedRecord(business("trilhas"));
    const id = await profiles.create({ ...creation, userId: "ana", referredBy: "trilhas" });
    expect((await profiles.read({ id }))?.referredBy).toBe("trilhas");
    expect(identitiesCreated).toEqual([{ actorId: "ana", identityId: id, referredBy: "trilhas" }]);
    expect(referralsIgnored).toEqual([]);
  });

  test.each<[string, string, Partial<AdvertiserProfileData>?]>([
    ["malformed", "trilhas?x=1"],
    ["not-found", "sumiu"],
    ["own-business", "trilhas", { userId: "ana" }],
    ["not-public", "trilhas", { contacts: [] }],
  ])("creates the Business without a referrer when the referral is %s", async (reason, referredBy, referrer) => {
    const { profiles, seedRecord, referralsIgnored } = profileFixture();
    seedRecord(business("trilhas", referrer));
    const id = await profiles.create({ ...creation, userId: "ana", referredBy });
    expect(await profiles.read({ id })).not.toHaveProperty("referredBy");
    expect(referralsIgnored).toEqual([{ reason }]);
  });

  test("reports nothing when the creation carries no referral", async () => {
    const { profiles, referralsIgnored } = profileFixture();
    await profiles.create({ ...creation, userId: "ana" });
    expect(referralsIgnored).toEqual([]);
  });
});

describe("referral progress", () => {
  function progressFor(referred: AdvertiserProfileData[], adsOf: string[]) {
    return createBusinessReferralProgress({ store: {
      referredBusinesses: async referrerId => referred.filter(profile => profile.referredBy === referrerId),
      hasPublishedAd: async profileId => adsOf.includes(profileId),
      referredWithPublishedAd: async referrerId => new Set(referred.filter(profile => profile.referredBy === referrerId && adsOf.includes(profile.id)).map(profile => profile.id)),
    } });
  }

  test("counts only referred Businesses with WhatsApp and a published Ad, plus the welcome points of a referred Business", async () => {
    const referred = [
      business("valid", { referredBy: "ana" }),
      business("no-ad", { referredBy: "ana" }),
      business("no-whatsapp", { referredBy: "ana", contacts: [{ number: "2227771111", isWhatsapp: false }] }),
    ];
    const progress = progressFor(referred, ["ana", "valid", "no-whatsapp"]);
    expect(await progress.assess([business("ana", { referredBy: "trilhas" })])).toEqual([
      { businessId: "ana", hasWhatsapp: true, hasPublishedAd: true, validReferrals: 1, points: 20 },
    ]);
  });

  test("starts a Business that nobody referred at zero points", async () => {
    const progress = progressFor([], []);
    expect(await progress.assess([business("ana", { contacts: [] })])).toEqual([
      { businessId: "ana", hasWhatsapp: false, hasPublishedAd: false, validReferrals: 0, points: 0 },
    ]);
  });

  test("keeps a personal identity in the program, with its welcome points", async () => {
    const progress = progressFor([], ["ana"]);
    expect(await progress.assess([business("ana", { identityType: "personal", referredBy: "trilhas" })])).toEqual([
      { businessId: "ana", hasWhatsapp: true, hasPublishedAd: true, validReferrals: 0, points: 10 },
    ]);
  });
});
