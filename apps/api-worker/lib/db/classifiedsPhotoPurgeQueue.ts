import type { PhotoPurgeQueue } from "@tudomacae/advertiser-identity/contentReportPhotos";
import type { ClassifiedsPersistence, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { z } from "zod";
import { readBusinessCatalogSnapshot } from "./classifiedsBusinessCatalog";
import { allRecords, jsonValue, parseStored } from "./classifiedsSupport";

const namespace = "report_photo_purge";
const schema = z.object({ targetKind: z.enum(["business", "ad"]), targetId: z.string(), photos: z.array(z.string()) });

/** One record per content holds the removed photos that the CDN may still serve. */
export function createPhotoPurgeQueue(persistence: ClassifiedsPersistence): PhotoPurgeQueue {
  type Reference = Parameters<PhotoPurgeQueue["queuePurge"]>[0];
  async function change({ kind, id }: Reference, photos: (queued: string[]) => string[]) {
    const key = `${kind}:${id}`;
    await persistence.transact(null, async (tx: Transaction) => {
      const stored = await tx.read("operation", key, namespace);
      const queued = photos(stored ? parseStored(schema, stored.body).photos : []);
      if (queued.length) tx.put({ kind: "operation", namespace, id: key, body: asBody(jsonValue({ targetKind: kind, targetId: id, photos: queued })) });
      else if (stored) tx.remove("operation", key, namespace);
      return null;
    });
  }
  return {
    queuePurge: (ref, photos) => change(ref, queued => [...new Set([...queued, ...photos])]),
    purgeDone: (ref, photos) => change(ref, queued => queued.filter(photo => !photos.includes(photo))),
    async queuedPurges() {
      const { items } = await readBusinessCatalogSnapshot(() => allRecords(persistence, { kind: "operation", namespace }));
      return items.map(({ body }) => {
        const { targetKind, targetId, photos } = parseStored(schema, body);
        return { kind: targetKind, id: targetId, photos };
      });
    },
  };
}
