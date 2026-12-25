import { PUBLIC_AD_PAGE_SIZE } from "@tudomacae/ads/publicDiscovery";
import { visibleAdImages } from "@tudomacae/ads/visibility";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { offeringCatalogStateSchema, publicOfferings } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, byteLength, persistenceLimits, stableJson } from "@tudomacae/classifieds-persistence/records";
import { allRecords, jsonValue } from "./classifiedsSupport";

/** An audit named after the report that asked for it, so the hourly expiry deletes it once its `expiresAt` passes. */
const namespace = "content_preserved";

const photosOf = ({ body }: Pick<StoredRecord, "body">) => [
  ...(typeof body.photoPath === "string" ? [body.photoPath] : []),
  ...(Array.isArray(body.images) ? body.images.flatMap(image => (image !== null && typeof image === "object" && !Array.isArray(image) && typeof image.path === "string" ? [image.path] : [])) : []),
];

/** Below the record limit, so an owner with very long texts cannot make the report itself fail. */
const copyBytes = persistenceLimits.recordBytes - 100_000;

/** A catalog that cannot be read is not on the page either, and must not make the report fail. */
function publicCatalog(record: StoredRecord | null) {
  const { data } = offeringCatalogStateSchema.safeParse(record?.body);
  const items = data ? publicOfferings(data) : [];
  return items.length > 0 ? { catalog: { items } } : {};
}

/** Without the photos still being uploaded, which no page shows. */
const shownAd = ({ body }: StoredRecord) => ({ ...body, images: jsonValue(visibleAdImages(body.images)) }) as StoredRecord["body"];

/** Who advertises, as the page of an Anúncio shows it. */
const advertiserOf = ({ body: { title, description, photoPath, contacts } }: StoredRecord) => jsonValue({ title, description, photoPath, contacts }) as StoredRecord["body"];

type Reader = Pick<Transaction, "read" | "page">;
type PreservedAd = { id: string; body: StoredRecord["body"] };
interface PublicContent { content: StoredRecord["body"]; advertiser?: StoredRecord["body"]; catalog?: { items: ReturnType<typeof publicOfferings> }; ads: PreservedAd[]; photos: string[] }
type AdSelection = { ownHide: "none" | "precaution"; most: number };
/** The first page of ads as the site shows it, and beside it those that a report took off the site and no administrator has decided on: they never take the place of a public one. */
const copiedAds: AdSelection[] = [{ ownHide: "none", most: PUBLIC_AD_PAGE_SIZE }, { ownHide: "precaution", most: PUBLIC_AD_PAGE_SIZE }];
/** Room for every copied ad, since a restored one is public again and pushes others out of the first page. */
const comparedAds: AdSelection[] = [{ ownHide: "none", most: 2 * PUBLIC_AD_PAGE_SIZE }];

/** What the page of the content shows. An Anúncio takes along who advertises it. A Negócio takes its offering catalog and active ads along, newest first, even while it is hidden: a corrected report may arrive after the first one hid it. */
async function publicContent(reader: Reader, kind: ModerationTargetKind, content: StoredRecord, selections: AdSelection[]): Promise<PublicContent> {
  if (kind === "ad") {
    const profile = typeof content.body.advertiserProfileId === "string" ? await reader.read("profile", content.body.advertiserProfileId) : null;
    const advertiser = profile && advertiserOf(profile);
    const ad = shownAd(content);
    return { content: ad, ...(advertiser ? { advertiser } : {}), ads: [], photos: [{ body: ad }, ...(advertiser ? [{ body: advertiser }] : [])].flatMap(photosOf) };
  }
  const activeAds = async ({ ownHide, most }: AdSelection) =>
    (await allRecords(reader, { kind: "ad", profileId: content.id, status: "active", ownHide, completedPublication: true, order: "createdDesc" }, undefined, most)).items;
  const [catalog, ...pages] = await Promise.all([reader.read("catalog", content.id), ...selections.map(activeAds)]);
  const ads = pages.flat().map(ad => ({ id: ad.id, body: shownAd(ad) })).sort((left, right) => Number(right.body.createdAt) - Number(left.body.createdAt));
  return { content: content.body, ...publicCatalog(catalog), ads, photos: [content, ...ads].flatMap(photosOf) };
}

/** Copies the content in the commit that stores the report: the owner may edit or delete it right after. The texts of the oldest ads give way to `copyBytes`, never a photo. */
export async function preserveContent(tx: Transaction, reportId: string, kind: ModerationTargetKind, content: StoredRecord, createdAt: number) {
  const [found] = await Promise.all([publicContent(tx, kind, content, copiedAds), tx.read("audit", reportId, namespace)]);
  const total = found.ads.length;
  const copy = () => jsonValue({ targetKind: kind, targetId: content.id, ...found, ...(found.ads.length < total ? { partial: true } : {}), createdAt });
  while (found.ads.length && byteLength(JSON.stringify(copy())) > copyBytes) found.ads.pop();
  tx.put({ kind: "audit", namespace, id: reportId, body: asBody(copy()) });
}

const same = (left: unknown, right: unknown) => stableJson(jsonValue(left ?? null)) === stableJson(jsonValue(right ?? null));
/** The queue already shows whether the reported content itself is hidden. Hiding and restoring it change nothing else but the `revision`, which every write of a profile raises. */
const withoutHide = (body: unknown) => ({ ...(body as StoredRecord["body"]), moderation: undefined, revision: undefined });
/** Whether the site still shows all that the copy holds. Any doubt counts as a change, because the copy may be the only evidence left. */
function stillShown(copy: StoredRecord["body"], now: PublicContent) {
  if (copy.partial || !Array.isArray(copy.ads) || !same(withoutHide(copy.content), withoutHide(now.content)) || !same(copy.catalog, now.catalog) || !same(copy.advertiser, now.advertiser)) return false;
  // `now` holds no hidden ad, even one already hidden when the report arrived: nobody judges it by the Negócio's page.
  return (copy.ads as PreservedAd[]).every(ad => now.ads.some(({ id, body }) => id === ad.id && same(withoutHide(ad.body), withoutHide(body))));
}

/** Tells, for each of these reports with a copy, whether the content changed after it. */
export async function preservedContentChanges(reader: Reader, kind: ModerationTargetKind, content: StoredRecord | null, reportIds: string[]) {
  const copies = (await Promise.all(reportIds.map(id => reader.read("audit", id, namespace)))).filter(copy => copy !== null);
  const now = content && copies.length ? await publicContent(reader, kind, content, comparedAds) : null;
  return new Map(copies.map(copy => [copy.id, { copy, changed: !now || !stillShown(copy.body, now) }]));
}

/** Without `until`, the copy goes with the decision. */
export function settlePreservedContent(tx: Transaction, copy: StoredRecord, until: number | undefined) {
  if (until === undefined) tx.remove("audit", copy.id, namespace);
  else tx.put({ ...copy, body: { ...copy.body, expiresAt: until } });
}

export async function isPhotoPreserved(database: D1Database, path: string) {
  return await database.prepare(`SELECT 1 FROM classifieds_records, json_each(classifieds_records.body, '$.photos') photo
    WHERE classifieds_records.kind = 'audit' AND classifieds_records.namespace = '${namespace}' AND photo.value = ? LIMIT 1`).bind(path).first() !== null;
}
