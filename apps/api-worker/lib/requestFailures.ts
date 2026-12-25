import { mediaErrorReportedHeader } from "@tudomacae/editorial-media/protocol";
import { blogErrorReportedHeader } from "@tudomacae/editorial-blog/protocol";
import { blogPublicErrorReportedHeader } from "@tudomacae/editorial-blog/publicProtocol";
import { blogFailureRoute, blogUnavailableMessage } from "./blogHttp";
import { blogPublicFailureRoute, blogPublicUnavailableMessage } from "./blogPublicHttp";
import { isClassifiedsCanonicalRoute } from "./classifiedsCanonical";
import { isClassifiedsPhotoRoute } from "./classifiedsPhotoHttp";
import { mediaFailureRoute, mediaUnavailableMessage } from "./mediaHttp";
import { whatsappWebhookPath } from "./whatsappWebhook";

/** `reportedHeader` marks a 5xx this Worker logged, so the app does not log the same failure again. */
const editorialFailures = [
  { routeOf: mediaFailureRoute, event: "media.request.unavailable", message: mediaUnavailableMessage, reportedHeader: mediaErrorReportedHeader },
  { routeOf: blogFailureRoute, event: "blog.request.unavailable", message: blogUnavailableMessage, reportedHeader: blogErrorReportedHeader },
  { routeOf: blogPublicFailureRoute, event: "blog.public.unavailable", message: blogPublicUnavailableMessage, reportedHeader: blogPublicErrorReportedHeader },
];

/** How a failure of a Media, Blog or public Blog request is logged and answered; `undefined` for any other path. */
export function editorialFailure(pathname: string) {
  for (const { routeOf, ...failure } of editorialFailures) {
    const route = routeOf(pathname);
    if (route) return { ...failure, route };
  }
  return undefined;
}

export function failureEventName(failureCategory: string | undefined, classifiedsRequest: boolean, pathname: string) {
  if (failureCategory === "email_delivery") return "authentication.email.delivery_failed";
  const editorial = editorialFailure(pathname);
  if (editorial) return editorial.event;
  if (pathname === whatsappWebhookPath) return "whatsapp.request.unavailable";
  return classifiedsRequest ? "classifieds.request.unavailable" : "authentication.request.unavailable";
}

/** Classifieds, Media, Blog, public Blog and WhatsApp webhook failures are their own signals, never authentication diagnostics. */
export const hasOwnFailureSignal = (pathname: string, classifiedsRequest: boolean) => classifiedsRequest || !!editorialFailure(pathname) || pathname === whatsappWebhookPath;

/** The bounded route name a failure log carries, never the requested URL. */
export function failureRoute(pathname: string) {
  const editorial = editorialFailure(pathname);
  if (editorial) return editorial.route;
  if (isClassifiedsCanonicalRoute(pathname)) return "/api/classifieds/canonical/:target";
  if (isClassifiedsPhotoRoute(pathname)) return "/api/classifieds/photos/:operation";
  if (pathname === whatsappWebhookPath) return pathname;
  return pathname.startsWith("/api/trpc/") ? "/api/trpc/:procedure" : "/api/auth/:operation";
}
