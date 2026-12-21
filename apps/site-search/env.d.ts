/* eslint-disable */
interface __BaseEnv_Env {
  // Production only; without them every search answers 502.
  SEARCH_DB?: D1Database;
  SEARCH_VECTORS?: VectorizeIndex;
  AI?: Ai;
  WORKER_VERSION?: { id: string };
}
declare namespace Cloudflare {
  interface Env extends __BaseEnv_Env {}
}
interface Env extends __BaseEnv_Env {}
