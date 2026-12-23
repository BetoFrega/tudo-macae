import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

type Workflow = {
  on: Record<string, unknown>;
  jobs: Record<string, { if?: string; steps?: { run?: string }[] }>;
};

const directory = ".github/workflows";
const workflow = (file: string) => parse(readFileSync(`${directory}/${file}`, "utf8")) as Workflow;

it("keeps the E2E suite out of pull requests", () => {
  const files = readdirSync(directory).filter((file) => {
    const runs = Object.values(workflow(file).jobs).flatMap(job => job.steps ?? []).map(step => step.run ?? "");
    return runs.some(run => /playwright test|run test:e2e/.test(run));
  });
  expect(files).toContain("deploy.yml");
  for (const file of files) {
    expect(workflow(file).on, file).not.toHaveProperty("pull_request");
    expect(workflow(file).on, file).not.toHaveProperty("pull_request_target");
  }
});

it("runs every check on a pull request that is ready for review, whatever it changes", () => {
  const { on, jobs } = workflow("checks.yml");
  // A path filter would leave the required checks pending forever on the pull requests it skips.
  expect(on).toEqual({
    pull_request: { types: ["opened", "reopened", "synchronize", "ready_for_review"], branches: ["main", "master"] },
  });
  for (const [name, job] of Object.entries(jobs)) {
    expect(job.if, name).toBe("!github.event.pull_request.draft");
  }
});
