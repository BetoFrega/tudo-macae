import { existsSync, realpathSync } from "node:fs";

/**
 * Whether the module that owns `meta` is the script Node was asked to run, and not an import.
 * `import.meta.main` would silently skip the script on Node versions that lack it.
 */
export function runDirectly(meta) {
  const entry = process.argv[1];
  return entry !== undefined && existsSync(entry) && realpathSync(entry) === meta.filename;
}
