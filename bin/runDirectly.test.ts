// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

// These tests run real processes, which the Workers runtime (quality-flare's Tests check) lacks.
const inWorkers = globalThis.navigator?.userAgent === "Cloudflare-Workers";
const helper = pathToFileURL(path.resolve("bin/runDirectly.mjs")).href;
let directory: string;
let script: string;
let link: string;

const node = (...args: string[]) => execFileSync(process.execPath, args, { encoding: "utf8" }).trim();

describe.skipIf(inWorkers).each([
  ["what Node reports", "import.meta"],
  ["paths, where Node reports nothing", "{ filename: import.meta.filename }"],
])("running a script, by %s", (_source, meta) => {
  beforeEach(() => {
    directory = realpathSync(mkdtempSync(path.join(tmpdir(), "run-directly-")));
    script = path.join(directory, "script.mjs");
    link = path.join(directory, "link.mjs");
    writeFileSync(script, `import { runDirectly } from ${JSON.stringify(helper)};\nconsole.log(runDirectly(${meta}) ? "ran" : "imported");\n`);
    symlinkSync(script, link);
  });

  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  test("recognizes the script Node was asked to run, by its path or through a link", () => {
    expect(node(script)).toBe("ran");
    expect(node(link)).toBe("ran");
    expect(node("--preserve-symlinks-main", link)).toBe("ran");
  });

  test("tells an imported module apart from the script that imports it", () => {
    const importer = path.join(directory, "importer.mjs");
    writeFileSync(importer, `import "./script.mjs";\n`);
    expect(node(importer)).toBe("imported");
  });

  test.each(["-e", "--eval", "-p", "--print", "-pe"])("ignores a script path given as an argument to %s", (option) => {
    const expression = `import(${JSON.stringify(pathToFileURL(script).href)}); ""`;
    expect(node(option, expression, script)).toBe("imported");
    expect(node(option, expression, link)).toBe("imported");
  });

  test("answers no when Node reads the program from standard input", () => {
    const output = execFileSync(process.execPath, ["--input-type=module", "-"], { encoding: "utf8", input: `import ${JSON.stringify(pathToFileURL(script).href)};` });
    expect(output.trim()).toBe("imported");
  });
});
