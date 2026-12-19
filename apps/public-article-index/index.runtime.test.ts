import { afterEach, expect, test, vi } from "vitest";
import { createPublicArticleIndexWorker } from "./index";

afterEach(() => vi.restoreAllMocks());

const env = { DB: {} as D1Database };

test("answers every public HTTP request with 401, logging at most once a minute without request details", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const worker = createPublicArticleIndexWorker();
  for (const request of [
    new Request("https://index.test/articles/private-id?private-token=secret", { method: "PUT", headers: { authorization: "Bearer secret" } }),
    new Request("https://index.test/summaries?at=100"),
  ]) {
    const response = await worker.fetch(request, env);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  }
  expect(log).toHaveBeenCalledOnce();
  expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({ event: "public_article_index_worker", statusClass: "4xx", failure: "authorization" });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|secret/u);
});
