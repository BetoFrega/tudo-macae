import { hasCompletedPublication } from "@tudomacae/ads/visibility";
import type { AdministratorDigestStore, FailedNotice } from "@tudomacae/advertiser-identity/administratorDigest";
import { PersistenceConflict, type ClassifiedsPersistence, type Transaction } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { z } from "zod";
import { data as adData } from "./classifiedsAdsRecords";
import { allRecords, jsonValue, parseStored, profileData } from "./classifiedsSupport";

const namespace = "administrator_digest";
/** One record holds the last day taken and the last period closed, and another the failed notices, so digests never accumulate records. */
const periodId = "period";
const failuresId = "failed_notices";
/** Past this many unreported failures the oldest give way; each is also a `business_claim_notice_failed` log. */
const maxFailedNotices = 100;

const periodSchema = z.object({ day: z.string().optional(), closedAt: z.number().optional() });
const failuresSchema = z.object({ notices: z.array(z.object({
  businessId: z.string(), businessTitle: z.string(), recipient: z.enum(["claimant", "owner", "administrators"]), at: z.number(),
})) });

type Reader = Pick<ClassifiedsPersistence | Transaction, "read">;
const readPeriod = async (reader: Reader) => parseStored(periodSchema, (await reader.read("operation", periodId, namespace))?.body ?? {});
const readFailures = async (reader: Reader) => parseStored(failuresSchema, (await reader.read("operation", failuresId, namespace))?.body ?? { notices: [] }).notices;
const put = (tx: Transaction, id: string, value: unknown) => tx.put({ kind: "operation", namespace, id, body: asBody(jsonValue(value)) });

/** Keeps e-mails that never left for the next digest. */
export async function recordFailedNotices(persistence: ClassifiedsPersistence, failed: FailedNotice[]) {
  await persistence.transact(null, async (tx) => {
    put(tx, failuresId, { notices: [...await readFailures(tx), ...failed].slice(-maxFailedNotices) });
    return null;
  });
}

export function createClassifiedsAdministratorDigestStore(persistence: ClassifiedsPersistence): AdministratorDigestStore {
  return {
    async reserveDay(day) {
      try {
        const reserved = await persistence.transact(null, async (tx) => {
          const period = await readPeriod(tx);
          if (period.day === day) return null;
          put(tx, periodId, { ...period, day });
          return { closedAt: period.closedAt ?? null };
        });
        const value = z.object({ closedAt: z.number().nullable() }).nullable().parse(reserved.value);
        return value ? { closedAt: value.closedAt ?? undefined } : false;
      }
      catch (error) {
        // A concurrent run took the day between this run's read and commit.
        if (error instanceof PersistenceConflict) return false;
        throw error;
      }
    },
    async releaseDay(day) {
      await persistence.transact(null, async (tx) => {
        const period = await readPeriod(tx);
        if (period.day === day) put(tx, periodId, { closedAt: period.closedAt });
        return null;
      });
    },
    async close(closedAt) {
      await persistence.transact(null, async (tx) => {
        const [period, failures] = [await readPeriod(tx), await readFailures(tx)];
        put(tx, periodId, { ...period, closedAt });
        if (failures.length > 0) put(tx, failuresId, { notices: failures.filter(({ at }) => at > closedAt) });
        return null;
      });
    },
    async read() {
      const [profiles, ads, failedNotices] = await Promise.all([
        allRecords(persistence, { kind: "profile" }), allRecords(persistence, { kind: "ad" }), readFailures(persistence),
      ]);
      return {
        profiles: profiles.items.map(record => profileData(record))
          .filter(profile => profile.trashedAt === undefined)
          .map(({ id, title, userId, createdAt }) => ({ id, title, slug: "", ownerId: userId, createdAt })),
        ads: ads.items.map(adData)
          .filter(ad => !ad.testFixture && !ad.deleting && !ad.trashRestoreStatus && hasCompletedPublication(ad.publicationState === undefined ? {} : { publicationState: ad.publicationState }))
          .map(({ id, title, slug, userId, createdAt }) => ({ id, title, slug, ownerId: userId, createdAt })),
        failedNotices,
      };
    },
  };
}
