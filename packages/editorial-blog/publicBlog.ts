import type { Media } from "@tudomacae/media/model";
import type { ArticleReaderContent } from "./articleReader";
import { articleHeaderMediaIds } from "./articleMediaRoles";
import { createPublishedSubmissionReader, type PublicationReadState } from "./publishedArticle";
import { publicArticleIdPattern } from "./publicProtocol";

export type ArticleReaderMedia = ArticleReaderContent["media"][number];

/** A published article as the Blog page lists it. */
export interface ListedArticle {
  id: string;
  title: string;
  slug: string;
  mediaIds: string[];
  leadMediaId?: string | null;
  legacyHeaderMediaIds?: string[];
  publishedAt?: number;
}

/** One reader page: the published edition of a receipt, or nothing public. */
export type PublicBlogArticle = Awaited<ReturnType<ReturnType<typeof createPublishedSubmissionReader>["read"]>>;
export interface PublicBlogPageItem {
  id: string;
  title: string;
  slug: string;
  publishedAt?: number;
  lead?: ArticleReaderMedia;
}
export interface PublicBlogPage { items: PublicBlogPageItem[]; nextCursor?: string }

export interface PublicBlogDependencies {
  now(): number;
  readPublication(articleId: string): Promise<PublicationReadState>;
  /** Existing Media in the order of `ids`. */
  readMedia(ids: string[]): Promise<Media[]>;
  /** Visible articles at `at`, newest publication first, 20 per page after the article `cursor` names. */
  listPublished(at: number, cursor?: string): Promise<{ items: ListedArticle[]; nextCursor?: string }>;
}

const readerMedia = (item: Media): ArticleReaderMedia => ({
  id: item.id, ...(item.digest ? { digest: item.digest } : {}), alt: item.alt, caption: item.caption,
  credit: item.provenance.credit, generated: item.provenance.origin === "generated",
});

/**
 * Public Blog reads: a receipt decides each article, and the page shows its active, referenced Media read fresh, so a
 * metadata correction reaches it.
 */
export function createPublicBlog(dependencies: PublicBlogDependencies) {
  const receipts = createPublishedSubmissionReader(dependencies);
  async function referencedMedia(article: ListedArticle, ids: string[]) {
    if (ids.length === 0) return [];
    const referenced = new Set(article.mediaIds);
    return (await dependencies.readMedia(ids)).filter(item => item.status === "active" && referenced.has(item.id)).map(readerMedia);
  }
  return {
    async article(id: string): Promise<PublicBlogArticle> {
      if (!publicArticleIdPattern.test(id)) return { kind: "unavailable" };
      const read = await receipts.read(id);
      // Corrections keep what readers see; the editor's account ID stays inside the receipt.
      if (read.kind === "published" && read.content.corrections) return { ...read, content: { ...read.content, corrections: read.content.corrections.map(({ summary, createdAt }) => ({ summary, createdAt })) } };
      return read;
    },
    async page(cursor?: string): Promise<PublicBlogPage> {
      const page = await dependencies.listPublished(dependencies.now(), cursor && publicArticleIdPattern.test(cursor) ? cursor : undefined);
      const items = await Promise.all(page.items.map(async (article): Promise<PublicBlogPageItem> => {
        const [lead] = await referencedMedia(article, articleHeaderMediaIds(article).slice(0, 1));
        return { id: article.id, title: article.title, slug: article.slug,
          ...(article.publishedAt !== undefined ? { publishedAt: article.publishedAt } : {}),
          ...(lead ? { lead } : {}) };
      }));
      return { items, ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}) };
    },
  };
}
