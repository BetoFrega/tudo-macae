import { afterEach, expect, test, vi } from "vitest";
import { listSitemapArticles } from "../articleSitemapProduction";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("the Node renderer lists no Articles in E2E and refuses to answer in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "test");
  await expect(listSitemapArticles()).resolves.toEqual([]);

  vi.stubEnv("NEXT_PUBLIC_APP_ENV", "production");
  await expect(listSitemapArticles()).rejects.toMatchObject({ category: "configuration" });
});
