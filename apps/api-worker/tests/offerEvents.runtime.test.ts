import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { Miniflare, Response as RuntimeResponse } from "miniflare";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let runtime: Miniflare;
let directory: string;
const delivered: { url: string; body: unknown }[] = [];

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "offer-events-"));
  execFileSync("pnpm", ["--filter", "@tudomacae/api-worker", "run", "build", "--entry", "tests/offerEventsFixtureWorker.ts", "--outdir", directory], { stdio: "pipe" });
  const bundle = (await readdir(directory)).find(name => name.endsWith(".js"));
  if (!bundle) throw new Error("Offer event fixture bundle missing");
  runtime = new Miniflare({
    workers: [{
      config: {
        name: "offer-events-test", compatibilityDate: "2026-09-25", compatibilityFlags: ["nodejs_compat"],
        manifest: { mainModule: bundle, modules: { [bundle]: { type: "esm", contents: await readFile(join(directory, bundle), "utf8") } }, modulesRoot: directory },
      },
      dev: { outboundService: { type: "fetcher", handler: async (request) => {
        delivered.push({ url: request.url, body: await request.json() });
        return new RuntimeResponse(null, { status: 200 });
      } } },
    }],
  });
});
afterAll(async () => {
  await runtime?.dispose();
  if (directory) await rm(directory, { recursive: true, force: true });
});

// Only workerd rejects its `fetch` when called as a method of another object; Node accepts any receiver.
test("records an event through the runtime's fetch without failing the committed operation", async () => {
  const response = await runtime.dispatchFetch("https://api.test/");
  expect({ status: response.status, body: await response.text() }).toEqual({ status: 200, body: "recorded" });
  await vi.waitFor(() => expect(delivered).toEqual([{
    url: "https://eu.i.posthog.com/i/v0/e/",
    body: expect.objectContaining({ event: "advertiser_identity_created", distinct_id: "owner" }),
  }]));
});
