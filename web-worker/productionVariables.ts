/**
 * Plain variables of the production web Worker (`tudo-macae-terms-workers`).
 * `cloudflare.config.ts` binds them, `vite.vinext.config.ts` inlines the
 * NEXT_PUBLIC_* ones into the browser bundle, `bin/devEnvironment.ts` gives
 * `pnpm run dev` the analytics ones, and `web-worker/runtimeIdentity.ts`
 * derives K_REVISION.
 */
export const productionWebWorkerVariables = {
  K_SERVICE: "tudo-macae-terms-workers",
  FORWARD_CLIENT_ADDRESS: "1",
  AUTHENTICATION_AUTHORITY: "better-auth",
  AUTHENTICATION_API_URL: "https://tudo-macae-api-production.frega.workers.dev",
  AUTHENTICATION_DIAGNOSTICS_ENABLED: "true",
  PUBLIC_APP_ORIGIN: "https://www.tudomacae.com.br",
  PUBLIC_ARTICLE_INDEX_URL: "https://tudo-macae-public-article-index.frega.workers.dev",
  SITE_SEARCH_URL: "https://tudo-macae-site-search.frega.workers.dev",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAFUPX0zOHT6VJ_1g",
  NEXT_PUBLIC_POSTHOG_HOST: "https://t.tudomacae.com.br",
  NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_hsJ53t7erFJXLbu8InsQxr85MWzQtkGksfmQMR27mDi",
  NEXT_PUBLIC_EDITORIAL_IMAGE_TRANSFORM_ORIGIN: "https://images.tudomacae.com.br",
  EDITORIAL_IMAGE_ORIGIN_ENABLED: "1",
  EDITORIAL_MCP_MODE: "enabled",
  EDITORIAL_MCP_READS_PER_MINUTE: "120",
  EDITORIAL_MCP_MUTATIONS_PER_MINUTE: "30",
} as const satisfies Record<string, string>;
