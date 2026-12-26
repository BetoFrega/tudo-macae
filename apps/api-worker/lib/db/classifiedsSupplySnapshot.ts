import { z } from "zod";
import type { ClassifiedsPersistence, RecordKind } from "@tudomacae/classifieds-persistence";
import type { ActivityArea } from "@tudomacae/advertiser-identity/model";
import type { SupplySnapshotAd, SupplySnapshotStore } from "@tudomacae/advertiser-identity/supplySnapshot";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { activityAreaActive, allRecords, parseStored, profileData } from "./classifiedsSupport";
import { offeringCatalogStateSchema } from "@tudomacae/advertiser-identity/offeringCatalog";

// Only the fields the snapshot exports are parsed, so title, text, contacts and userId never leave the record.
// A status outside AdStatus reads as absent, which the snapshot reports as paused and not discoverable.
const adSchema = z.object({
  status: z.enum(["active", "paused", ""]).nullish().catch(undefined), publicationState: z.string().optional(), deleting: z.boolean().optional(),
  advertiserProfileId: z.string().optional(), categoryId: z.string().optional(), subcategoryId: z.string().optional(),
  createdAt: z.number(), updatedAt: z.number().optional(), testFixture: z.literal(true).optional(), moderation: z.unknown().optional(),
});

/** Each kind is read on its own pinned version; a write between kinds can make the snapshot straddle it. */
export function createClassifiedsSupplySnapshotStore(persistence: ClassifiedsPersistence, readInternalAccounts: () => Promise<ReadonlySet<string>>): SupplySnapshotStore {
  const every = (kind: RecordKind) => readBusinessCatalogSnapshot(() => allRecords(persistence, { kind })).then(result => result.items);
  return {
    async read() {
      const [ads, profiles, catalogs, internalAccounts] = await Promise.all([every("ad"), every("profile"), every("catalog"), readInternalAccounts()]);
      const areas = new Map<string, Promise<boolean>>();
      return {
        ads: ads.map((record): SupplySnapshotAd => {
          const { status, ...ad } = parseStored(adSchema, record.body);
          return { id: record.id, ...ad, ...(status === undefined ? {} : { status }) };
        }),
        identities: profiles.map(record => profileData(record)),
        // A catalog counts when it has something to show: not withdrawn and with a visible item.
        enabledCatalogs: new Set(catalogs.filter((record) => {
          const { withdrawn, items } = parseStored(offeringCatalogStateSchema, record.body);
          return !withdrawn && items.some(item => item.visible);
        }).map(record => record.id)),
        activityAreas: { isActive: (area: ActivityArea) => {
          const key = JSON.stringify([area.categoryId, area.subcategoryId]);
          if (!areas.has(key)) areas.set(key, activityAreaActive(persistence, area));
          return areas.get(key)!;
        } },
        internalAccounts,
      };
    },
  };
}
