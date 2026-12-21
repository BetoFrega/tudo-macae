import { randomUUID } from "node:crypto";
import { env } from "cloudflare:workers";
import { createArticleSitemap, type ArticleSitemapItem } from "../src/packages/editorial/articleSitemap";
import { logPublicArticleIndexFailure, PublicArticleIndexFailure } from "../src/packages/editorial/publicArticleIndexFailure";

interface ArticleIndexReader {
  summaries(at: number, correlationId?: string): Promise<ArticleSitemapItem[]>;
}

// Replaces `@/packages/editorial/articleSitemapProduction` in the Worker build: the
// web Worker reads the index through its `ARTICLE_INDEX` service binding, which
// `cloudflare.config.ts` declares.
export async function listSitemapArticles() {
  const correlationId = randomUUID();
  const index = env.ARTICLE_INDEX as ArticleIndexReader | undefined;
  return createArticleSitemap({
    async listProjection() {
      if (!index) throw new PublicArticleIndexFailure("configuration");
      try {
        return await index.summaries(Date.now(), correlationId);
      }
      catch { throw new PublicArticleIndexFailure("request"); }
    },
    failed: error => logPublicArticleIndexFailure(correlationId, error),
  }).list();
}
