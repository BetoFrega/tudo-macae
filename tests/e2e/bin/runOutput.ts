import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LAST_RUN = ".last-run.json";
/** Disappears with the output, which Playwright removes at the start and recreates to run tests. */
const UNUSED = ".unused";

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

function endedRuns(directory: string) {
  return readdirSync(directory).filter((entry) => {
    const owner = /^run-(\d+)$/.exec(entry)?.[1];
    return owner !== undefined && !processIsRunning(Number(owner));
  });
}

/**
 * Opens an output of its own for a run, inside `directory`. Playwright empties the output at
 * the start and writes traces there until the end, so runs that overlap cannot share one.
 *
 * The command line does not say whether tests will run on this output: `--list` and `--ui`
 * may run none, and `--output` or another configuration has its own. `close` reads that from
 * what Playwright left here, and only a run that got as far as executing its selection, even
 * an empty one under `--pass-with-no-tests`, replaces the ones that had ended before it.
 * Playwright keeps the list `--last-failed` reads in the output unless `--last-failed-file`
 * names another place, so a list found here is carried to the next run.
 */
export function openRunOutput(directory: string, pid = process.pid) {
  const path = join(directory, `run-${pid}`);
  const history = join(directory, LAST_RUN);
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, UNUSED), "");
  if (existsSync(history)) copyFileSync(history, join(path, LAST_RUN));
  const replaced = endedRuns(directory);

  return {
    path,
    close() {
      if (existsSync(join(path, UNUSED))) {
        rmSync(path, { recursive: true, force: true });
        return;
      }
      if (!existsSync(path)) return;
      if (existsSync(join(path, LAST_RUN))) copyFileSync(join(path, LAST_RUN), history);
      for (const entry of replaced) rmSync(join(directory, entry), { recursive: true, force: true });
    },
  };
}
