import { execFileSync } from "node:child_process";
import { repositoryRoot } from "../../../bin/appPorts";

// Only the vinext renderer evaluates Flagship flags; it reads Wrangler's local flag store.
const flagshipApp = "bbf7fbfb-4575-410d-b948-bb1c47ef30ff";

export function setLocalFlag(flag: string, state: "on" | "off") {
  const base = ["exec", "wrangler", "flagship", "flags"];
  const scope = ["--local", "--persist-to", ".wrangler/state", "-c", "wrangler.web.jsonc"];
  try {
    execFileSync("pnpm", [...base, "delete", flagshipApp, flag, "--force", ...scope], { cwd: repositoryRoot, stdio: "ignore" });
  }
  catch {
    // Absent from a fresh local store.
  }
  execFileSync("pnpm", [...base, "create", flagshipApp, flag, "--default", state, ...scope], { cwd: repositoryRoot, stdio: "ignore" });
}
