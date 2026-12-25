import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "vitest";

// These tests run real processes, which the Workers runtime (quality-flare's Tests check) lacks.
const inWorkers = globalThis.navigator?.userAgent === "Cloudflare-Workers";

const execute = promisify(execFile);
// The e2e workspace owns @playwright/test; pnpm links it only into that workspace.
const playwrightCli = createRequire(resolve("tests/e2e/package.json")).resolve("@playwright/test/cli");
type Suite = { suites?: Suite[]; specs?: { file: string; title: string }[] };

function identities(suite: Suite): string[] {
  return [
    ...(suite.specs ?? []).map(spec => `${spec.file}: ${spec.title}`),
    ...(suite.suites ?? []).flatMap(identities),
  ].sort();
}

async function collect(config: string, env = process.env) {
  const { stdout } = await execute(process.execPath, [
    playwrightCli, "test", `--config=${config}`,
    "--list", "--reporter=json",
  ], { env, maxBuffer: 8 * 1024 * 1024 });
  return identities(JSON.parse(stdout));
}

test.skipIf(inWorkers)("the application entrypoint collects only application journeys, while harness collections partition every case", async () => {
  const directory = await mkdtemp(join(tmpdir(), "playwright-collections-"));
  const next = { ...process.env, E2E_RENDERER: "next" };
  try {
    const all = join(directory, "all.config.mts");
    await writeFile(all, `import app from ${JSON.stringify(resolve("tests/e2e/playwright.config.ts"))}; export default { ...app, testDir: ${JSON.stringify(resolve("tests/e2e"))}, testIgnore: [], globalSetup: undefined };`);
    const collections = await Promise.allSettled([
      collect("tests/e2e/playwright.config.ts"),
      collect("tests/e2e/playwright.harness.config.ts"),
      collect("tests/e2e/playwright.harness-app.config.ts"),
      collect(all),
      collect("tests/e2e/playwright.full.config.ts", next),
    ]);
    const [application, isolatedHarness, appHarness, complete, full] = collections.map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    expect(application.length).toBeGreaterThan(0);
    expect(isolatedHarness.length).toBeGreaterThan(0);
    expect(appHarness).toEqual([
      "fixture-cleanup.spec.ts: Falha ao salvar subcategoria remove a categoria criada pela fixture",
      "session-fixture-readiness.spec.ts: A fixture de sessão espera a leitura inicial da pendência antes de liberar navegação",
    ]);
    const partition = [...application, ...isolatedHarness, ...appHarness];
    expect(new Set(partition).size).toBe(partition.length);
    expect(partition.sort()).toEqual(complete);
    // The full collection serves the Next renderer, where these journeys only skip themselves.
    expect(full).toEqual(complete.filter(identity => !/^(admin\/moderation|business\/(claim|home-mural|page-preview|referral))\.spec\.ts: /.test(identity)));
  }
  finally { await rm(directory, { recursive: true, force: true }); }
}, 30_000);
