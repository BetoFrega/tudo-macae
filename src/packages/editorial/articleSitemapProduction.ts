import type { ArticleSitemapItem } from "./articleSitemap";
import { PublicArticleIndexFailure } from "./publicArticleIndexFailure";

/**
 * The Node renderer (`next dev` and E2E) has no article index, so its sitemap lists none.
 * The Worker build replaces this module with `web-worker/articleSitemapProduction.ts`;
 * any other runtime fails instead of publishing a sitemap without Articles.
 */
export async function listSitemapArticles(): Promise<ArticleSitemapItem[]> {
  if (process.env.NEXT_PUBLIC_APP_ENV !== "test" && process.env.NODE_ENV !== "development") {
    throw new PublicArticleIndexFailure("configuration");
  }
  return [];
}
