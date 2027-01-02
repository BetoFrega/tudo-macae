import { expect, test } from "vitest";
import { createClassifiedsPersistence } from "../classifieds";
import { createClassifiedsBusinessReferrals } from "../lib/db/classifiedsBusinessReferrals";
import { profileData } from "../lib/db/classifiedsSupport";
import { classifiedsDatabase, now } from "./classifiedsRuntimeHarness";
import { seedStore } from "./classifiedsRuntimePointsStoreTests";

test("referral progress costs the same reads for one Business or several", async () => {
  await seedStore();
  const database = await classifiedsDatabase();
  const persistence = createClassifiedsPersistence({ database });
  let reads = 0;
  const counted = new Proxy(persistence, { get(target, key, receiver) {
    if (key !== "page") return Reflect.get(target, key, receiver);
    return (...args: Parameters<typeof persistence.page>) => {
      reads += 1;
      return target.page(...args);
    };
  } });
  const business = async (id: string) => profileData((await persistence.read("profile", id))!);
  const { progress } = createClassifiedsBusinessReferrals(counted, database, () => now);

  expect(await progress.assess([await business("bolos")])).toMatchObject([{ businessId: "bolos", hasPublishedAd: true, validReferrals: 1, points: 20 }]);
  const single = reads;
  reads = 0;
  expect(await progress.assess([await business("trilhas"), await business("bolos"), await business("paes")])).toMatchObject([
    { businessId: "trilhas", hasPublishedAd: false, validReferrals: 1, points: 10 },
    { businessId: "bolos", hasPublishedAd: true, validReferrals: 1, points: 20 },
    { businessId: "paes", hasPublishedAd: true, validReferrals: 0, points: 10 },
  ]);
  expect(reads).toBe(single);
});
