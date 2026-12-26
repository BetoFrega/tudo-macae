import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const manifestUrl = new URL("../config/public-image-canary.json", import.meta.url);

async function readManifest() {
  return JSON.parse(await readFile(manifestUrl, "utf8"));
}

function result(id, passed, detail) {
  return { id, passed, detail };
}

async function request(fetchImplementation, url) {
  try {
    return await fetchImplementation(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
  }
  catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

function statusResult(id, response, expected) {
  return response instanceof Error
    ? result(id, false, response.message)
    : result(id, response.status === expected, `status=${response.status}`);
}

function servedTransformedImage(response, cacheStates) {
  return response.status === 200
    && cacheStates.includes(response.headers.get("x-image-cache"))
    && response.headers.get("x-image-result") === "transformed"
    && response.headers.get("content-type")?.startsWith("image/");
}

function deliveryDetail(response) {
  return `${response.status}/${response.headers.get("x-image-cache")}/${response.headers.get("x-image-result")}`;
}

async function sampleDeliveryResult(fetchImplementation, sampleUrl) {
  const first = await request(fetchImplementation, sampleUrl);
  const second = await request(fetchImplementation, sampleUrl);
  if (first instanceof Error || second instanceof Error) {
    return result("delivery.sample", false, "request failed");
  }
  return result(
    "delivery.sample",
    Boolean(servedTransformedImage(first, ["miss", "hit"]) && servedTransformedImage(second, ["hit"])),
    `first=${deliveryDetail(first)}; second=${deliveryDetail(second)}`,
  );
}

/**
 * Checks that need no existing photo: the Worker refuses closed requests, and answers 404 for an
 * absent photo only after reading the API Worker, the answer a photo retirement waits for.
 */
export async function probePublicImageRoute(fetchImplementation = fetch) {
  const manifest = await readManifest();
  const baseUrl = `https://${manifest.worker.host}`;
  const sampleWidth = manifest.presets["ad/card"][0];
  const checks = [
    [
      "denial.width",
      `${baseUrl}/v1/ad/card/777/ad-images%2Fprobe%2Fimage.webp`,
      400,
    ],
    [
      "denial.privatePrefix",
      `${baseUrl}/v1/ad/card/${sampleWidth}/editorial%2Fprivate.webp`,
      400,
    ],
    [
      "denial.arbitraryOrigin",
      `${baseUrl}/v1/ad/card/${sampleWidth}/ad-images%2Fprobe%2Fimage.webp?origin=${encodeURIComponent("https://attacker.example/private.webp")}`,
      400,
    ],
    [
      "origin.absentPhoto",
      `${baseUrl}/v1/ad/card/${sampleWidth}/ad-images%2Fprobe%2Fimage.webp`,
      404,
    ],
  ];
  const results = [];
  for (const [id, url, expected] of checks) {
    results.push(statusResult(id, await request(fetchImplementation, url), expected));
  }
  return results;
}

/** Five retries ten seconds apart let the new version reach every colo. */
export async function requirePublicImageRoute(request = fetch, wait = milliseconds => delay(milliseconds)) {
  for (let retries = 5; ; retries -= 1) {
    const failed = (await probePublicImageRoute(request)).filter(check => !check.passed);
    if (failed.length === 0) return;
    if (retries === 0) {
      throw new Error(`Public image probe failed: ${failed.map(({ id, detail }) => `${id} ${detail}`).join(", ")}`);
    }
    await wait(10_000);
  }
}

export async function probePublicImageCanary({
  fetchImplementation = fetch,
  sampleKey = process.env.PUBLIC_IMAGE_CANARY_SAMPLE_KEY,
} = {}) {
  const manifest = await readManifest();
  const results = await probePublicImageRoute(fetchImplementation);

  if (!sampleKey) {
    results.push(result(
      "delivery.sample",
      false,
      "required: set PUBLIC_IMAGE_CANARY_SAMPLE_KEY to an existing ad-images key",
    ));
  }
  else {
    const sampleUrl = `https://${manifest.worker.host}/v1/ad/card/${manifest.presets["ad/card"][0]}/${encodeURIComponent(sampleKey)}`;
    results.push(await sampleDeliveryResult(fetchImplementation, sampleUrl));
  }

  return { manifest, results, passed: results.every(item => item.passed) };
}

async function main() {
  const report = await probePublicImageCanary();
  for (const check of report.results) {
    console.log(`${check.passed ? "PASS" : "FAIL"} ${check.id} ${check.detail}`);
  }
  if (!report.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.filename === process.argv[1]) await main();
