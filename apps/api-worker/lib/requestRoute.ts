import { router } from "./trpcRouter";
import { machinePaths } from "./machinePaths";
import { editorialFailure } from "./requestFailures";
import { isClassifiedsCanonicalRoute } from "./classifiedsCanonical";
import { isClassifiedsPhotoRoute } from "./classifiedsPhotoHttp";

const procedures = new Set(Object.keys(router._def.procedures));

function trpcRoute(pathname: string) {
  const procedure = pathname.slice("/api/trpc/".length);
  return procedures.has(procedure) ? `/api/trpc/${procedure}` : "/api/trpc/:procedure";
}

/** First match wins; each template is bounded, so it may be a telemetry dimension. */
const templates: [(pathname: string) => boolean, (pathname: string) => string | undefined][] = [
  [pathname => machinePaths.has(pathname), pathname => pathname],
  [pathname => pathname.startsWith("/api/trpc/"), trpcRoute],
  [pathname => pathname.startsWith("/api/auth/"), () => "/api/auth/:operation"],
  [isClassifiedsCanonicalRoute, () => "/api/classifieds/canonical/:target"],
  [isClassifiedsPhotoRoute, () => "/api/classifieds/photos/:operation"],
  [() => true, pathname => editorialFailure(pathname)?.route],
];

/** The request's route template; raw paths never leave this function. */
export function requestRoute(pathname: string) {
  for (const [matches, template] of templates) {
    const route = matches(pathname) ? template(pathname) : undefined;
    if (route) return route;
  }
  return "unmatched";
}
