import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import { activeVersion, assertRouteSafeConfig, deployedVersion, deployWorkers, probeWorkerContracts, routeSnapshot, taggedVersion, workers } from "./deploy-workers-production.mjs";
import { wranglerFailureMessage } from "./wrangler-failure.mjs";

const version = "12345678-1234-1234-1234-123456789abc";

/** `www` renders every page from whichever web Worker version is active. */
const renders = (active: Map<string, string>) => ({
  wait: async () => {},
  request: async () => new Response("<html></html>", { headers: { "x-terms-worker-version": active.get(workers[0].name)! } }),
});

/** The Worker a Wrangler call names, by `--config` or, for the web Worker, `--name`. */
const workerOf = (args: string[]) => workers.find(item => args.includes("--name")
  ? item.name === args[args.indexOf("--name") + 1]
  : item.config === args[args.indexOf("--config") + 1]);

test("production configs preserve dashboard-managed routes", () => {
  for (const worker of workers.filter(({ build }) => !build)) {
    const source = readFileSync(worker.config!, "utf8");
    expect(() => assertRouteSafeConfig(source, worker.name)).not.toThrow();
    expect(() => assertRouteSafeConfig(source.replace("\"name\":", "\"routes\": [], \"name\":"), worker.name)).toThrow(/Routes/);
  }
});

test("accepts only the production version emitted by this Wrangler deploy", () => {
  const output = [
    JSON.stringify({ type: "wrangler-session" }),
    JSON.stringify({ type: "deploy", worker_name: workers[1].name,
      wrangler_environment: "production", version_id: version }),
  ].join("\n");
  expect(deployedVersion(output, workers[1].name)).toBe(version);
  expect(() => deployedVersion(output.replace("\"production\"", "null"), workers[1].name)).toThrow();
  expect(() => deployedVersion(output, workers[2].name)).toThrow();
});

test("takes the newest web Worker version carrying the release tag", () => {
  const sha = "a".repeat(40);
  const newer = "abcdefab-cdef-1234-5678-abcdefabcdef";
  const versions = [
    { id: version, number: 7, annotations: { "workers/tag": sha } },
    { id: newer, number: 9, annotations: { "workers/tag": sha } },
    { id: "other", number: 10, annotations: { "workers/tag": "b".repeat(40) } },
  ];
  expect(taggedVersion(versions, sha, workers[0].name)).toBe(newer);
  expect(() => taggedVersion(versions.slice(2), sha, workers[0].name)).toThrow(/release tag/);
});

test("readback requires the exact version at 100 percent", () => {
  expect(activeVersion({ versions: [{ version_id: version, percentage: 100 }] }, workers[0].name)).toBe(version);
  expect(() => activeVersion({ versions: [
    { version_id: version, percentage: 50 }, { version_id: version, percentage: 50 },
  ] }, workers[0].name)).toThrow();
  expect(() => activeVersion({ versions: [] }, workers[0].name)).toThrow();
});

test("route snapshots compare route identity, pattern and owner", () => {
  const routes = [
    { id: "b", pattern: "mcp.tudomacae.com.br/*", script: workers[1].name },
    { id: "a", pattern: "www.tudomacae.com.br/*", script: workers[1].name },
  ];
  expect(routeSnapshot({ success: true, result: routes })).toEqual([...routes].reverse());
  expect(() => routeSnapshot({ success: false, result: routes })).toThrow();
});

test("builds Terms before publishing the edge and reads all active versions without changing routes", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "worker-release-test-"));
  const original = { ...process.env };
  const active = new Map(workers.map(worker => [worker.name, version]));
  const deployed: string[] = [];
  const routes = [{ id: "route-1", pattern: "www.tudomacae.com.br/*", script: workers[1].name }];
  const publish = (worker: typeof workers[number], outputFile: string) => {
    deployed.push(worker.name);
    active.set(worker.name, "abcdefab-cdef-1234-5678-abcdefabcdef");
    writeFileSync(outputFile, JSON.stringify({
      type: "deploy", worker_name: worker.name, wrangler_environment: "production",
      version_id: active.get(worker.name),
    }));
  };
  const webVersions = [{ id: version, number: 1, annotations: { "workers/tag": "older-release" } }];
  const command = (args: string[], options?: { env?: Record<string, string> }) => {
    const worker = workerOf(args);
    if (!worker) throw new Error("Unknown Worker fixture");
    if (args[0] === "versions") return JSON.stringify(webVersions);
    if (args[0] === "deployments") {
      return JSON.stringify({ versions: [{ version_id: active.get(worker.name), percentage: 100 }] });
    }
    publish(worker, options!.env!.WRANGLER_OUTPUT_FILE_PATH);
    return "";
  };
  const cf = (args: string[]) => {
    expect(args).toEqual(["deploy", "--prebuilt", "--tag", "a".repeat(40)]);
    deployed.push(workers[0].name);
    active.set(workers[0].name, "abcdefab-cdef-1234-5678-abcdefabcdef");
    webVersions.push({ id: active.get(workers[0].name)!, number: 2, annotations: { "workers/tag": "a".repeat(40) } });
    return "";
  };
  const build = (_file: string, args: string[], options: { env: Record<string, string> }) => {
    expect(args).toEqual(["build", "--config", "vite.vinext.config.ts", "--logLevel", "warn"]);
    expect(options.env).toMatchObject({ CLOUDFLARE_ENV: "production", WEB_ASSET_RELEASE: "a".repeat(40), SOURCE_SHA: "a".repeat(40) });
    return "";
  };
  try {
    Object.assign(process.env, {
      RELEASE_SHA: "a".repeat(40), CLOUDFLARE_API_TOKEN: "fixture",
      CLOUDFLARE_ACCOUNT_ID: "fixture", CLOUDFLARE_ZONE_ID: "fixture",
      RUNNER_TEMP: directory, GITHUB_STEP_SUMMARY: path.join(directory, "summary"),
    });
    await deployWorkers({ command, publish: cf, build,
      generatedConfig: () => ({ name: workers[0].name, workersDev: false, assets: { notFoundHandling: "none" } }),
      retainAssets: async () => ({ count: 1, retained: 1 }),
      routes: async () => routes, exists: async () => true, probe: async () => {}, pageProbe: renders(active) });
    expect(deployed).toEqual(workers.map(worker => worker.name));
    expect(JSON.parse(readFileSync(path.join(directory, "workers-recovery.json"), "utf8")).previous)
      .toEqual(Object.fromEntries(workers.map(worker => [worker.name, version])));
    expect(readFileSync(path.join(directory, "summary"), "utf8")).toContain(workers[2].name);
  }
  finally {
    process.env = original;
    rmSync(directory, { recursive: true, force: true });
  }
});

test("records an absent Terms Worker as a first deployment", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "worker-first-release-test-"));
  const original = { ...process.env };
  const active = new Map(workers.slice(1).map(worker => [worker.name, version]));
  const routes = [{ id: "route-1", pattern: "www.tudomacae.com.br/*", script: workers[1].name }];
  const publish = (worker: typeof workers[number], outputFile: string) => {
    active.set(worker.name, version);
    writeFileSync(outputFile, JSON.stringify({ type: "deploy", worker_name: worker.name,
      wrangler_environment: "production", version_id: version }));
  };
  const cf = () => {
    active.set(workers[0].name, version);
    return "";
  };
  const command = (args: string[], options?: { env?: Record<string, string> }) => {
    const worker = workerOf(args)!;
    if (args[0] === "versions") return JSON.stringify([{ id: version, number: 1, annotations: { "workers/tag": "a".repeat(40) } }]);
    if (args[0] === "deployments") {
      if (!active.has(worker.name)) throw new Error("The Terms Worker has not been deployed");
      return JSON.stringify({ versions: [{ version_id: active.get(worker.name), percentage: 100 }] });
    }
    publish(worker, options!.env!.WRANGLER_OUTPUT_FILE_PATH);
    return "";
  };
  try {
    Object.assign(process.env, { RELEASE_SHA: "a".repeat(40), CLOUDFLARE_API_TOKEN: "fixture",
      CLOUDFLARE_ACCOUNT_ID: "fixture", CLOUDFLARE_ZONE_ID: "fixture", RUNNER_TEMP: directory });
    await deployWorkers({ command, publish: cf, build: () => "",
      generatedConfig: () => ({ name: workers[0].name, workersDev: false, assets: { notFoundHandling: "none" } }),
      retainAssets: async ({ previousExists }: { previousExists: boolean }) => {
        expect(previousExists).toBe(false);
        return { count: 1, retained: 0 };
      },
      routes: async () => routes, exists: async () => false, probe: async () => {}, pageProbe: renders(active) });
    expect(JSON.parse(readFileSync(path.join(directory, "workers-recovery.json"), "utf8")).previous[workers[0].name]).toBeNull();
  }
  finally {
    process.env = original;
    rmSync(directory, { recursive: true, force: true });
  }
});

test("reuses a tagged route-free Terms bootstrap on its first CI delivery", async () => {
  const original = { ...process.env };
  const sha = "a".repeat(40);
  const active = new Map(workers.map(worker => [worker.name, version]));
  const deployed: string[] = [];
  const routes = [{ id: "route-1", pattern: "www.tudomacae.com.br/*", script: workers[1].name }];
  const command = (args: string[], options?: { env?: Record<string, string> }) => {
    const worker = workerOf(args)!;
    if (args[0] === "versions") return JSON.stringify([{ id: version, annotations: { "workers/tag": sha } }]);
    if (args[0] === "deployments") {
      return JSON.stringify({ versions: [{ version_id: active.get(worker.name), percentage: 100 }] });
    }
    deployed.push(worker.name);
    writeFileSync(options!.env!.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({ type: "deploy", worker_name: worker.name,
      wrangler_environment: "production", version_id: version }));
    return "";
  };
  try {
    Object.assign(process.env, { RELEASE_SHA: sha, CLOUDFLARE_API_TOKEN: "fixture",
      CLOUDFLARE_ACCOUNT_ID: "fixture", CLOUDFLARE_ZONE_ID: "fixture" });
    await deployWorkers({ command,
      build: () => { throw new Error("Terms bootstrap should not rebuild"); },
      retainAssets: async () => { throw new Error("Terms bootstrap should not copy assets"); },
      routes: async () => routes, exists: async () => true, probe: async () => {}, pageProbe: renders(active) });
    expect(deployed).toEqual(workers.slice(1).map(worker => worker.name));
  }
  finally {
    process.env = original;
  }
});

describe("post-deploy probes", () => {
  const articleSitemap = "<urlset><url><loc>https://www.tudomacae.com.br/noticia/id/slug</loc></url></urlset>";
  const assetPath = `/_terms-workers/${"a".repeat(40)}/_next/static/app.js`;
  const served = { "x-www-origin": "terms-workers" };
  type Answers = { sitemap?: () => Response; guard?: number; absentPhoto?: () => number };
  /** Production answering every probe, except for what a test replaces. */
  const production = ({ sitemap = () => new Response(articleSitemap, { headers: served }), guard = 401, absentPhoto = () => 404 }: Answers = {}) =>
    async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/assets-v1.json")) {
        return Response.json({ schema: 1, assets: [{ path: assetPath, sha256: "b".repeat(64) }] }, { headers: served });
      }
      if (url.pathname === "/sitemap.xml") return sitemap();
      if (url.hostname !== "images.tudomacae.com.br") return new Response(null, { status: guard });
      const absent = url.pathname.endsWith("/640/ad-images%2Fprobe%2Fimage.webp") && !url.search;
      return new Response(null, { status: absent ? absentPhoto() : 400 });
    };

  test("accept a live Article sitemap, both identity guards and public images", async () => {
    await expect(probeWorkerContracts(production())).resolves.toBeUndefined();
  });

  test.each([
    ["a sitemap without Articles", production({ sitemap: () => new Response("<urlset></urlset>", { headers: served }) }), /Article URL/],
    ["a sitemap from another origin", production({ sitemap: () => new Response(articleSitemap, { headers: { "x-www-origin": "cloud-run" } }) }), /sitemap probe failed/],
    ["an open machine Worker", production({ guard: 502 }), /authentication probe/],
    ["a missing asset manifest", async () => new Response(null, { status: 404 }), /web asset manifest/],
  ])("refuse %s", async (_case, request, message) => {
    await expect(probeWorkerContracts(request)).rejects.toThrow(message);
  });

  test("wait for the new image Worker to reach the edge", async () => {
    const answers = [503, 503];
    const wait = vi.fn(async () => {});
    await probeWorkerContracts(production({ absentPhoto: () => answers.shift() ?? 404 }), wait);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  test("refuse an image Worker that never reads the API Worker", async () => {
    const wait = vi.fn(async () => {});
    await expect(probeWorkerContracts(production({ absentPhoto: () => 503 }), wait))
      .rejects.toThrow("Public image probe failed: origin.absentPhoto status=503");
    expect(wait).toHaveBeenCalledTimes(5);
  });
});

test("a failed Wrangler command reports the provider's explanation without the bindings table", () => {
  const stderr = [
    "\u001b[31m✘ \u001b[41;31m[\u001b[41;97mERROR\u001b[41;31m]\u001b[0m \u001b[1mA request to the Cloudflare API (/accounts/a/workers/scripts/w/versions) failed.\u001b[0m",
    "",
    "  Uncaught Error: Disallowed operation called within global scope. [code: 10021]",
    "  ",
    "  If you think this is a bug, please open an issue at: https://github.com/cloudflare/workers-sdk/issues/new/choose",
    "🪵  Logs were written to \"/home/runner/.config/.wrangler/logs/wrangler.log\"",
  ].join("\n");
  const message = wranglerFailureMessage(["deploy"], { status: 1, stderr });
  expect(message).toBe("Wrangler deploy failed (exit 1, code 10021): A request to the Cloudflare API (/accounts/a/workers/scripts/w/versions) failed."
    + " Uncaught Error: Disallowed operation called within global scope. [code: 10021]");
  expect(wranglerFailureMessage(["deploy"], { status: 1, stderr: "" })).toBe("Wrangler deploy failed (exit 1)");
  expect(wranglerFailureMessage(["deploy"], { status: 1, stderr: `✘ [ERROR] ${"x".repeat(5000)}` }).length).toBeLessThan(900);
});
