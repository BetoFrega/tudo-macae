import { PUBLIC_AD_PAGE_SIZE } from "@tudomacae/ads/publicDiscovery";
import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, byteLength, persistenceLimits, stableJson } from "@tudomacae/classifieds-persistence/records";
import { allRecords, jsonValue } from "./classifiedsSupport";

/** An audit named after the report that asked for it, so the hourly expiry deletes it once its `expiresAt` passes. */
const namespace = "content_preserved";

const photosOf = ({ body }: StoredRecord) => [
  ...(typeof body.photoPath === "string" ? [body.photoPath] : []),
  ...(Array.isArray(body.images) ? body.images.flatMap(image => (image !== null && typeof image === "object" && !Array.isArray(image) && typeof image.path === "string" ? [image.path] : [])) : []),
];

/** Below the record limit, so an owner with very long texts cannot make the report itself fail. */
const copyBytes = persistenceLimits.recordBytes - 100_000;

/** What the public reads of an offering; the `source` addresses alone could fill a record. */
function publicCatalog(record: StoredRecord | null) {
  if (!Array.isArray(record?.body.items)) return {};
  return { catalog: { enabled: record.body.enabled ?? null, items: record.body.items.map(item => (item !== null && typeof item === "object" && !Array.isArray(item) ? { ...item, source: undefined } : item)) } };
}

type Reader = Pick<Transaction, "read" | "page">;
/** What the page of the content shows. A Negócio takes its offering catalog and the active ads of its first page along, also those that a report took off the site and no administrator has decided on: a corrected report may arrive after the first one hid the content. */
async function publicContent(reader: Reader, kind: ModerationTargetKind, content: StoredRecord) {
  const [catalog, ads] = kind === "business"
    ? await Promise.all([reader.read("catalog", content.id), allRecords(reader, { kind: "ad", profileId: content.id, status: "active", withoutDecidedHide: true, completedPublication: true, order: "createdDesc" }, undefined, PUBLIC_AD_PAGE_SIZE).then(ads => ads.items)])
    : [null, []];
  return { content: content.body, ...publicCatalog(catalog), ads: ads.map(({ id, body }) => ({ id, body })), photos: [content, ...ads].flatMap(photosOf) };
}

/** Copies the content in the commit that stores the report: the owner may edit or delete it right after. The texts of the oldest ads give way to `copyBytes`, never a photo. */
export async function preserveContent(tx: Transaction, reportId: string, kind: ModerationTargetKind, content: StoredRecord, createdAt: number) {
  const [found] = await Promise.all([publicContent(tx, kind, content), tx.read("audit", reportId, namespace)]);
  const total = found.ads.length;
  const copy = () => jsonValue({ targetKind: kind, targetId: content.id, ...found, ...(found.ads.length < total ? { partial: true } : {}), createdAt });
  while (found.ads.length && byteLength(JSON.stringify(copy())) > copyBytes) found.ads.pop();
  tx.put({ kind: "audit", namespace, id: reportId, body: asBody(copy()) });
}

const same = (left: unknown, right: unknown) => stableJson(jsonValue(left ?? null)) === stableJson(jsonValue(right ?? null));
/** The queue already shows whether the reported content itself is hidden. Hiding and restoring it change nothing else but the `revision`, which every write of a profile raises. */
const withoutHide = (body: unknown) => ({ ...(body as StoredRecord["body"]), moderation: undefined, revision: undefined });
type PreservedAd = { id: string; body: StoredRecord["body"] };
/** Whether the site still shows all that the copy holds. Any doubt counts as a change, because the copy may be the only evidence left. */
function stillShown(copy: StoredRecord["body"], now: Awaited<ReturnType<typeof publicContent>>) {
  if (copy.partial || !Array.isArray(copy.ads) || !same(withoutHide(copy.content), withoutHide(now.content)) || !same(copy.catalog, "catalog" in now ? now.catalog : null)) return false;
  // Nobody judges a hidden ad by the Negócio's page, even one already hidden when the report arrived. An ad out of the page is absent.
  const shown = now.ads.filter(({ body }) => body.moderation === undefined);
  return (copy.ads as PreservedAd[]).every(ad => shown.some(({ id, body }) => id === ad.id && same(withoutHide(ad.body), withoutHide(body))));
}

/** Tells, for each of these reports with a copy, whether the content changed after it. */
export async function preservedContentChanges(reader: Reader, kind: ModerationTargetKind, content: StoredRecord | null, reportIds: string[]) {
  const copies = (await Promise.all(reportIds.map(id => reader.read("audit", id, namespace)))).filter(copy => copy !== null);
  const now = content && copies.length ? await publicContent(reader, kind, content) : null;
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
