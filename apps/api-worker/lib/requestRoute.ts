import { router } from "./trpcRouter";
import { mcpMetadataPath } from "./mcp";
import { syntheticJourneyBusinessPath, syntheticJourneyCleanupPath } from "./syntheticJourney";
import { mediaFailureRoute } from "./mediaHttp";
import { blogFailureRoute } from "./blogHttp";
import { blogPublicFailureRoute } from "./blogPublicHttp";
import { isClassifiedsCanonicalRoute } from "./classifiedsCanonical";
import { isClassifiedsPhotoRoute } from "./classifiedsPhotoHttp";

const exactRoutes = new Set(["/api/mcp", mcpMetadataPath, syntheticJourneyBusinessPath, syntheticJourneyCleanupPath]);
const procedures = new Set(Object.keys(router._def.procedures));

function trpcRoute(pathname: string) {
  const procedure = pathname.slice("/api/trpc/".length);
  return procedures.has(procedure) ? `/api/trpc/${procedure}` : "/api/trpc/:procedure";
}

/** First match wins; each template is bounded, so it may be a telemetry dimension. */
const templates: [(pathname: string) => boolean, (pathname: string) => string | undefined][] = [
  [pathname => exactRoutes.has(pathname), pathname => pathname],
  [pathname => pathname.startsWith("/api/trpc/"), trpcRoute],
  [pathname => pathname.startsWith("/api/auth/"), () => "/api/auth/:operation"],
  [pathname => pathname.startsWith("/internal/identities/"), () => "/internal/identities/:uid"],
  [isClassifiedsCanonicalRoute, () => "/api/classifieds/canonical/:target"],
  [isClassifiedsPhotoRoute, () => "/api/classifieds/photos/:operation"],
  [() => true, pathname => mediaFailureRoute(pathname) ?? blogFailureRoute(pathname) ?? blogPublicFailureRoute(pathname)],
];

/** The request's route template; raw paths never leave this function. */
export function requestRoute(pathname: string) {
  for (const [matches, template] of templates) {
    const route = matches(pathname) ? template(pathname) : undefined;
    if (route) return route;
  }
  return "unmatched";
}
