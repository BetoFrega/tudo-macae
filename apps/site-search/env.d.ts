/* eslint-disable */
interface __BaseEnv_Env {
  AI_SEARCH: AiSearchInstance;
  // Production only; the local configuration has no own index.
  SEARCH_DB?: D1Database;
  SEARCH_VECTORS?: VectorizeIndex;
  AI?: Ai;
  // Production only; absent, AI Search answers.
  FLAGS?: Flagship;
  WORKER_VERSION?: { id: string };
  OIDC_AUDIENCE: string;
  OIDC_SERVICE_ACCOUNT: string;
}
declare namespace Cloudflare {
  interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
