import type { MediaPublicationGrant } from "@tudomacae/media/publicationGrants";
import { parseArticleBodyMediaReferences } from "./articleMediaBody";
import { resolveLegacyHeaderMediaIds } from "./articleMediaRoles";
import type { ArticleReaderContent } from "./articleReader";
import type { BlogPost } from "./blog";

/** One receipt per post, replaced on every publication. */
export const blogOperationId = (articleId: string) => `blog-${articleId}`;

export function blogHeaderMediaIds(content: ArticleReaderContent, data: { mediaIds?: string[] }) {
  return resolveLegacyHeaderMediaIds({ ...content,
    mediaIds: content.media.length ? content.media.map(item => item.id) : data.mediaIds ?? [],
    bodyHasMedia: parseArticleBodyMediaReferences(content.body).length > 0 });
}

export function blogPublicationReceipt(articleId: string, post: BlogPost, grants: MediaPublicationGrant[], previous: BlogPost | null) {
  return {
    operationId: blogOperationId(articleId), articleId, status: "completed", content: post.content, grants,
    createdAt: post.createdAt, updatedAt: post.updatedAt,
    ...(post.createdBy ? { createdBy: post.createdBy } : {}),
    ...(previous?.publishedAt !== undefined && previous.publishedAt <= post.updatedAt ? { publicUpdatedAt: post.updatedAt } : {}),
    publishedAt: post.publishedAt, fingerprint: "blog", corrections: post.content.corrections ?? [],
  };
}
