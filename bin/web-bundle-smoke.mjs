// Serves the built web Worker bundle (Build Output in `.cloudflare/output`) and requests real pages from it.
//
// The Worker bundle is a different artifact from what `next build` and the Next-renderer E2E
// exercise: a renderer or shim regression (for example a recursive `<Image>`) hangs every page
// there and nowhere else. A bundle that builds but cannot answer `/` must fail before production
// mutation and in PR checks, so this gate serves the bundle and reads the pages.
//
// `vite preview` serves the Build Output that `cf deploy --prebuilt` publishes, with the
// configuration recorded in it and so the production `env` vars. Service bindings show "not
// connected" locally, so data sections render their unavailable state, yet every page here still
// answers 200 with a closed document. A page that stops doing so without bindings cannot stay in `PAGES`.
//
// Usage: node bin/web-bundle-smoke.mjs   (after `CLOUDFLARE_ENV=production vite build -c vite.vinext.config.ts`)
// `WEB_BUNDLE_SMOKE_PORT` pins the port; otherwise the OS picks a free one.
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { spawnProcessGroup } from "./processGroup.ts";

const BUILD_OUTPUT = ".cloudflare/output/v1/workers/default/worker.config.json";
const STARTUP_TIMEOUT_MS = 60_000;
// A healthy bundle answers in well under a second; a broken one never answers.
const REQUEST_TIMEOUT_MS = 20_000;
const DIAGNOSTIC_LINES = 6;
const DIAGNOSTIC_LINE_LENGTH = 160;

/**
 * What a page must contain: a closed document proves the whole body streamed, and a marker from
 * the route's own module (its `<h1>` or metadata title, not the shared header) proves that route
 * rendered. One page per route family, so a shim or renderer defect confined to one segment
 * still fails. A route enters only if its own content renders without bindings: `/publicar` and
 * `/admin` render only the shared layout here.
 */
const PAGES = [
  { path: "/", markers: ["</html>", "<img"] },
  { path: "/termos-e-condicoes", markers: ["</html>", "Termos de Uso e Condições Gerais"] },
  { path: "/politica-de-privacidade", markers: ["</html>", "<h1>Política de Privacidade"] },
  { path: "/noticias", markers: ["</html>", "<title>Blog | Tudo Macaé</title>"] },
  { path: "/negocios", markers: ["</html>", "<title>Catálogo de negócios em Macaé"] },
  { path: "/busca?q=pizza", markers: ["</html>", "<title>Buscar | Tudo Macaé</title>"] },
  { path: "/minha-conta/recuperar-senha", markers: ["</html>", "Recuperar acesso"] },
];

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** The log without ANSI styling: CI colors vite's output, splitting the URL with escapes. */
const plainLog = logPath => readFileSync(logPath, "utf8").replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, "");

function tail(logPath) {
  const lines = plainLog(logPath)
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
  return lines.slice(-DIAGNOSTIC_LINES).map(line => `  ${line.slice(0, DIAGNOSTIC_LINE_LENGTH)}`).join("\n");
}

async function checkPage(origin, { path, markers }) {
  const started = Date.now();
  try {
    const response = await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    // The body read shares the request's signal, so a stream that stalls midway also times out.
    const body = await response.text();
    if (response.status !== 200) return `${path}: status ${response.status}, expected 200`;
    const missing = markers.filter(marker => !body.includes(marker));
    if (missing.length > 0) return `${path}: body (${body.length} bytes) lacks ${missing.join(", ")}`;
    console.log(`web-bundle-smoke ${path} 200 ${Date.now() - started}ms`);
    return undefined;
  }
  catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    return timedOut
      ? `${path}: no complete response within ${REQUEST_TIMEOUT_MS}ms`
      : `${path}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

async function waitForReady(logPath, port, exited) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (exited.done) return `vite preview exited with code ${exited.code} before it was ready`;
    if (plainLog(logPath).includes(`http://127.0.0.1:${port}/`)) return undefined;
    await sleep(200);
  }
  return `vite preview was not ready within ${STARTUP_TIMEOUT_MS}ms`;
}

async function main() {
  if (!existsSync(BUILD_OUTPUT)) {
    console.error(`web-bundle-smoke: ${BUILD_OUTPUT} missing; build first with CLOUDFLARE_ENV=production pnpm exec vite build -c vite.vinext.config.ts`);
    return 1;
  }
  const port = process.env.WEB_BUNDLE_SMOKE_PORT ? Number(process.env.WEB_BUNDLE_SMOKE_PORT) : await freePort();
  const workDirectory = mkdtempSync(join(tmpdir(), "web-bundle-smoke-"));
  const logPath = join(workDirectory, "preview.log");
  const logDescriptor = openSync(logPath, "w");
  const exited = { done: false, code: null };
  const group = spawnProcessGroup(
    "pnpm",
    ["exec", "vite", "preview", "-c", "vite.vinext.config.ts", "--host", "127.0.0.1", "--strictPort", "--port", String(port)],
    // CLOUDFLARE_ENV keeps the local article index out, as in the production build.
    { stdio: ["ignore", logDescriptor, logDescriptor], env: { ...process.env, CLOUDFLARE_ENV: "production", CI: "1" } },
  );
  group.child.on("exit", (code) => {
    exited.done = true;
    exited.code = code;
  });
  group.child.on("error", () => {
    exited.done = true;
  });
  const interrupt = () => void group.terminateAndWait().finally(() => process.exit(130));
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);

  let failures = [];
  try {
    const notReady = await waitForReady(logPath, port, exited);
    if (notReady) failures = [notReady];
    else {
      const origin = `http://127.0.0.1:${port}`;
      // Concurrent, so a hung bundle costs one timeout rather than one per page.
      failures = (await Promise.all(PAGES.map(page => checkPage(origin, page)))).filter(Boolean);
    }
    if (failures.length > 0) {
      console.error(`web-bundle-smoke FAILED (${BUILD_OUTPUT}):\n${failures.map(failure => `  ${failure}`).join("\n")}\nvite preview log tail:\n${tail(logPath)}`);
    }
  }
  finally {
    try {
      await group.terminateAndWait();
    }
    catch (error) {
      console.error(`web-bundle-smoke: could not stop vite preview (pid ${group.pid}): ${error instanceof Error ? error.message : error}`);
      failures.push("cleanup");
    }
    closeSync(logDescriptor);
    rmSync(workDirectory, { recursive: true, force: true });
  }
  return failures.length > 0 ? 1 : 0;
}

process.exitCode = await main();
