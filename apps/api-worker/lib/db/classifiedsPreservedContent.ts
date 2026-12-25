import { PUBLIC_AD_PAGE_SIZE } from "@tudomacae/ads/publicDiscovery";
import { visibleAdImages } from "@tudomacae/ads/visibility";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import { offeringCatalogStateSchema, publicOfferings } from "@tudomacae/advertiser-identity/offeringCatalog";
import type { StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, byteLength, persistenceLimits, stableJson } from "@tudomacae/classifieds-persistence/records";
import { z } from "zod";
import { activityAreaActive, jsonValue } from "./classifiedsSupport";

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

/** A catalog that cannot be read is not on the page either, and must not make the report fail. */
function publicCatalog(record: StoredRecord | null) {
  const { data } = offeringCatalogStateSchema.safeParse(record?.body);
  const items = data ? publicOfferings(data) : [];
  return items.length > 0 ? { catalog: { items } } : {};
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
interface PublicContent { ownerId?: string; content: Body; advertiser?: Body; catalog?: { items: ReturnType<typeof publicOfferings> }; ads: PreservedAd[]; /** More ads were left unread. */ partial?: true; photos: string[] }
type AdSelection = { ownHide: "none" | "precaution"; most: number };
/** The first page of ads as the site shows it, and beside it those that a report took off the site and no administrator has decided on: they never take the place of a public one. */
const copiedAds: AdSelection[] = [{ ownHide: "precaution", most: PUBLIC_AD_PAGE_SIZE }, { ownHide: "none", most: PUBLIC_AD_PAGE_SIZE }];
/** Room for every copied ad, since a restored one is public again and pushes others out of the first page. */
const comparedAds: AdSelection[] = [{ ownHide: "none", most: 2 * PUBLIC_AD_PAGE_SIZE }];

async function activeAds(reader: Reader, profileId: string, selections: AdSelection[], alreadyRead: number) {
  const ads: PreservedAd[] = [];
  let bytes = alreadyRead;
  let partial = false;
  for (const { ownHide, most } of selections) {
    if (bytes >= readBytes && ads.length > 0) return { ads, partial: true };
    let taken = 0;
    let after: string | undefined;
    do {
      const page = await reader.page({ kind: "ad", profileId, status: "active", ownHide, completedPublication: true, order: "createdDesc", limit: Math.min(persistenceLimits.pageItems, most - taken), ...(after ? { after } : {}) });
      ads.push(...page.items.map(ad => ({ id: ad.id, ...ownerOf(ad), body: shownAd(ad) })));
      taken += page.items.length;
      bytes += byteLength(JSON.stringify(page.items));
      after = page.next;
    } while (after && taken < most && bytes < readBytes);
    if (after && taken < most) partial = true;
  }
  return { ads: ads.sort((left, right) => Number(right.body.createdAt) - Number(left.body.createdAt)), partial };
}

/** What the page of the content shows. An Anúncio takes along who advertises it. A Negócio takes its offering catalog and active ads along, newest first, even while it is hidden: a corrected report may arrive after the first one hid it. */
async function publicContent(reader: Reader, kind: ModerationTargetKind, content: StoredRecord, selections: AdSelection[]): Promise<PublicContent> {
  if (kind === "ad") {
    const profile = typeof content.body.advertiserProfileId === "string" ? await reader.read("profile", content.body.advertiserProfileId) : null;
    const advertiser = profile && advertiserOf(profile);
    const ad = shownAd(content);
    return { ...ownerOf(content), content: ad, ...(advertiser ? { advertiser } : {}), ads: [], photos: [{ body: ad }, ...(advertiser ? [{ body: advertiser }] : [])].flatMap(photosOf) };
  }
  const [stored, offered] = await Promise.all([reader.read("catalog", content.id), hasOfferingsPage(reader, content)]);
  const { ads, partial } = await activeAds(reader, content.id, selections, byteLength(JSON.stringify([content, stored])));
  const business = shownBusiness(content);
  return { ...ownerOf(content), content: business, ...(offered ? publicCatalog(stored) : {}), ads, ...(partial ? { partial } : {}), photos: [{ body: business }, ...ads].flatMap(photosOf) };
}

/** Copies the content in the commit that stores the report: the owner may edit or delete it right after. The texts of the oldest ads give way to `copyBytes`, never a photo. */
export async function preserveContent(tx: Transaction, reportId: string, kind: ModerationTargetKind, content: StoredRecord, createdAt: number) {
  const [found] = await Promise.all([publicContent(tx, kind, content, copiedAds), tx.read("audit", reportId, namespace)]);
  const total = found.ads.length;
  const copy = () => jsonValue({ targetKind: kind, targetId: content.id, ...found, ...(found.ads.length < total ? { partial: true as const } : {}), createdAt });
  while (found.ads.length && byteLength(JSON.stringify(copy())) > copyBytes) found.ads.pop();
  tx.put({ kind: "audit", namespace, id: reportId, body: asBody(copy()) });
}

const same = (left: unknown, right: unknown) => stableJson(jsonValue(left ?? null)) === stableJson(jsonValue(right ?? null));
/** Whether the site still shows all that the copy holds. Any doubt counts as a change, because the copy may be the only evidence left. A hide of the reported content itself does not count: the queue already shows it. */
function stillShown(copy: Body, now: PublicContent) {
  if (copy.partial || !Array.isArray(copy.ads) || !same(copy.content, now.content) || !same(copy.catalog, now.catalog) || !same(copy.advertiser, now.advertiser)) return false;
  // `now` holds no hidden ad, even one already hidden when the report arrived: nobody judges it by the Negócio's page.
  return (copy.ads as PreservedAd[]).every(ad => now.ads.some(({ id, body }) => id === ad.id && same(ad.body, body)));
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
