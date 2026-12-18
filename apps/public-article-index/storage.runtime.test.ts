import { afterAll, beforeAll, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath, URL } from "node:url";
import { createArticleIndexTestRuntime } from "@tudomacae/article-index-test-runtime";
let runtime: Awaited<ReturnType<typeof createArticleIndexTestRuntime>>;
beforeAll(async () => {
  runtime = await createArticleIndexTestRuntime({ build(directory) {
    execFileSync("pnpm", ["run", "build", "--outdir", directory], {
      cwd: fileURLToPath(new URL(".", import.meta.url)), stdio: "pipe",
      env: { ...process.env, WRANGLER_LOG_PATH: join(directory, "wrangler.log") },
    });
  } });
});
afterAll(async () => {
  await runtime?.dispose();
});
async function visibleAt(at: number) {
  return (await runtime.readerRpc("summaries", at)).value;
}
const row = { id: "article", storyId: "story", title: "Praça aberta", slug: "praca-aberta", mediaIds: ["media"], publishedAt: 100, updatedAt: 101 };

test("publishes, edits, removes and safely repeats against real D1; stale writes cannot resurrect removed articles", async () => {
  expect(await runtime.rpc("publish", row)).toEqual({ value: "confirmed" });
  expect(await runtime.rpc("publish", row)).toEqual({ value: "confirmed" });
  expect(await visibleAt(100)).toEqual([row]);
  const edited = { ...row, title: "Praça reformada", slug: "praca-reformada", updatedAt: 102 };
  expect(await runtime.rpc("publish", edited)).toEqual({ value: "confirmed" });
  expect(await visibleAt(100)).toEqual([edited]);
  expect(await runtime.rpc("retire", "article", 103)).toEqual({ value: "confirmed" });
  expect(await runtime.rpc("retire", "article", 103)).toEqual({ value: "confirmed" });
  expect(await runtime.rpc("publish", row)).toEqual({ value: "stale" });
  expect(await visibleAt(100)).toEqual([]);
});

test("the bound writer entrypoint rejects stale and invalid changes", async () => {
  const row = { id: "bound", storyId: "story", title: "Praça", slug: "praca", mediaIds: [], publishedAt: 100, updatedAt: 101 };
  expect(await runtime.rpc("publish", row)).toEqual({ value: "confirmed" });
  expect(await runtime.rpc("publish", row)).toEqual({ value: "confirmed" });
  expect(await runtime.rpc("publish", { ...row, title: "Antigo", updatedAt: 100 })).toEqual({ value: "stale" });
  expect(await visibleAt(100)).toContainEqual(row);
  // A bound reconciler reads every summary, scheduled ones included.
  const scheduled = { ...row, id: "scheduled", publishedAt: 9_000_000_000_000 };
  expect(await runtime.rpc("publish", scheduled)).toEqual({ value: "confirmed" });
  expect((await runtime.rpc("summaries")).value).toEqual(expect.arrayContaining([scheduled, row]));
  expect(await runtime.rpc("retire", "bound", 102, "operation-1")).toEqual({ value: "confirmed" });
  expect(await runtime.rpc("publish", { ...row, updatedAt: 102 })).toEqual({ value: "stale" });
  expect(await visibleAt(100)).not.toContainEqual(expect.objectContaining({ id: "bound" }));
  for (const invalid of [[{ ...row, extra: "private" }], [{ ...row, id: "a/b" }], [null]]) expect(await runtime.rpc("publish", ...invalid)).toEqual({ value: "invalid" });
  expect(await runtime.rpc("retire", "bound", -1)).toEqual({ value: "invalid" });
});

test("the bound reader entrypoint returns only summaries published by the requested instant and cannot write", async () => {
  const published = { id: "reader-published", storyId: "story", title: "Praça", slug: "praca", mediaIds: [], publishedAt: 100, updatedAt: 101 };
  const scheduled = { ...published, id: "reader-scheduled", publishedAt: 9_000_000_000_000 };
  for (const summary of [published, scheduled]) expect(await runtime.rpc("publish", summary)).toEqual({ value: "confirmed" });
  expect(await runtime.readerRpc("summaries", 100)).toEqual({ value: [published] });
  expect(await runtime.readerRpc("summaries", Number.MAX_SAFE_INTEGER)).toEqual({ value: [published] });
  expect((await runtime.readerRpc("summaries", "100")).error).toBeDefined();
  expect((await runtime.readerRpc("publish" as "summaries", published)).error).toBeDefined();
});
