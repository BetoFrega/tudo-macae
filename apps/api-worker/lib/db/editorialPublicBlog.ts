import { z } from "zod";
import type { EditorialPersistence, PublicationRecords, StoredRecord } from "@tudomacae/editorial-persistence";
import type { ListedArticle, PublicBlogDependencies } from "@tudomacae/editorial-blog/publicBlog";
import type { ArticleEditionReceipt, PublicationReadState } from "@tudomacae/editorial-blog/publishedArticle";
import { articleReaderContentSchema } from "@tudomacae/editorial-blog/publicProtocol";
import { parseStoredMedia, readPages, toMedia } from "./editorialMedia";

const pageSize = 20;
export const grantSchema = z.object({ operationId: z.string(), submissionId: z.string().optional(), articleId: z.string(), mediaId: z.string(), revision: z.number().int().nonnegative(), digest: z.string() });
const receiptSchema = z.looseObject({
  operationId: z.string(), articleId: z.string(), status: z.string(),
  content: articleReaderContentSchema,
  grants: z.array(grantSchema),
  corrections: z.array(z.object({ summary: z.string(), createdAt: z.number(), editorId: z.string().optional() })).optional(),
  publicUpdatedAt: z.number().optional(),
});
// Redação articles keep fields the reader never shows; only those the page lists are checked.
const listedArticleSchema = z.looseObject({
  title: z.string(), slug: z.string(), mediaIds: z.array(z.string()).optional(),
  leadMediaId: z.string().nullable().optional(), legacyHeaderMediaIds: z.array(z.unknown()).optional(),
  publishedAt: z.number().optional(),
});
/** The record ID of a publication grant. */
export const grantId = (grant: { operationId: string; mediaId: string }) => `${grant.operationId.length}-${grant.operationId}${grant.mediaId}`;

type ListedArticleData = z.infer<typeof listedArticleSchema>;
/** The legacy header fallback: without a lead, the stored gallery or every Media. */
function headerFields(data: ListedArticleData) {
  const legacyHeaderMediaIds = data.legacyHeaderMediaIds?.filter((id): id is string => typeof id === "string")
    ?? (data.leadMediaId === undefined ? data.mediaIds ?? [] : undefined);
  return { ...(data.leadMediaId !== undefined ? { leadMediaId: data.leadMediaId } : {}), ...(legacyHeaderMediaIds ? { legacyHeaderMediaIds } : {}) };
}

function listedArticle(record: StoredRecord): ListedArticle {
  const data = parseStoredMedia(listedArticleSchema, record.body);
  return { id: record.id, title: data.title, slug: data.slug, mediaIds: data.mediaIds ?? [], ...headerFields(data),
    ...(data.publishedAt !== undefined ? { publishedAt: data.publishedAt } : {}) };
}

/** The receipt state of one article: its grants match the receipt that names them, in the receipt's order. */
function publicationState({ article, receipt: stored, grants: records }: PublicationRecords): PublicationReadState {
  const pointer = article?.body.publicationReceiptId;
  const receiptId = typeof pointer === "string" ? pointer : "";
  const receipt = receiptId && stored ? parseStoredMedia(receiptSchema, stored.body) as ArticleEditionReceipt : null;
  const byId = new Map(records.map(record => [record.id, record]));
  return {
    article: article ? { status: String(article.body.status), receiptId, publishedAt: article.body.publishedAt as number } : null,
    receipt,
    grants: (receipt?.grants ?? []).flatMap((grant) => {
      const record = byId.get(grantId(grant));
      return record ? [parseStoredMedia(grantSchema, record.body)] : [];
    }),
  };
}

export const readPublicationState = async (persistence: Pick<EditorialPersistence, "publication">, articleId: string) => publicationState(await persistence.publication(articleId));

/** Public Blog reads over the editorial D1. */
export function createPublicBlogStore(persistence: EditorialPersistence): Omit<PublicBlogDependencies, "now"> {
  return {
    async readPublication(articleId) {
      const records = await persistence.publication(articleId);
      const state = publicationState(records);
      const granted = new Set(state.receipt?.grants.map(grant => grant.mediaId));
      return { ...state, media: records.media.filter(record => granted.has(record.id)).map(toMedia) };
    },
    async readMedia(ids) {
      const records = await Promise.all(ids.map(id => persistence.read("media", id)));
      return records.flatMap(record => (record ? [toMedia(record)] : []));
    },
    async listPublished(at, cursor) {
      const boundary = cursor ? await persistence.read("article", cursor) : null;
      const boundaryAt = boundary?.body.publishedAt;
      const after = typeof boundaryAt === "number" && Number.isFinite(boundaryAt) && boundaryAt <= at ? JSON.stringify([boundaryAt, "", boundary!.id]) : undefined;
      const records = await readPages(persistence, { kind: "article", status: "published", order: "publishedDesc", publishedAtOrBefore: at, ...(after ? { after } : {}) }, pageSize + 1);
      return { items: records.slice(0, pageSize).map(listedArticle), ...(records.length > pageSize ? { nextCursor: records[pageSize - 1]!.id } : {}) };
    },
  };
}
