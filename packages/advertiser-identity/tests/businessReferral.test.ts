import { describe, expect, test } from "vitest";
import { createBusinessReferralPartners, createBusinessReferralProgress } from "../businessReferral";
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
  function progressFor(referred: AdvertiserProfileData[], adsOf: string[], spent = 0, hiddenFromPublic: string[] = []) {
    const credits = new Map<string, number>();
    const progress = createBusinessReferralProgress({ now: () => 1_000, store: {
      referredBusinesses: async referrerIds => referred.filter(profile => referrerIds.includes(profile.referredBy!)).map(profile => ({ profile, version: "1" })),
      referredBusiness: async id => referred.filter(profile => profile.id === id).map(profile => ({ profile, version: "1" }))[0] ?? null,
      withPublishedAd: async ids => new Set(ids.filter(id => adsOf.includes(id))),
      withPublicAd: async ids => new Set(ids.filter(id => adsOf.includes(id) && !hiddenFromPublic.includes(id))),
      credit: async ({ referrerIds, referred: assessed, creditedAt }) => {
        for (const { referrerId, id } of assessed) if (!credits.has(`${referrerId}/${id}`)) credits.set(`${referrerId}/${id}`, creditedAt);
        return new Map(referrerIds.map(referrerId => [referrerId, [...credits.keys()].filter(key => key.startsWith(`${referrerId}/`)).length]));
      },
      spentPoints: async ids => new Map(ids.map(id => [id, spent])),
    } });
    return { progress, credits };
  }

  test("a failed Ad read while the Profiles still load rejects the assessment instead of reaching the runtime unhandled", async () => {
    let releaseProfiles!: () => void;
    const profilesLoaded = new Promise<void>((resolve) => {
      releaseProfiles = resolve;
    });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const progress = createBusinessReferralProgress({ now: () => 1, store: {
        withPublishedAd: async () => {
          throw new Error("ads unavailable");
        },
        referredBusinesses: async () => {
          await profilesLoaded;
          return [];
        },
        referredBusiness: async () => null,
        withPublicAd: async () => new Set(),
        credit: async () => new Map(),
        spentPoints: async () => new Map(),
      } });
      const outcome = progress.assess([business("ana")]).then(() => "resolved", (error: Error) => error.message);
      await new Promise(resolve => setTimeout(resolve, 0));
      releaseProfiles();
      expect(await outcome).toBe("ads unavailable");
      expect(unhandled).toEqual([]);
    }
    finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  test("counts only referred Businesses with WhatsApp and a published Ad, plus the welcome points of a referred Business", async () => {
    const referred = [
      business("valid", { referredBy: "ana" }),
      business("no-ad", { referredBy: "ana" }),
      business("no-whatsapp", { referredBy: "ana", contacts: [{ number: "2227771111", isWhatsapp: false }] }),
    ];
    const { progress, credits } = progressFor(referred, ["ana", "valid", "no-whatsapp"]);
    expect(await progress.assess([business("ana", { referredBy: "trilhas" })])).toEqual([
      { businessId: "ana", hasWhatsapp: true, hasPublishedAd: true, validReferrals: 1, points: 20, balance: 20 },
    ]);
    expect([...credits]).toEqual([["ana/valid", 1_000]]);
  });

  test("keeps a referral credited after the referred Business pauses its Ad and drops WhatsApp (TDM-028 v1)", async () => {
    const referred = [business("valid", { referredBy: "ana" })];
    const ads = ["valid"];
    const { progress } = progressFor(referred, ads);
    await progress.assess([business("ana")]);
    ads.length = 0;
    referred[0] = business("valid", { referredBy: "ana", contacts: [] });
    expect(await progress.assess([business("ana")])).toEqual([
      { businessId: "ana", hasWhatsapp: true, hasPublishedAd: false, validReferrals: 1, points: 10, balance: 10 },
    ]);
  });

  test("credits the referrer when the referred Business becomes valid, before the referrer looks", async () => {
    const referred = [
      business("valid", { referredBy: "ana" }),
      business("no-ad", { referredBy: "ana" }),
      business("no-whatsapp", { referredBy: "ana", contacts: [] }),
      business("nobody"),
    ];
    const { progress, credits } = progressFor(referred, ["valid", "no-whatsapp", "nobody"]);
    await progress.creditReferrers(referred);
    expect([...credits]).toEqual([["ana/valid", 1_000]]);
  });

  test("does not credit a referred Business whose only active Ad is hidden from the public", async () => {
    const referred = [business("hidden", { referredBy: "ana" })];
    const { progress, credits } = progressFor(referred, ["hidden"], 0, ["hidden"]);
    await progress.creditReferrers(referred);
    expect([...credits]).toEqual([]);
  });

  test("lowers the balance by the points spent and leaves the earned points that open levels (TDM-055 v1)", async () => {
    const { progress } = progressFor([business("valid", { referredBy: "ana" })], ["valid"], 20);
    expect(await progress.assess([business("ana", { referredBy: "trilhas" })])).toEqual([
      { businessId: "ana", hasWhatsapp: true, hasPublishedAd: false, validReferrals: 1, points: 20, balance: 0 },
    ]);
  });

  test("starts a Business that nobody referred at zero points", async () => {
    const { progress } = progressFor([], []);
    expect(await progress.assess([business("ana", { contacts: [] })])).toEqual([
      { businessId: "ana", hasWhatsapp: false, hasPublishedAd: false, validReferrals: 0, points: 0, balance: 0 },
    ]);
  });

  test("keeps a personal identity in the program, with its welcome points", async () => {
    const { progress } = progressFor([], ["ana"]);
    expect(await progress.assess([business("ana", { identityType: "personal", referredBy: "trilhas" })])).toEqual([
      { businessId: "ana", hasWhatsapp: true, hasPublishedAd: true, validReferrals: 0, points: 10, balance: 10 },
    ]);
  });
});

describe("referral partners on the public Business page", () => {
  const retired = { categoryId: "food", subcategoryId: "retired" };
  function partnersOf(profiles: AdvertiserProfileData[]) {
    return createBusinessReferralPartners({
      store: {
        getById: async id => profiles.find(profile => profile.id === id) ?? null,
        newestReferred: async (referrerId, limit) => profiles
          .filter(profile => profile.referredBy === referrerId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit),
      },
      activityAreas: { isActive: async candidate => candidate.subcategoryId !== retired.subcategoryId },
    });
  }

  test("names the public referrer and the public Businesses it referred, leaving out profiles the catalog does not show", async () => {
    const partners = partnersOf([
      business("trilhas"),
      business("ana", { referredBy: "trilhas" }),
      business("bia", { referredBy: "ana", identityType: "personal" }),
      business("no-contact", { referredBy: "ana", contacts: [] }),
      business("retired-area", { referredBy: "ana", activityAreas: [retired] }),
      business("hidden-claimable", { referredBy: "ana", claimable: true }),
    ]);
    expect(await partners.read({ id: "ana" })).toEqual({ referrer: { id: "trilhas", title: "trilhas" }, referred: [{ id: "bia", title: "bia" }] });
  });

  test("leaves out a referrer that is no longer public", async () => {
    const partners = partnersOf([business("trilhas", { contacts: [] }), business("ana", { referredBy: "trilhas" })]);
    expect(await partners.read({ id: "ana" })).toEqual({ referred: [] });
  });

  test("shows no partners of a Business that is not public itself", async () => {
    const partners = partnersOf([business("trilhas"), business("ana", { referredBy: "trilhas", contacts: [] }), business("bia", { referredBy: "ana" })]);
    expect(await partners.read({ id: "ana" })).toEqual({ referred: [] });
  });

  test("shows at most the six newest public referred Businesses", async () => {
    const referred = Array.from({ length: 8 }, (_, index) => business(`r${index}`, { referredBy: "ana", createdAt: index, ...(index === 7 ? { contacts: [] } : {}) }));
    const partners = partnersOf([business("ana"), ...referred]);
    expect((await partners.read({ id: "ana" })).referred.map(partner => partner.id)).toEqual(["r6", "r5", "r4", "r3", "r2", "r1"]);
  });
});
