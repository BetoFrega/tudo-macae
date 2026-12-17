import { bindings, defineConfig } from "cf/config";

// Built in checks only; the root web Worker (`cloudflare.config.ts`) is the one delivered.
export default defineConfig({
  worker: {
    name: "tudo-macae-terms-workers",
    compatibilityDate: "2026-09-27",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./worker/index.ts",
    workersDev: false,
    observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
    assets: { notFoundHandling: "none" },
    env: {
      ASSETS: bindings.assets(),
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
  },
});
