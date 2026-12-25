import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { openRunOutput } from "../tests/e2e/bin/runOutput";

const running = `run-${process.pid}`;

function resultsWithTwoRuns() {
  const directory = mkdtempSync(join(tmpdir(), "run-output-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const ended = `run-${spawnSync(process.execPath, ["--version"]).pid}`;
  for (const name of [running, ended, "e2e-logs"]) mkdirSync(join(directory, name));
  writeFileSync(join(directory, ".last-run.json"), "previous");
  return { directory, ended, history: () => readFileSync(join(directory, ".last-run.json"), "utf8") };
}

/** What Playwright does to the output before the tests. */
function start(path: string) {
  rmSync(path, { recursive: true });
}

/** What the first worker does to the output. */
function runTests(path: string) {
  mkdirSync(path);
}

test("a run that finishes keeps the one still running and replaces the one that had ended", () => {
  const { directory, ended, history } = resultsWithTwoRuns();
  const output = openRunOutput(directory, 1);

  expect(readFileSync(join(output.path, ".last-run.json"), "utf8")).toBe("previous");
  start(output.path);
  runTests(output.path);
  writeFileSync(join(output.path, ".last-run.json"), "this run");
  expect(existsSync(join(directory, ended))).toBe(true);
  output.close();

  expect(readdirSync(directory).sort()).toEqual([".last-run.json", "e2e-logs", "run-1", running].sort());
  expect(history()).toBe("this run");
});

test("a run that keeps its list of failed tests elsewhere still replaces the one that had ended", () => {
  const { directory, ended, history } = resultsWithTwoRuns();
  const output = openRunOutput(directory, 1);
  start(output.path);
  runTests(output.path);
  output.close();

  expect(existsSync(join(directory, ended))).toBe(false);
  expect(history()).toBe("previous");
});

test("a command that leaves the output untouched, such as --list or --output, changes nothing", () => {
  const { directory, history } = resultsWithTwoRuns();
  const before = readdirSync(directory);

  openRunOutput(directory, 1).close();

  expect(readdirSync(directory)).toEqual(before);
  expect(history()).toBe("previous");
});

test("opening the UI, which removes the output but runs no test, keeps the traces of the run that ended", () => {
  const { directory, ended, history } = resultsWithTwoRuns();
  const output = openRunOutput(directory, 1);
  start(output.path);
  output.close();

  expect(existsSync(join(directory, ended))).toBe(true);
  expect(history()).toBe("previous");
});
