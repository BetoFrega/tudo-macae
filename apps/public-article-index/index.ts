type PublicArticleSummary = {
  id: string;
  storyId: string;
  title: string;
  slug: string;
  mediaIds: string[];
  publishedAt: number;
  updatedAt: number;
};

function isArticleId(id: string) {
  return id.length > 0 && id.length <= 128 && !id.includes("/");
}

function isTimestamp(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isSummary(value: unknown): value is PublicArticleSummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  return Object.keys(summary).length === 7
    && ["id", "storyId", "title", "slug"].every(key => typeof summary[key] === "string")
    && isArticleId(summary.id as string)
    && (summary.storyId as string).length > 0 && (summary.slug as string).length > 0
    && Array.isArray(summary.mediaIds) && summary.mediaIds.every(id => typeof id === "string")
    && ["publishedAt", "updatedAt"].every(key => isTimestamp(summary[key]));
}

/** A tombstone carries only the version that retires the Article. */
function isTombstone(value: unknown): value is { updatedAt: number } {
  if (!value || typeof value !== "object") return false;
  return Object.keys(value).length === 1 && "updatedAt" in value && isTimestamp(value.updatedAt);
}

function json(status: number, value: unknown) {
  return Response.json(value, { status, headers: { "cache-control": "private, no-store" } });
}

/** Summaries visible at `at`, newest publication first, as the sitemap and discovery read them. */
export async function readSummaries(env: Env, at: number): Promise<PublicArticleSummary[]> {
  const statement = env.DB.prepare("SELECT id, story_id, title, slug, media_ids, published_at, updated_at FROM public_article_summaries WHERE published_at <= ? ORDER BY published_at DESC, id COLLATE BINARY DESC").bind(at);
  const result = await statement.all<{
    id: string; story_id: string; title: string; slug: string; media_ids: string; published_at: number; updated_at: number;
  }>();
  return result.results.map(row => ({
    id: row.id, storyId: row.story_id, title: row.title, slug: row.slug,
    mediaIds: JSON.parse(row.media_ids), publishedAt: row.published_at, updatedAt: row.updated_at,
  } satisfies PublicArticleSummary));
}

/** The version upsert and the summary write it gates, in batch order. */
function articleStatements(env: Env, id: string, value: PublicArticleSummary | { updatedAt: number }, deleted: boolean) {
  const { updatedAt } = value;
  // A tombstone retains the version so delayed publishes cannot resurrect an off-air Article.
  const version = env.DB.prepare(`INSERT INTO public_article_versions (id, updated_at, deleted) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at, deleted = excluded.deleted
    WHERE public_article_versions.updated_at < excluded.updated_at
      OR (public_article_versions.updated_at = excluded.updated_at AND public_article_versions.deleted <= excluded.deleted)`)
    .bind(id, updatedAt, deleted ? 1 : 0);
  if (deleted) {
    return [version, env.DB.prepare(`DELETE FROM public_article_summaries WHERE id = ? AND EXISTS
        (SELECT 1 FROM public_article_versions WHERE id = ? AND updated_at = ? AND deleted = 1)`).bind(id, id, updatedAt)];
  }
  const summary = value as PublicArticleSummary;
  return [version, env.DB.prepare(`INSERT INTO public_article_summaries (id, story_id, title, slug, media_ids, published_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS
          (SELECT 1 FROM public_article_versions WHERE id = ? AND updated_at = ? AND deleted = 0)
        ON CONFLICT(id) DO UPDATE SET story_id = excluded.story_id, title = excluded.title, slug = excluded.slug,
          media_ids = excluded.media_ids, published_at = excluded.published_at, updated_at = excluded.updated_at`)
    .bind(id, summary.storyId, summary.title, summary.slug, JSON.stringify(summary.mediaIds),
      summary.publishedAt, updatedAt, id, updatedAt)];
}

export type ArticleChangeResult = "confirmed" | "stale" | "invalid";

/** Applies a summary or tombstone and reports whether this version is the one the index now holds. */
export async function applyArticleChange(env: Env, id: string, value: unknown, deleted: boolean): Promise<ArticleChangeResult> {
  const valid = isArticleId(id) && (deleted ? isTombstone(value) : isSummary(value) && value.id === id);
  if (!valid) return "invalid";
  const change = value as PublicArticleSummary | { updatedAt: number };
  await env.DB.batch(articleStatements(env, id, change, deleted));
  const current = await env.DB.prepare("SELECT updated_at, deleted FROM public_article_versions WHERE id = ?").bind(id).first<{ updated_at: number; deleted: number }>();
  return current?.updated_at === change.updatedAt && current.deleted === (deleted ? 1 : 0) ? "confirmed" : "stale";
}

/**
 * Answers every public HTTP request with 401: Workers reach the index only through the
 * `ArticleIndexReader` and `ArticleIndexWriter` service bindings in `entry.ts`.
 */
export function createPublicArticleIndexWorker() {
  let lastAuthorizationSignalAt = -Infinity;
  return {
    async fetch(_request: Request, env: Env): Promise<Response> {
      const now = Date.now();
      // Unauthenticated traffic cannot create unbounded per-request diagnostic logs.
      if (now - lastAuthorizationSignalAt >= 60_000) {
        lastAuthorizationSignalAt = now;
        console.error(JSON.stringify({ event: "public_article_index_worker", service: "cloudflare-worker", environment: "production",
          release: env.WORKER_VERSION?.id ?? "unknown", outcome: "failure", statusClass: "4xx", failure: "authorization" }));
      }
      return json(401, { error: "unauthorized" });
    },
  };
}

const worker = createPublicArticleIndexWorker();
export default { fetch: worker.fetch } satisfies ExportedHandler<Env>;
