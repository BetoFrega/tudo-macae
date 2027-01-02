import { z } from "zod";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { visibleAdImages } from "@tudomacae/ads/visibility";
import type { ClassifiedsPersistence, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { allRecords } from "./classifiedsSupport";

type Reference = { kind: ModerationTargetKind; id: string };
export const withheldOf = ({ body }: StoredRecord) => z.array(z.string()).catch([]).parse(body.withheldPhotos ?? []);

/** The uploaded photos that one stored record holds, on the site or taken off it. */
function photosOf(record: StoredRecord) {
  const { photoPath, images } = record.body;
  if (record.kind === "ad") return visibleAdImages(images).map(({ path }) => path);
  return typeof photoPath === "string" ? [photoPath] : [];
}

/** The records that hold the photos of the content: a Negócio's photo, and those of its ads. */
export async function photoSources(persistence: ClassifiedsPersistence, { kind, id }: Reference) {
  const record = await persistence.read(kind === "ad" ? "ad" : "profile", id);
  if (!record) return [];
  const ads = kind === "ad" ? [] : (await allRecords(persistence, { kind: "ad", profileId: id })).items;
  return [record, ...ads].map(source => ({ kind: source.kind, id: source.id, photos: photosOf(source), withheld: withheldOf(source) }));
}
export type PhotoSource = Awaited<ReturnType<typeof photoSources>>[number];

const isOff = (source: PhotoSource, photo: string) => source.withheld.includes(photo);

/** The records that still have to change for these photos to leave or return; one commit may not fit them all. */
export function sourcesToChange(sources: PhotoSource[], remove: string[], show: string[]) {
  return sources.filter(source => source.photos.some(photo => (remove.includes(photo) && !isOff(source, photo)) || (show.includes(photo) && isOff(source, photo))));
}

/** Rewrites these records, inside the caller's transaction; every other field stays. */
export async function changeWithheld(tx: Transaction, sources: PhotoSource[], remove: string[], show: string[]) {
  await Promise.all(sources.map(async ({ kind, id, photos }) => {
    const record = await tx.read(kind, id);
    if (!record) return;
    const withheld = [...new Set([...withheldOf(record), ...remove.filter(photo => photos.includes(photo))])].filter(photo => !show.includes(photo));
    const { withheldPhotos: _previous, ...body } = record.body;
    tx.put({ ...record, body: { ...body, ...(withheld.length ? { withheldPhotos: withheld } : {}) } });
  }));
}
