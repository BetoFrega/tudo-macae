// @vitest-environment node
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import { runDirectly } from "./runDirectly.mjs";

const { argv } = process;
let directory: string;
let script: string;

beforeEach(() => {
  directory = realpathSync(mkdtempSync(path.join(tmpdir(), "run-directly-")));
  script = path.join(directory, "script.mjs");
  writeFileSync(script, "");
});

afterEach(() => {
  process.argv = argv;
  rmSync(directory, { recursive: true, force: true });
});

const runWith = (...entry: string[]) => {
  process.argv = ["node", ...entry];
  return runDirectly({ filename: script });
};

test("recognizes the script Node was asked to run", () => {
  expect(runWith(script)).toBe(true);
});

test("recognizes a script run through a symbolic link", () => {
  const link = path.join(directory, "link.mjs");
  symlinkSync(script, link);
  expect(runWith(link)).toBe(true);
});

test("tells an imported module apart from the script that imports it", () => {
  const importer = path.join(directory, "importer.mjs");
  writeFileSync(importer, "");
  expect(runWith(importer)).toBe(false);
});

test("answers no when Node runs no script file", () => {
  expect(runWith()).toBe(false);
  expect(runWith(path.join(directory, "missing.mjs"))).toBe(false);
});
