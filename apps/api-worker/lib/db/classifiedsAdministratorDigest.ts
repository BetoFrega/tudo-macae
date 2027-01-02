import { z } from "zod";
import type { AdministratorDigestStore, NoticeFailure } from "@tudomacae/advertiser-identity/administratorDigest";
import type { ClassifiedsPersistence, StoredRecord } from "@tudomacae/classifieds-persistence";
import { asBody, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { readOpenReports } from "./classifiedsContentReports";
import { allRecords, jsonValue, parseStored, profileData } from "./classifiedsSupport";

const digestNamespace = "administrator_digest";
const digestId = "daily";
const failureNamespace = "administrator_notice_failure";
/** Hourly audit expiry deletes a failure after this; the digest reports it within a day. */
const failureRetentionMs = 30 * 24 * 60 * 60 * 1000;

const digestSchema = z.object({ checkedThrough: z.number() });
const failureSchema = z.union([
  z.object({ businessId: z.string(), businessTitle: z.string(), audience: z.enum(["administrators", "claimant", "owner"]), at: z.number() }),
  z.object({ moderated: z.object({ kind: z.enum(["business", "ad"]), title: z.string() }), audience: z.enum(["administrators", "owner"]), at: z.number() }),
  z.object({ reported: z.object({ kind: z.enum(["business", "ad"]), id: z.string().optional(), title: z.string() }), moment: z.enum(["received", "decided"]).optional(), audience: z.enum(["administrators", "reporter"]), at: z.number() }),
]);
const adSchema = z.object({
  title: z.string().default(""), slug: z.string().default(""), createdAt: z.number(), publishedAt: z.number().optional(),
  publicationState: z.string().optional(), deleting: z.boolean().optional(), userId: z.string().optional(), trashRestoreStatus: z.string().optional(), testFixture: z.literal(true).optional(),
});

export function createClassifiedsAdministratorDigestStore(persistence: ClassifiedsPersistence): AdministratorDigestStore {
  /** Newest first, so an ordinary day takes one page. */
  async function profilesSince(since: number) {
    const items: StoredRecord[] = [];
    let version: number | undefined;
    let after: string | undefined;
    do {
      // Without one version for every page, a Perfil created between two reads would sort before the cursor and never be reported.
      const page = await persistence.page({ kind: "profile", order: "createdDesc", ...(after ? { after } : {}) }, version);
      version ??= page.version;
      items.push(...page.items.filter(record => Number(record.body.createdAt) > since));
      after = page.items.some(record => Number(record.body.createdAt) <= since) ? undefined : page.next;
    } while (after);
    return items.map(record => profileData(record));
  }
  const every = (query: Parameters<typeof allRecords>[1]) => readBusinessCatalogSnapshot(() => allRecords(persistence, query)).then(result => result.items);
  return {
    async checkedThrough() {
      const record = await persistence.read("operation", digestId, digestNamespace);
      return record ? parseStored(digestSchema, record.body).checkedThrough : undefined;
    },
    async readSince(since) {
      const [profiles, ads, failures, openReports] = await Promise.all([
        readBusinessCatalogSnapshot(() => profilesSince(since)),
        // A draft may be published long after its creation, so creation order cannot bound this read.
        // The digest links to the public page, which a hidden Anúncio does not have.
        every({ kind: "ad", completedPublication: true, publiclyVisible: true }),
        every({ kind: "audit", namespace: failureNamespace }),
        readOpenReports(persistence),
      ]);
      return {
        profiles,
        ads: ads.map(record => ({ id: record.id, ...parseStored(adSchema, record.body) })),
        noticeFailures: failures.map(record => parseStored(failureSchema, record.body)),
        openReports: openReports.map(({ title, category, createdAt }) => ({ title, category, createdAt })),
      };
    },
    async saveCheckedThrough(at) {
      await persistence.transact(null, async (tx) => {
        await tx.read("operation", digestId, digestNamespace);
        tx.put({ kind: "operation", namespace: digestNamespace, id: digestId, body: asBody({ checkedThrough: at }) });
        return null;
      });
    },
  };
}

/** Keeps the notices that failed for the next daily digest. No address is stored. */
export async function recordNoticeFailures(persistence: ClassifiedsPersistence, failures: NoticeFailure[], newId: () => string) {
  for (let start = 0; start < failures.length; start += persistenceLimits.commands) await persistence.transact(null, async (tx) => {
    await Promise.all(failures.slice(start, start + persistenceLimits.commands).map(async (failure) => {
      const id = newId();
      await tx.read("audit", id, failureNamespace);
      tx.put({ kind: "audit", namespace: failureNamespace, id, body: asBody(jsonValue({ ...failure, createdAt: failure.at, expiresAt: failure.at + failureRetentionMs })) });
    }));
    return null;
  });
}
