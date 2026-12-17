import { fileURLToPath } from "node:url";
import { bindings } from "cf/config";
import { cloudflare } from "@cloudflare/vite-plugin";
import vinext from "vinext";
import { defineConfig } from "vite";
import { productionWebWorkerVariables } from "./web-worker/productionVariables.ts";

// The browser bundle inlines NEXT_PUBLIC_* at build time; Wrangler vars reach only the
// server. The production build takes them from its vars, their single source. Other
// builds supply none, so their browser keeps analytics off.
if (process.env.CLOUDFLARE_ENV === "production") {
  for (const [name, value] of Object.entries(productionWebWorkerVariables)) {
    if (name.startsWith("NEXT_PUBLIC_")) process.env[name] ??= value;
  }
}

// Locally the index answers the `ARTICLE_INDEX` binding (`e2e-stack.mjs` migrates its D1);
// a deployment build (`CLOUDFLARE_ENV`) binds the deployed index instead. The deployed index
// keeps its Wrangler configuration; this mirrors its local top level.
const localArticleIndex = {
  name: "tudo-macae-public-article-index-prototype",
  compatibilityDate: "2026-09-22",
  entrypoint: "./apps/public-article-index/entry.ts",
  env: {
    DB: bindings.d1({ name: "tudo-macae-public-article-index-prototype", id: "local-public-article-index-prototype" }),
    WORKER_VERSION: bindings.versionMetadata(),
  },
};

// Builds the Next app in `src/app` as the web Worker (ADR 0046).
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: [
      { find: /^@\/components\/ui\/image$/u, replacement: fileURLToPath(new URL("./web-worker/image.tsx", import.meta.url)) },
      { find: /^@\/integrations\/release-control\/flagshipFlag$/u, replacement: fileURLToPath(new URL("./web-worker/flagshipFlag.ts", import.meta.url)) },
      { find: /^@\/packages\/editorial\/articleSitemapProduction$/u, replacement: fileURLToPath(new URL("./web-worker/articleSitemapProduction.ts", import.meta.url)) },
    ],
  },
  // Evaluate modules in import order across chunks: `web-worker/outboundBindings.ts` must
  // patch fetch before vinext's fetch cache captures it, or calls bypass the service bindings.
  // Source maps stay off: the plugin turns them on with observability, and with them the
  // upload reached 25.6 MB, which Cloudflare rejects ("multipart: message too large", 10021).
  environments: {
    rsc: { build: { sourcemap: false, rolldownOptions: { output: { strictExecutionOrder: true } } } },
    ssr: { build: { sourcemap: false } },
  },
  plugins: [
    // "use cache" lives in one Durable Object shared by every isolate (`web-worker/dataCache.ts`).
    vinext({ cache: { data: { adapter: fileURLToPath(new URL("./web-worker/dataCache.ts", import.meta.url)) } } }),
    // The Worker itself is `cloudflare.config.ts`.
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      // Where `e2e-stack.mjs` migrates the local D1 and `wrangler flagship --local` writes flags.
      persistState: { path: ".wrangler/state" },
      ...(process.env.CLOUDFLARE_ENV ? {} : { auxiliaryWorkers: [{ config: localArticleIndex }] }),
    }),
  ],
});
