import { afterAll, beforeAll, expect, test } from "vitest";
import { Miniflare } from "miniflare";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAuthenticationClient } from "@tudomacae/authentication-client/client";
import type { AuthenticationDiagnosticEvent } from "@tudomacae/authentication/diagnostics";
import { eventOrigin } from "../lib/eventOrigin";

let runtime: Miniflare;
let directory: string;
const traceId = "a".repeat(32);
const traceparent = `00-${traceId}-${"b".repeat(16)}-00`;
const requestId = "ffffffff-0000-4000-8000-000000000001";
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "authentication-diagnostics-"));
  execFileSync("pnpm", ["--filter", "@tudomacae/api-worker", "run", "build", "--entry", "tests/diagnosticsFixtureWorker.ts", "--outdir", directory], { stdio: "pipe" });
  const bundle = (await readdir(directory)).find(name => name.endsWith(".js"));
  if (!bundle) throw new Error("Diagnostic fixture bundle missing");
  runtime = new Miniflare({
    workers: [{ config: {
      name: "diagnostics-test", compatibilityDate: "2026-09-25", compatibilityFlags: ["nodejs_compat"],
      manifest: { mainModule: bundle, modules: { [bundle]: { type: "esm", contents: await readFile(join(directory, bundle), "utf8") } }, modulesRoot: directory },
      env: { AUTHENTICATION_DB: { type: "d1", id: "diagnostics-authentication" }, CLASSIFIEDS_DB: { type: "d1", id: "diagnostics-classifieds" },
        WORKERS_ENVIRONMENT: { type: "json", value: "qualification" },
        AUTHENTICATION_DIAGNOSTICS_ENABLED: { type: "json", value: "true" },
        PUBLIC_APP_ORIGIN: { type: "json", value: "https://www.test" },
        // The sign-in carries no challenge token; enforcing it would refuse the request before it reaches the faulty database.
        TURNSTILE_ENFORCEMENT: { type: "json", value: "off" },
        BETTER_AUTH_SECRET: { type: "json", value: "fixture-only-authentication-diagnostics-key" },
      },
    } }],
  });
  const database = await runtime.getD1Database("AUTHENTICATION_DB");
  for (const file of (await readdir(join(directory, "migrations"))).filter(file => file.endsWith(".sql")).sort()) {
    await database.exec(await readFile(join(directory, "migrations", file), "utf8"));
  }
  const classifieds = await runtime.getD1Database("CLASSIFIEDS_DB");
  for (const file of (await readdir(join(directory, "migrations-classifieds"))).filter(file => file.endsWith(".sql")).sort()) {
    await classifieds.exec(await readFile(join(directory, "migrations-classifieds", file), "utf8"));
  }
});
afterAll(async () => {
  await runtime?.dispose();
  if (directory) await rm(directory, { recursive: true, force: true });
});
async function readEvents() {
  const response = await runtime.dispatchFetch("https://authentication.test/__diagnostics");
  return await response.json() as AuthenticationDiagnosticEvent[];
}
function signIn(fault: string) {
  return runtime.dispatchFetch("https://authentication.test/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", "origin": "https://www.test", "x-fixture-fault": fault, "x-request-id": requestId, "x-correlation-id": "8f1e2d3c4b5a6978-GRU", "cf-ray": "0123456789abcdef-GRU", "x-fixture-bound-renderer": "1", traceparent, "x-authentication-protocol": "1" },
    body: JSON.stringify({ email: "private-email-sentinel@example.com", password: "private-password-sentinel" }),
  });
}

test("an unsampled database failure identifies its dependency and returned correlation", async () => {
  const response = await signIn("database");
  expect(response.status).toBeGreaterThanOrEqual(500);
  expect(response.headers.get("x-request-id")).toBe(requestId);
  const events = await readEvents();
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ requestId, traceId, correlationId: response.headers.get("x-correlation-id"), stage: "handler", outcome: "failed", failureCategory: "dependency" });
  expect(events[0].stages).toEqual(expect.arrayContaining([
    expect.objectContaining({ stage: "runtime_identity" }),
  ]));
  expect(JSON.stringify(events)).not.toContain("sentinel");
});

test("optional runtime proof adds no keep-alive job or authentication watchdog to Classifieds", async () => {
  const response = await runtime.dispatchFetch("https://authentication.test/api/trpc/classifiedsUnknownProcedure", {
    headers: { "x-request-id": requestId, "x-correlation-id": "8f1e2d3c4b5a6978-GRU", "cf-ray": "0123456789abcdef-GRU" },
  });
  expect(response.status).toBe(404);
  expect(response.headers.get("x-correlation-id")).toBe("0123456789abcdef-GRU");
  expect(response.headers.get("x-fixture-keep-alive-jobs")).toBe("1");
  expect(await readEvents()).toHaveLength(0);
});

test("Worker deadline evidence survives a caller timeout and identifies the still-pending handler", async () => {
  const clientEvents: AuthenticationDiagnosticEvent[] = [];
  const client = createAuthenticationClient({
    origin: "https://authentication.test", publicOrigin: "https://www.test",
    diagnostics: { context: () => ({ requestId, traceparent, correlationId: "8f1e2d3c4b5a6978-GRU" }), write: event => clientEvents.push(event) },
    request: async (_url, options) => {
      const pending = signIn("database_timeout");
      // Miniflare dispatch does not implement Fetch's signal cancellation.
      return await new Promise<Response>((resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
        void pending.then(async response => new Response(await response.text(), { status: response.status, headers: Object.fromEntries(response.headers.entries()) })).then(resolve, reject);
      });
    },
  });
  await expect(client.request("/api/auth/sign-in/email")).rejects.toMatchObject({ name: "TimeoutError" });
  expect(clientEvents).toHaveLength(1);
  await new Promise(resolve => setTimeout(resolve, 100));
  const events = await readEvents();
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ outcome: "failed", stage: "handler", failureCategory: "timeout", requestId, traceId, correlationId: "8f1e2d3c4b5a6978-GRU" });
  expect(events[0].stages).toEqual(expect.arrayContaining([
    expect.objectContaining({ stage: "handler", outcome: "pending" }),
  ]));
  await new Promise(resolve => setTimeout(resolve, 600));
  expect(await readEvents()).toHaveLength(0);
}, 8000);

async function readD1Usage() {
  const response = await runtime.dispatchFetch("https://authentication.test/__d1-usage");
  return await response.json() as Record<string, unknown>[];
}

test("a request that reaches D1 logs its round trips under a bounded route and operation", async () => {
  await readD1Usage();
  const categoryId = "private-category-sentinel";
  const canonical = await runtime.dispatchFetch(`https://authentication.test/api/classifieds/canonical/categories/${categoryId}`, { headers: { "x-request-id": requestId, "x-classifieds-canonical-fresh": "1" } });
  expect(canonical.status).toBe(200);
  const input = encodeURIComponent(JSON.stringify({ operation: "categories.list", input: { limit: 10 } }));
  const procedure = await runtime.dispatchFetch(`https://authentication.test/api/trpc/classifiedsRead?input=${input}`, {
    headers: { "x-fixture-bound-renderer": "1", "x-authentication-client-ip": "203.0.113.7", "x-classifieds-protocol": "1" },
  });
  expect(procedure.status).toBe(200);
  const events = await readD1Usage();
  expect(events).toEqual([
    expect.objectContaining({ event: "api.request.d1_usage", service: "api-worker", environment: "qualification", outcome: "succeeded",
      route: "/api/classifieds/canonical/:target", statusClass: "2xx", requestId, d1RoundTrips: expect.any(Number) }),
    expect.objectContaining({ route: "/api/trpc/classifiedsRead", operation: "categories.list", d1RoundTrips: expect.any(Number) }),
  ]);
  for (const event of events) {
    expect(event.d1RoundTrips).toBeGreaterThan(0);
    expect(event.d1Statements).toBeGreaterThanOrEqual(event.d1RoundTrips as number);
    expect(JSON.stringify(event)).not.toMatch(/private-category-sentinel|SELECT/);
  }
});

test("a tRPC HTTP batch of procedures is not attributed to one operation", async () => {
  await readD1Usage();
  const operations = ["categories.list", "categories.list"].map((operation, index) => [index, { operation, input: { limit: 10 } }]);
  await runtime.dispatchFetch(`https://authentication.test/api/trpc/classifiedsRead,classifiedsRead?batch=1&input=${encodeURIComponent(JSON.stringify(Object.fromEntries(operations)))}`, {
    headers: { "x-fixture-bound-renderer": "1", "x-authentication-client-ip": "203.0.113.7", "x-classifieds-protocol": "1" },
  });
  expect(await readD1Usage()).toEqual([expect.objectContaining({ route: "/api/trpc/:procedure", operation: "multiple" })]);
});

test("a request answered without persistence batches logs no D1 usage", async () => {
  await readD1Usage();
  await runtime.dispatchFetch("https://authentication.test/api/trpc/unknownProcedure", { headers: { "x-fixture-bound-renderer": "1", "x-authentication-client-ip": "203.0.113.7" } });
  expect(await readD1Usage()).toEqual([]);
});

test("a log line names the deployment that wrote it, and says so when the bindings are missing", () => {
  expect(eventOrigin({ WORKERS_ENVIRONMENT: "production", CF_VERSION_METADATA: { id: "version-1" } }))
    .toEqual({ service: "api-worker", environment: "production", release: "version-1" });
  expect(eventOrigin({})).toEqual({ service: "api-worker", environment: "unknown", release: "unknown" });
});
