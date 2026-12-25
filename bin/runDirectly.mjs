import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";

/** In these modes `argv[1]` is an argument of the expression, not a script. */
const evaluatesExpression = () => process.execArgv.some(option => /^(-e|-p|-pe|--eval|--print)(=|$)/.test(option));

/**
 * Whether the module that owns `meta` is the script Node was asked to run, and not an import.
 * Node before 24.2 lacks `import.meta.main`, and trusting it alone would silently skip the script there.
 */
export function runDirectly(meta) {
  if (meta.main !== undefined) return meta.main;
  const entry = process.argv[1];
  if (entry === undefined || evaluatesExpression() || !existsSync(entry)) return false;
  // Node loads the real path, or the given one under `--preserve-symlinks-main`.
  return [realpathSync(entry), resolve(entry)].includes(meta.filename);
}
