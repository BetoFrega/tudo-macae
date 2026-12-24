import { articleIsVisible } from "./lib/articleVisibility";
import { samePublicationGrant, type MediaPublicationGrant } from "@tudomacae/media/publicationGrants";
import type { Media } from "@tudomacae/media/model";
import { publicEditorName } from "./editorName";
import { readerMedia, type ArticleReaderContent } from "./articleReader";
import { parseArticleBodyMediaReferences } from "./articleMediaBody";
import { resolveLegacyHeaderMediaIds } from "./articleMediaRoles";

/** The fields of a publication receipt the public reader decides on; every editorial receipt carries them. */
export interface ArticleEditionReceipt {
  operationId: string;
  articleId: string;
  status: string;
  content: ArticleReaderContent;
  grants: MediaPublicationGrant[];
  corrections?: Array<{ summary: string; createdAt: number; editorId?: string | undefined }> | undefined;
  publicUpdatedAt?: number | undefined;
}

export interface PublicationReadState<
  Receipt extends ArticleEditionReceipt = ArticleEditionReceipt,
> {
  article: { status: string; receiptId: string; publishedAt: number } | null;
  receipt: Receipt | null;
  grants: MediaPublicationGrant[];
}

/** A publication with the current Media its receipt grants. */
export interface PublicationEditionState extends PublicationReadState { media: Media[] }

export function publishedReceipt<Receipt extends ArticleEditionReceipt>(
  articleId: string,
  state: PublicationReadState<Receipt>,
  now: number,
): Receipt | null {
  const { article, receipt, grants } = state;
  if (!article || !articleIsVisible(article, now) || !receipt || receipt.status !== "completed"
    || receipt.articleId !== articleId || receipt.operationId !== article.receiptId
    || grants.length !== receipt.grants.length
    || !grants.every((grant, index) => samePublicationGrant(grant, receipt.grants[index]))) return null;
  return receipt;
}

export interface PublishedSubmissionDependencies {
  now(): number;
  readPublication(articleId: string): Promise<PublicationEditionState>;
}

type PublishedSubmission =
  | { kind: "published"; content: ArticleReaderContent; publishedAt: number; updatedAt?: number }
  | { kind: "unavailable" };

function publishedSubmission(articleId: string, state: PublicationEditionState, now: number): PublishedSubmission {
  const receipt = publishedReceipt(articleId, state, now);
  if (!receipt) return { kind: "unavailable" };
  const { media } = state;
  if (receipt.grants.some(grant =>
    !media.some(item => item.id === grant.mediaId && item.digest === grant.digest)
    || !receipt.content.media.some(item => item.id === grant.mediaId))) {
    return { kind: "unavailable" };
  }
  const editorName = receipt.content.editorName === undefined
    ? undefined
    : publicEditorName(receipt.content.editorName) ?? "Redação Tudo Macaé";
  return { kind: "published", publishedAt: state.article!.publishedAt,
    ...(receipt.publicUpdatedAt !== undefined
      ? { updatedAt: receipt.publicUpdatedAt }
      : {}),
    content: { ...receipt.content,
      corrections: receipt.corrections ?? [],
      ...(editorName ? { editorName } : {}),
      legacyHeaderMediaIds: resolveLegacyHeaderMediaIds({
        mediaIds: receipt.content.media.map(item => item.id),
        ...(receipt.content.leadMediaId !== undefined ? { leadMediaId: receipt.content.leadMediaId } : {}),
        ...(receipt.content.legacyHeaderMediaIds !== undefined
          ? { legacyHeaderMediaIds: receipt.content.legacyHeaderMediaIds }
          : {}),
        bodyHasMedia: parseArticleBodyMediaReferences(receipt.content.body).length > 0,
      }),
      media: receipt.grants.map(grant => readerMedia(media.find(item => item.id === grant.mediaId)!)),
    } };
}

export function createPublishedSubmissionReader(dependencies: PublishedSubmissionDependencies) {
  return {
    async read(articleId: string): Promise<PublishedSubmission> {
      const state = await dependencies.readPublication(articleId);
      return publishedSubmission(articleId, state, dependencies.now());
    },
  };
}
