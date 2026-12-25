import { fileURLToPath } from "node:url";
import { harnessTests } from "./bin/playwrightCollections";
import { defineConfig, devices } from "@playwright/test";
import { e2eRenderer } from "../../bin/e2eStack";
import { appUrl as localAppUrl, repositoryRoot } from "../../bin/appPorts";
import { reusePlaywrightServer } from "./bin/playwrightProcessEnvironment";

// Terminal hosts can set both variables. Keep the harness's color choice
// without propagating a contradictory opt-out to every child process.
if (process.env.FORCE_COLOR !== undefined) delete process.env.NO_COLOR;

// Derived from this worktree's path, so `reuseExistingServer` can stay on:
// outside CI, "reuse the server already answering here" now means reusing your
// own. Another worktree's app answers on another URL entirely.
const appUrl = localAppUrl();

/**
 * Escape hatch for environments that ship a pre-provisioned Chromium whose
 * build revision does not match the one pinned by `@playwright/test` — cloud
 * sandboxes, devcontainers, custom CI images. Leave it unset everywhere else,
 * including CI, where `playwright install` provides the matching build.
 *
 * See `docs/agents/test-harness-operation.md`.
 */
const chromiumExecutable = process.env.E2E_CHROMIUM_EXECUTABLE;

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  timeout: 60_000,
  maxFailures: 1,
  testDir: fileURLToPath(new URL(".", import.meta.url)),
  testIgnore: harnessTests,
  // Runs after `webServer` answers on the app URL and before the first test. Prepares
  // Git LFS assets when reusing a server and checks the served static assets. See `docs/agents/test-harness-operation.md`.
  globalSetup: fileURLToPath(new URL("_helpers/global-setup.ts", import.meta.url)),
  forbidOnly: !!process.env.CI,
  retries: 0,
  // All workers share one API Worker fixture and one Next.js server, so every case
  // must follow the isolation rules in docs/agents/e2e-test-authoring.md. Measured on
  // 4 vCPU, the full collection takes 3.5 min of tests at 4 workers against 7.4 min at 1.
  // CI stays at 1 until runs at 4 on the GitHub runner pass: deploy runs 46993529348,
  // 47059045864 and 47108444973 each failed a different journey there.
  // The vinext renderer also stays at 1: `setLocalFlag` changes a flag for every worker.
  workers: process.env.CI || e2eRenderer() === "vinext" ? 1 : 4,
  reporter: [
    ["html", { open: "never", outputFolder: fileURLToPath(new URL("playwright-report", import.meta.url)) }],
    // Delivery sets this path on each E2E step and sends the reports to Rulark.
    ...(process.env.TEST_JSON_REPORT ? [["json", { outputFile: process.env.TEST_JSON_REPORT }] as const] : []),
  ],
  // `bin/playwright.mjs` sets one output per run; see `bin/runOutput.ts`.
  outputDir: process.env.E2E_OUTPUT_DIR ?? fileURLToPath(new URL("test-results", import.meta.url)),
  use: {
    baseURL: appUrl,
    trace: "retain-on-failure",
    ...(chromiumExecutable
      ? { launchOptions: { executablePath: chromiumExecutable } }
      : {}),
  },

  snapshotPathTemplate:
    "{testDir}/{testFileDir}/{testFileName}-snaps/{projectName}/{arg}{ext}",

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },

    // {
    //   name: "firefox",
    //   use: { ...devices["Desktop Firefox"] },
    // },

    // {
    //   name: "webkit",
    //   use: { ...devices["Desktop Safari"] },
    // },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    // Um binário direto, e não um script de `package.json`: um script para este
    // stack é a resposta errada mais fácil de escolher para "quero ver o app".
    // Ele sobe o fixture do Worker de API, constrói e serve o app — nada dentro dele impõe
    // um prazo mais curto que o `timeout` daqui.
    command: "node tests/e2e/bin/e2e-stack.mjs",
    cwd: repositoryRoot,
    // Playwright ignores web-server stdout by default. The e2e stack inherits
    // build and server output, so pipe it through for diagnosis.
    stdout: "pipe",
    url: appUrl,
    timeout: 300_000, // fixture + next build
    reuseExistingServer: reusePlaywrightServer(),
    gracefulShutdown: {
      // Inner supervisors own detached fixture, build and server groups. A
      // forced outer exit could orphan them, so wait for cooperative cleanup.
      timeout: 0,
      signal: "SIGTERM",
    },
  },
});
