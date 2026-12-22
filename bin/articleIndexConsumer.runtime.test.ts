import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { createArticleIndexTestRuntime } from "./articleIndexTestRuntime";
import { listSitemapArticles } from "../web-worker/articleSitemapProduction";

const worker = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock("cloudflare:workers", () => worker);

type Runtime = Awaited<ReturnType<typeof createArticleIndexTestRuntime>>;
let runtime: Runtime;
beforeAll(async () => {
  runtime = await createArticleIndexTestRuntime();
});
afterAll(async () => {
  await runtime?.dispose();
});

/** Binds the web Worker's sitemap to the runtime's read-only entrypoint. */
function bindReader(target: Runtime) {
  worker.env.ARTICLE_INDEX = {
    async summaries(...args: unknown[]) {
      const result = await target.readerRpc("summaries", ...args);
      if ("error" in result) throw new Error(result.error);
      return result.value;
    },
  };
}

const log = vi.spyOn(console, "error").mockImplementation(() => {});
afterEach(() => {
  delete worker.env.ARTICLE_INDEX;
  log.mockClear();
});

// A bound call that throws also reaches the console as plain text; only JSON records are telemetry.
function loggedEvents() {
  return log.mock.calls.flatMap(([value]) => {
    try {
      return [JSON.parse(String(value))];
    }
    catch {
      return [];
    }
  });
}

const row = { id: "article", storyId: "story", title: "Praça aberta", slug: "praca-aberta", mediaIds: ["media"], publishedAt: 100, updatedAt: 101 };

test("the web Worker's sitemap reads the D1 projection through its binding", async () => {
  expect(await runtime.rpc("publish", row)).toEqual({ value: "confirmed" });
  bindReader(runtime);
  expect(await listSitemapArticles()).toEqual([row]);
  expect(log).not.toHaveBeenCalled();
});

test("a sitemap without the index binding fails and says so", async () => {
  await expect(listSitemapArticles()).rejects.toMatchObject({ category: "configuration" });
  expect(loggedEvents()).toEqual([expect.objectContaining({ event: "public_article_index_failure", operation: "projection", failure: "configuration" })]);
});

test("a failed production sitemap read correlates the app and Worker failure records", async () => {
  const failedRuntime = await createArticleIndexTestRuntime(true);
  bindReader(failedRuntime);
  try {
    await expect(listSitemapArticles()).rejects.toMatchObject({ category: "request" });
    const events = loggedEvents();
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ event: "public_article_index_worker", route: "ArticleIndexReader.summaries", correlationId: expect.any(String) });
    expect(events[1]).toMatchObject({ event: "public_article_index_failure", operation: "projection", failure: "request", correlationId: events[0].correlationId });
    expect(events[0].correlationId).toMatch(/^[a-zA-Z0-9_-]{1,128}$/);
  }
  finally {
    await failedRuntime.dispose();
  }
});

test("a failed bound summaries read is the index Worker's own storage failure", async () => {
  const failedRuntime = await createArticleIndexTestRuntime(true);
  try {
    expect((await failedRuntime.rpc("summaries", "reconciliation-run")).error).toBeDefined();
    expect(loggedEvents()).toContainEqual(expect.objectContaining({ event: "public_article_index_worker", route: "ArticleIndexWriter.summaries", failure: "storage", correlationId: "reconciliation-run" }));
  }
  finally {
    await failedRuntime.dispose();
  }
});
