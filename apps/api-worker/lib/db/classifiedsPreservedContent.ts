import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody, byteLength, persistenceLimits } from "@tudomacae/classifieds-persistence/records";
import { jsonValue } from "./classifiedsSupport";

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
  return { catalog: record.body.items.map(item => (item !== null && typeof item === "object" && !Array.isArray(item) ? { ...item, source: undefined } : item)) };
}

/** Copies what the public saw, in the commit that stores the report: the owner may edit or delete it right after. A Negócio takes its offering catalog and its 25 newest ads along; the oldest texts give way to `copyBytes`, never a photo. */
export async function preserveContent(tx: Transaction, reportId: string, kind: ModerationTargetKind, content: StoredRecord, createdAt: number) {
  const [catalog, ads] = kind === "business"
    ? await Promise.all([tx.read("catalog", content.id), tx.page({ kind: "ad", profileId: content.id, order: "createdDesc" }).then(page => page.items)])
    : [null, []];
  await tx.read("audit", reportId, namespace);
  const texts = ads.map(({ id, body }) => ({ id, body }));
  const copy = () => jsonValue({ targetKind: kind, targetId: content.id, content: content.body, ...publicCatalog(catalog), ads: texts, photos: [content, ...ads].flatMap(photosOf), createdAt });
  while (texts.length && byteLength(JSON.stringify(copy())) > copyBytes) texts.pop();
  tx.put({ kind: "audit", namespace, id: reportId, body: asBody(copy()) });
}

/** Without `until`, the copy goes with the decision. */
export async function settlePreservedContent(tx: Transaction, reportId: string, until: number | undefined) {
  const record = await tx.read("audit", reportId, namespace);
  if (!record) return;
  if (until === undefined) tx.remove("audit", reportId, namespace);
  else tx.put({ ...record, body: { ...record.body, expiresAt: until } });
}

export async function isPhotoPreserved(database: D1Database, path: string) {
  return await database.prepare(`SELECT 1 FROM classifieds_records, json_each(classifieds_records.body, '$.photos') photo
    WHERE classifieds_records.kind = 'audit' AND classifieds_records.namespace = '${namespace}' AND photo.value = ? LIMIT 1`).bind(path).first() !== null;
}
