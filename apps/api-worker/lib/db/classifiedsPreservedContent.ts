import { PUBLIC_AD_PAGE_SIZE } from "@tudomacae/ads/publicDiscovery";
import { visibleAdImages } from "@tudomacae/ads/visibility";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { offeringCatalogStateSchema, publicOfferings, type CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, byteLength, persistenceLimits, stableJson } from "@tudomacae/classifieds-persistence/records";
import { z } from "zod";
import { withheldOf } from "./classifiedsReportPhotos";
import { activityAreaActive, allRecords, jsonValue } from "./classifiedsSupport";

/** An audit named after the report that asked for it, so the hourly expiry deletes it once its `expiresAt` passes. */
const namespace = "content_preserved";

const photosOf = ({ body }: Pick<StoredRecord, "body">) => [
  ...(typeof body.photoPath === "string" ? [body.photoPath] : []),
  ...(Array.isArray(body.images) ? body.images.flatMap(image => (image !== null && typeof image === "object" && !Array.isArray(image) && typeof image.path === "string" ? [image.path] : [])) : []),
];

/** Below the record limit, so an owner with very long texts cannot make the report itself fail. */
const copyBytes = persistenceLimits.recordBytes - 100_000;

/** Ads stop being read past these bytes, so that the reads of one commit fit it even with records as large as the limit: one more page, the copy to compare and the rest of the commit still fit. */
const readBytes = 1_800_000;

/** Whether the Negócio has its page, the only one that shows the offerings: its advertiser page answers without an active area, and shows none. A hide is left out on purpose, since the queue already shows it. */
async function hasOfferingsPage(reader: Reader, { body: { activityAreas } }: StoredRecord) {
  const areas = z.array(z.object({ categoryId: z.string(), subcategoryId: z.string() })).catch([]).parse(activityAreas);
  return (await Promise.all(areas.map(area => activityAreaActive(reader, area)))).includes(true);
}

/** The release of the offering catalog for one Negócio. */
export type OfferingRelease = (businessId: string) => Promise<CatalogFlagDecision>;

/** The offerings under the three conditions of their public read. `whenUnknown` answers for a release that cannot be read: the copy takes the offerings in, and the comparison takes them as gone, so both keep evidence. A stored catalog that cannot be read is not on the page either, and must not make the report fail. */
async function publicCatalog(reader: Reader, business: StoredRecord, stored: StoredRecord | null, release: OfferingRelease, whenUnknown: boolean) {
  const { data } = offeringCatalogStateSchema.safeParse(stored?.body);
  const items = data ? publicOfferings(data) : [];
  if (items.length === 0 || !await hasOfferingsPage(reader, business)) return {};
  const decision = await release(business.id).catch(() => "unavailable" as const);
  return decision === "enabled" || (decision === "unavailable" && whenUnknown) ? { catalog: { items } } : {};
}

type Body = StoredRecord["body"];
const pick = (value: object, fields: string[]) => Object.fromEntries(Object.entries(value).filter(([field]) => fields.includes(field)));
const advertiserFields = ["title", "description", "photoPath", "contacts"];

/** What the page of an Anúncio shows, plus `deleting`, which takes it off the site. A stored field left out, such as a reserved upload, neither enters the copy nor counts as a change. */
const shownAd = ({ body }: StoredRecord) => jsonValue({
  ...pick(body, ["title", "text", "slug", "categoryId", "subcategoryId", "advertiserProfileId", "status", "createdAt", "deleting"]),
  images: visibleAdImages(body.images).map(image => pick(image, ["id", "path", "order", "title", "description"])),
}) as Body;

/** What the page of a Negócio shows, plus `trashedAt`, which takes it off the site. */
const shownBusiness = ({ body }: StoredRecord) => pick(body, [...advertiserFields, "activityAreas", "trashedAt"]) as Body;

/** Who advertises, as the page of an Anúncio shows it. */
const advertiserOf = ({ body }: StoredRecord) => pick(body, advertiserFields) as Body;

/** Whose account published it: evidence that no page shows, so it stays beside what is compared. */
const ownerOf = ({ body: { userId } }: StoredRecord) => (typeof userId === "string" ? { ownerId: userId } : {});

type Reader = Pick<Transaction, "read" | "page">;
type PreservedAd = { id: string; ownerId?: string; body: Body };
interface PublicContent { ownerId?: string; content: Body; advertiser?: Body; catalog?: { items: ReturnType<typeof publicOfferings> }; ads: PreservedAd[]; /** More ads were left unread. */ partial?: true; /** Photos that were off the site; the copy keeps them all the same. */ off: string[]; photos: string[] }
type Purpose = { most: number; whenUnknown: boolean };
/** The first page of ads as the site shows it. */
const copying: Purpose = { most: PUBLIC_AD_PAGE_SIZE, whenUnknown: true };
/** Room for every copied ad, since a restored one is public again and pushes others out of the first page. */
const comparing: Purpose = { most: 2 * PUBLIC_AD_PAGE_SIZE, whenUnknown: false };

const activeAdsOf = (profileId: string) => ({ kind: "ad", profileId, status: "active", completedPublication: true, order: "createdDesc" }) as const;
const newestFirst = (left: { body: Body }, right: { body: Body }) => Number(right.body.createdAt) - Number(left.body.createdAt);

/** Read apart from the texts, which `readBytes` may leave out: the cleanup spares only the photos that the copy names. */
async function copiedAdPhotos(tx: Transaction, profileId: string) {
  const { items } = await allRecords(tx, { ...activeAdsOf(profileId), withoutOwnHide: true, photosOnly: true }, undefined, copying.most);
  return items.sort(newestFirst).flatMap(photosOf);
}

async function activeAds(reader: Reader, profileId: string, most: number, alreadyRead: number) {
  const off: string[] = [];
  const ads: PreservedAd[] = [];
  let bytes = alreadyRead;
  let after: string | undefined;
  do {
    const page = await reader.page({ ...activeAdsOf(profileId), withoutOwnHide: true, limit: Math.min(persistenceLimits.pageItems, most - ads.length), ...(after ? { after } : {}) });
    ads.push(...page.items.map(ad => ({ id: ad.id, ...ownerOf(ad), body: shownAd(ad) })));
    off.push(...page.items.flatMap(withheldOf));
    bytes += byteLength(JSON.stringify(page.items));
    after = page.next;
  } while (after && ads.length < most && bytes < readBytes);
  return { ads: ads.sort(newestFirst), partial: after !== undefined && ads.length < most, off };
}

/** What the page of the content shows. An Anúncio takes along who advertises it. A Negócio takes its offering catalog and active ads along, newest first. */
async function publicContent(reader: Reader, kind: ModerationTargetKind, content: StoredRecord, release: OfferingRelease, { most, whenUnknown }: Purpose): Promise<PublicContent> {
  if (kind === "ad") {
    const profile = typeof content.body.advertiserProfileId === "string" ? await reader.read("profile", content.body.advertiserProfileId) : null;
    const advertiser = profile && advertiserOf(profile);
    const ad = shownAd(content);
    return { ...ownerOf(content), content: ad, ...(advertiser ? { advertiser } : {}), ads: [], off: [content, ...(profile ? [profile] : [])].flatMap(withheldOf), photos: [{ body: ad }, ...(advertiser ? [{ body: advertiser }] : [])].flatMap(photosOf) };
  }
  const stored = await reader.read("catalog", content.id);
  const [catalog, { ads, partial, off }] = await Promise.all([
    publicCatalog(reader, content, stored, release, whenUnknown),
    activeAds(reader, content.id, most, byteLength(JSON.stringify([content, stored]))),
  ]);
  const business = shownBusiness(content);
  return { ...ownerOf(content), content: business, ...catalog, ads, ...(partial ? { partial } : {}), off: [...withheldOf(content), ...off], photos: photosOf({ body: business }) };
}

/** Copies the content in the commit that stores the report: the owner may edit or delete it right after. The texts of the oldest ads give way to `copyBytes`, never a photo. */
export async function preserveContent(tx: Transaction, reportId: string, kind: ModerationTargetKind, content: StoredRecord, release: OfferingRelease, createdAt: number) {
  const [found, adPhotos] = await Promise.all([publicContent(tx, kind, content, release, copying), kind === "business" ? copiedAdPhotos(tx, content.id) : [], tx.read("audit", reportId, namespace)]);
  found.photos.push(...adPhotos);
  const total = found.ads.length;
  const copy = () => jsonValue({ targetKind: kind, targetId: content.id, ...found, ...(found.ads.length < total ? { partial: true as const } : {}), createdAt });
  while (found.ads.length && byteLength(JSON.stringify(copy())) > copyBytes) found.ads.pop();
  tx.put({ kind: "audit", namespace, id: reportId, body: asBody(copy()) });
}

const same = (left: unknown, right: unknown) => stableJson(jsonValue(left ?? null)) === stableJson(jsonValue(right ?? null));
/** Whether the site still shows all that the copy holds. Any doubt counts as a change, because the copy may be the only evidence left. A hide of the reported content itself does not count: the queue already shows it. */
function stillShown(copy: Body, now: PublicContent) {
  const listed = (value: unknown) => (Array.isArray(value) ? value : []);
  const [copied, offThen] = [listed(copy.photos), listed(copy.off)];
  if (now.off.some(photo => copied.includes(photo) && !offThen.includes(photo))) return false;
  if (copy.partial || !Array.isArray(copy.ads) || !same(copy.content, now.content) || !same(copy.catalog, now.catalog) || !same(copy.advertiser, now.advertiser)) return false;
  // `now` holds no hidden ad, even one already hidden when the report arrived: nobody judges it by the Negócio's page.
  return (copy.ads as PreservedAd[]).every(ad => now.ads.some(({ id, body }) => id === ad.id && same(ad.body, body)));
}

/** Tells, for each of these reports with a copy, whether the content changed after it. */
export async function preservedContentChanges(reader: Reader, kind: ModerationTargetKind, content: StoredRecord | null, release: OfferingRelease, reportIds: string[]) {
  const copies = (await Promise.all(reportIds.map(id => reader.read("audit", id, namespace)))).filter(copy => copy !== null);
  const now = content && copies.length ? await publicContent(reader, kind, content, release, comparing) : null;
  return new Map(copies.map(copy => [copy.id, { copy, changed: !now || !stillShown(copy.body, now) }]));
}

/** Without `until`, the copy goes with the decision. */
export function settlePreservedContent(tx: Transaction, copy: StoredRecord, until: number | undefined) {
  if (until === undefined) tx.remove("audit", copy.id, namespace);
  else tx.put({ ...copy, body: { ...copy.body, expiresAt: until } });
}

export async function preservedPhotos(database: D1Database, paths: string[]) {
  if (paths.length === 0) return new Set<string>();
  const { results } = await database.prepare(`SELECT DISTINCT photo.value AS path FROM classifieds_records, json_each(classifieds_records.body, '$.photos') photo
    WHERE classifieds_records.kind = 'audit' AND classifieds_records.namespace = '${namespace}' AND photo.value IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(paths)).all<{ path: string }>();
  return new Set(results.map(row => row.path));
}
