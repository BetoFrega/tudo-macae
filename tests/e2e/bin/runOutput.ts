import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { repositoryRoot } from "../../../bin/appPorts.ts";

/** The configurations whose `outputDir` is the shared `tests/e2e/test-results`. */
const sharedOutputConfigs = ["playwright.config.ts", "playwright.full.config.ts"]
  .map(config => resolve(repositoryRoot, "tests/e2e", config));

const commandsWithoutRun = new Set(["--list", "--help", "-h", "--version", "-V"]);

function processIsRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  }
  catch (error) {
    // EPERM means the process exists and belongs to someone else.
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
}

function removeEndedRuns(directory: string) {
  for (const entry of readdirSync(directory)) {
    const owner = /^run-(\d+)$/.exec(entry)?.[1];
    if (owner && !processIsRunning(Number(owner))) rmSync(join(directory, entry), { recursive: true, force: true });
  }
}

/**
 * Gives a run its own output inside `directory`. Playwright empties the output at the start
 * and writes traces there until the end, so runs that overlap cannot share one.
 *
 * A run that names its output, or a configuration that has another one, keeps Playwright's
 * own output and list of failed tests. Commands that run no test remove nothing.
 */
export function runOutputArguments(
  directory: string,
  runnerArguments: readonly string[],
  selected: { config?: string | undefined; output?: string | undefined },
  { env = process.env, pid = process.pid }: { env?: Record<string, string | undefined>; pid?: number } = {},
) {
  if (selected.output !== undefined) return [];
  if (selected.config !== undefined && !sharedOutputConfigs.includes(resolve(selected.config))) return [];
  mkdirSync(directory, { recursive: true });
  if (!runnerArguments.some(argument => commandsWithoutRun.has(argument))) removeEndedRuns(directory);
  return [
    `--output=${join(directory, `run-${pid}`)}`,
    // `--last-failed` reads it by default from the output directory, which is new on every run.
    ...env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE ? [] : [`--last-failed-file=${join(directory, ".last-run.json")}`],
  ];
}
