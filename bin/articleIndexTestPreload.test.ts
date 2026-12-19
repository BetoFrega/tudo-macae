// @vitest-environment node
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";

// These tests run real processes, which the Workers runtime (quality-flare's Tests check) lacks.
const inWorkers = globalThis.navigator?.userAgent === "Cloudflare-Workers";

const execute = promisify(execFile);

test.skipIf(inWorkers)("simulates a write outage without building the Worker", async () => {
  // No Worker source or wrangler binary exists in this directory.
  const directory = await mkdtemp(join(tmpdir(), "article-index-preload-"));
  try {
    const result = await execute(process.execPath, [
      "--import", resolve("tests/e2e/bin/articleIndexTestPreload.mjs"),
      "--input-type=module", "--eval", `
const write = await fetch("https://article-index.test/articles/draft", { method: "DELETE" });
console.log(JSON.stringify({ outage: write.status }));
`,
    ], {
      cwd: directory,
      env: { ...process.env, NEXT_PUBLIC_APP_ENV: "test",
        AUTHENTICATION_API_URL: "http://127.0.0.1:9999/",
        PUBLIC_ARTICLE_INDEX_URL: "https://article-index.test" },
      timeout: 15_000,
    });
    expect(JSON.parse(result.stdout)).toEqual({ outage: 503 });
  }
  finally {
    await rm(directory, { recursive: true, force: true });
  }
});
