export function articleIsVisible(article: { status: string; publishedAt?: number }, now: number): boolean {
  return article.status === "published" && article.publishedAt !== undefined
    && Number.isFinite(article.publishedAt) && article.publishedAt <= now;
}
