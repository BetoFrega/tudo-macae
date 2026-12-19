import { expect, test } from "vitest";
import { probeWebPages } from "./web-worker-page-gate.mjs";

const version = "22222222-2222-2222-2222-222222222222";
const timing = { retries: 1, retryDelayMs: 0, responseTimeoutMs: 1_000 };
const page = (headers: Record<string, string>) =>
  new Response("<!DOCTYPE html><html><body>ok</body></html>", { status: 200, headers });

test("passes when every page renders from whichever web Worker version serves", async () => {
  const request = async () => page({ "x-terms-worker-version": version });
  await expect(probeWebPages(undefined, { request, timing })).resolves.toBeUndefined();
});

test("fails once www answers 5xx past the retries", async () => {
  const request = async () => new Response(null, { status: 502 });
  await expect(probeWebPages(undefined, { request, timing }))
    .rejects.toThrow("Web page probe failed: GET /: HTTP 502");
});

test("fails when a 200 does not come from the web Worker", async () => {
  const request = async () => page({});
  await expect(probeWebPages(undefined, { request, timing }))
    .rejects.toThrow("GET /: served no web Worker version");
});

test("recovers when a retry renders the page", async () => {
  let calls = 0;
  const request = async () => ++calls === 1 ? new Response(null, { status: 503 }) : page({ "x-terms-worker-version": version });
  await expect(probeWebPages(undefined, { request, timing })).resolves.toBeUndefined();
});

test("marks a Cloudflare challenge as unmeasured instead of down", async () => {
  const request = async () => new Response(null, { status: 403, headers: { "cf-mitigated": "challenge" } });
  await expect(probeWebPages(undefined, { request, timing })).rejects.toMatchObject({
    message: "Web page probe failed: GET /: Cloudflare challenged the probe", challenged: true,
  });
});

test("keeps a plain 403 as a failure", async () => {
  const request = async () => new Response(null, { status: 403 });
  await expect(probeWebPages(undefined, { request, timing })).rejects.toMatchObject({ challenged: false });
});
