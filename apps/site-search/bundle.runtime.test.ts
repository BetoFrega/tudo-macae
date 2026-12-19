import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, expect, test } from "vitest";

const directory = mkdtempSync(join(tmpdir(), "site-search-runtime-"));
let runtime: Miniflare;
const outboundRequests: string[] = [];

beforeAll(() => {
  execFileSync(join(process.cwd(), "node_modules/.bin/wrangler"), [
    "deploy", "--dry-run", "--env", "production", "--outdir", directory,
    "--config", "apps/site-search/wrangler.jsonc",
  ], { timeout: 60_000, stdio: "pipe", env: { ...process.env, WRANGLER_LOG_PATH: join(directory, "wrangler.log") } });
  const bundle = readdirSync(directory).find(name => name.endsWith(".js"));
  if (!bundle) throw new Error("Search Worker bundle missing");
  runtime = new Miniflare({ workers: [{
    config: {
      name: "site-search-runtime-test", compatibilityDate: "2026-09-22",
      manifest: { mainModule: bundle, modulesRoot: directory, modules: {
        [bundle]: { type: "esm", contents: readFileSync(join(directory, bundle), "utf8") },
      } },
    },
    dev: { outboundService: { type: "fetcher", handler: async (request) => {
      outboundRequests.push(request.url);
      throw new Error("Unexpected Worker dependency");
    } } },
  }] });
}, 60_000);
afterAll(async () => {
  await runtime?.dispose();
  rmSync(directory, { recursive: true, force: true });
});

async function search(headers: Record<string, string> = {}) {
  return runtime.dispatchFetch("https://search.test/search", { method: "POST", body: JSON.stringify({ query: "padaria" }), headers });
}

test("bundled Worker rejects anonymous HTTP without reaching any dependency", async () => {
  const response = await search();
  expect(response.status).toBe(401);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(outboundRequests).toEqual([]);
});

test("bundled Worker rejects any bearer token: only its service binding searches", async () => {
  expect((await search({ authorization: "Bearer any-token" })).status).toBe(401);
  expect(outboundRequests).toEqual([]);
});
