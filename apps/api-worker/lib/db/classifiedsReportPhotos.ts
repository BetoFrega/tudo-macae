import { z } from "zod";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { canDiscoverAd, hasCompletedPublication, visibleAdImages } from "@tudomacae/ads/visibility";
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

/**
 * Whether a report of the content may reach the photos of this record. A Negócio's page lists only the ads that the
 * public listing shows; an Anúncio's own page answers while it is paused too, and shows nothing of a draft or a hidden one.
 */
function isPublic({ kind, body }: StoredRecord, reported: Reference["kind"]) {
  if (kind !== "ad") return true;
  const ad = body as { publicationState?: string; status: string; deleting?: boolean; testFixture?: unknown; moderation?: unknown };
  if (reported === "business") return canDiscoverAd(ad);
  return hasCompletedPublication(ad) && !ad.deleting && !body.trashRestoreStatus && ad.moderation === undefined;
}

/** A Negócio's page shows the photos of its ads, and an Anúncio's page shows the photo of who advertises. */
async function related(persistence: ClassifiedsPersistence, record: StoredRecord) {
  if (record.kind !== "ad") return (await allRecords(persistence, { kind: "ad", profileId: record.id })).items;
  const { advertiserProfileId } = record.body;
  const advertiser = typeof advertiserProfileId === "string" ? await persistence.read("profile", advertiserProfileId) : null;
  return advertiser ? [advertiser] : [];
}

/** The records that hold the photos that the page of the content shows. */
export async function photoSources(persistence: ClassifiedsPersistence, { kind, id }: Reference) {
  const record = await persistence.read(kind === "ad" ? "ad" : "profile", id);
  if (!record) return [];
  return [record, ...await related(persistence, record)].map(source => ({ kind: source.kind, id: source.id, photos: photosOf(source), withheld: withheldOf(source), public: isPublic(source, kind) }));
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
