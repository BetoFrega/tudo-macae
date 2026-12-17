import { existsSync, readFileSync } from "node:fs";
import { bindings, defineConfig, exports } from "cf/config";
import { productionWebWorkerVariables } from "./web-worker/productionVariables.ts";

// The web Worker (ADR 0046), built by `vite.vinext.config.ts`. `CLOUDFLARE_ENV=production`
// selects the deployed Worker; any other build serves `E2E_RENDERER=vinext` locally. Vite's
// own mode is "production" for every build, so it cannot tell the two apart.
const production = process.env.CLOUDFLARE_ENV === "production";
const name = production ? "tudo-macae-terms-workers" : "tudo-macae-web-local";
// Releases tag their version and report it in telemetry (`SOURCE_SHA` readers fall back to K_REVISION).
const sourceSha = production ? process.env.SOURCE_SHA : undefined;

const textBindings = (variables: Record<string, string>) =>
  Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, bindings.text(value)]));

// Locally only declared secrets receive `.dev.vars` values, so each entry the E2E stack writes
// there (`tests/e2e/bin/e2e-stack.mjs`) is declared; without them every page fails to render.
const localSecrets = () => existsSync(".dev.vars")
  ? Object.fromEntries([...readFileSync(".dev.vars", "utf8").matchAll(/^([A-Za-z_]\w*)=/gmu)]
      .map(([, key]) => [key, bindings.secret()]))
  : {};

const articleIndex = production
  ? "tudo-macae-public-article-index"
  : "tudo-macae-public-article-index-prototype";

export default defineConfig({
  worker: {
    name,
    compatibilityDate: "2026-09-27",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./web-worker/worker.ts",
    workersDev: false,
    observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
    assets: { notFoundHandling: "none" },
    env: {
      ...(production ? textBindings(productionWebWorkerVariables) : localSecrets()),
      ...(sourceSha ? { SOURCE_SHA: bindings.text(sourceSha) } : {}),
      ASSETS: bindings.assets(),
      CF_VERSION_METADATA: bindings.versionMetadata(),
      DATA_CACHE: bindings.durableObject({ worker: name, exportName: "DataCache" }),
      // Release flags (`web-worker/flagshipFlag.ts`). Locally the binding reads the local
      // flag store, which starts empty, so every flag resolves to its safe default.
      FLAGS: bindings.flagship({ id: "bbf7fbfb-4575-410d-b948-bb1c47ef30ff" }),
      ARTICLE_INDEX: bindings.worker({ worker: articleIndex, exportName: "ArticleIndexReader" }),
      // `web-worker/outboundBindings.ts` sends calls to AUTHENTICATION_API_URL and SITE_SEARCH_URL through these.
      ...(production
        ? {
            API: bindings.worker({ worker: "tudo-macae-api-production", exportName: "WebRenderer" }),
            SITE_SEARCH: bindings.worker({ worker: "tudo-macae-site-search", exportName: "WebRenderer" }),
          }
        : {}),
    },
    exports: { DataCache: exports.durableObject({ storage: "sqlite" }) },
  },
});
