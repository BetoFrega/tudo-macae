// @vitest-environment node
import { expect, test, vi } from "vitest";
import { runAgentHarnessCli } from "./checkAgentHarnessCli.mjs";

const repositoryRoot = "/repository";

async function runCli(commandArguments: string[], harnessFailures: string[] = [], artifactFailures: string[] = []) {
  const output = { stdout: "", stderr: "" };
  const checkArtifacts = vi.fn(async () => artifactFailures);
  const status = await runAgentHarnessCli({
    commandArguments,
    checkArtifacts,
    checkHarness: async () => ({ failures: harnessFailures, ok: harnessFailures.length === 0 }),
    repositoryRoot,
    writeStderr: (value) => { output.stderr += value; },
    writeStdout: (value) => { output.stdout += value; },
  });
  return { status, ...output, checkArtifacts };
}

test("approves a consistent repository", async () => {
  const { checkArtifacts, ...result } = await runCli([]);

  expect(result).toEqual({ status: 0, stdout: "Agent harness is consistent.\n", stderr: "" });
  expect(checkArtifacts).toHaveBeenCalledWith({ repositoryRoot, staged: false });
});

test("checks the staged artifacts of the requested repository", async () => {
  const { checkArtifacts } = await runCli(["--staged", "--artifacts-root", "/fixture"]);

  expect(checkArtifacts).toHaveBeenCalledWith({ repositoryRoot: "/fixture", staged: true });
});

test.each([[["--artifacts-root"]], [["--artifacts-root", "--staged"]]])("lists a missing path before the harness and artifact failures: %s", async (commandArguments) => {
  const { status, stdout, stderr } = await runCli(commandArguments, ["broken pointer"], ["residue"]);

  expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
  expect(stderr).toBe("Agent harness check failed:\n\n- --artifacts-root requires a path\n- broken pointer\n- residue\n");
});
