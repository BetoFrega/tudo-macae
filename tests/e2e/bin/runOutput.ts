import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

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

/**
 * The output directory of this run. Playwright empties it at the start and writes traces
 * there until the end, so runs that overlap cannot share one. Directories of runs that
 * ended are removed; one that is still running keeps its own.
 */
export function prepareRunOutput(directory: string, pid = process.pid) {
  for (const entry of readdirSync(directory)) {
    const owner = /^run-(\d+)$/.exec(entry)?.[1];
    if (owner && !processIsRunning(Number(owner))) rmSync(join(directory, entry), { recursive: true, force: true });
  }
  return join(directory, `run-${pid}`);
}
