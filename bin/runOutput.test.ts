import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { prepareRunOutput } from "../tests/e2e/bin/runOutput";

test("a new run gets its own output, keeps the one in use and removes the one that ended", () => {
  const directory = mkdtempSync(join(tmpdir(), "run-output-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const running = `run-${process.pid}`;
  const ended = `run-${spawnSync(process.execPath, ["--version"]).pid}`;
  for (const name of [running, ended, "e2e-logs"]) mkdirSync(join(directory, name));

  expect(prepareRunOutput(directory, 1)).toBe(join(directory, "run-1"));
  expect(readdirSync(directory).sort()).toEqual(["e2e-logs", running].sort());
});
