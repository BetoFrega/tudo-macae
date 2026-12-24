import type { ModerationTargetKind } from "@tudomacae/advertiser-identity/moderation";
import type { StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { jsonValue } from "./classifiedsSupport";

/** An audit named after the report that asked for it, so the hourly expiry deletes it once its `expiresAt` passes. */
const namespace = "content_preserved";

const photosOf = ({ body }: StoredRecord) => [
  ...(typeof body.photoPath === "string" ? [body.photoPath] : []),
  ...(Array.isArray(body.images) ? body.images.flatMap(image => (image !== null && typeof image === "object" && !Array.isArray(image) && typeof image.path === "string" ? [image.path] : [])) : []),
];

/** Copies what the public saw, in the commit that stores the report: the owner may edit or delete it right after. A Negócio takes its 25 newest ads along. */
export async function preserveContent(tx: Transaction, reportId: string, kind: ModerationTargetKind, content: StoredRecord, createdAt: number) {
  const ads = kind === "business" ? (await tx.page({ kind: "ad", profileId: content.id, order: "createdDesc" })).items : [];
  await tx.read("audit", reportId, namespace);
  tx.put({ kind: "audit", namespace, id: reportId, body: asBody(jsonValue({
    targetKind: kind, targetId: content.id, content: content.body, ads: ads.map(({ id, body }) => ({ id, body })), photos: [content, ...ads].flatMap(photosOf), createdAt,
  })) });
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
