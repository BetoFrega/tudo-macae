import { readFlagshipFlag } from "@/integrations/release-control/flagshipFlag";
import { createReleaseReader } from "./releaseVisibility";

/** Request header with the decision; the proxy overwrites whatever the client sent. */
export const homeMuralHeader = "x-home-mural";

/**
 * Replaces the home page with the mural of Businesses. The flag lives in Cloudflare
 * Flagship (app `tudo-macae`); off, unavailable or unknown keeps the current home.
 * The proxy reads it: a page that waits for the flag misses the first HTML, and React
 * holds what comes later for about 300 ms after the first paint.
 */
export const homeMuralReleased = createReleaseReader({
  flagKey: "home-mural",
  event: "home_mural_visibility_flag",
  context: "home",
  read: readFlagshipFlag,
});
