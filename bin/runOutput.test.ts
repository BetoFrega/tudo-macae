import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { runOutputArguments } from "../tests/e2e/bin/runOutput";

const running = `run-${process.pid}`;

function resultsWithTwoRuns() {
  const directory = mkdtempSync(join(tmpdir(), "run-output-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const ended = `run-${spawnSync(process.execPath, ["--version"]).pid}`;
  for (const name of [running, ended, "e2e-logs"]) mkdirSync(join(directory, name));
  return { directory, ended };
}

const run = (directory: string, args: string[], selected = {}, env = {}) =>
  runOutputArguments(directory, args, selected, { env, pid: 1 });

test("a new run gets its own output, keeps the one in use and removes the one that ended", () => {
  const { directory } = resultsWithTwoRuns();

  expect(run(directory, [])).toEqual([
    `--output=${join(directory, "run-1")}`,
    `--last-failed-file=${join(directory, ".last-run.json")}`,
  ]);
  expect(readdirSync(directory).sort()).toEqual(["e2e-logs", running].sort());
});

test("listing the tests between two runs keeps the traces of the run that ended", () => {
  const { directory, ended } = resultsWithTwoRuns();

  run(directory, ["tests/e2e/ads", "--list"]);
  expect(readdirSync(directory)).toContain(ended);
});

test.each([
  { output: "/tmp/a" },
  { config: "tests/e2e/playwright.harness.config.ts" },
])("a run with an output of its own keeps it, with its list of failed tests: %o", (selected) => {
  const { directory, ended } = resultsWithTwoRuns();

  expect(run(directory, ["--last-failed"], selected)).toEqual([]);
  expect(readdirSync(directory)).toContain(ended);
});

test("a list of failed tests chosen in the environment stays in use", () => {
  const { directory } = resultsWithTwoRuns();

  expect(run(directory, [], { config: "tests/e2e/playwright.full.config.ts" }, { PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: "/tmp/a.json" }))
    .toEqual([`--output=${join(directory, "run-1")}`]);
});
