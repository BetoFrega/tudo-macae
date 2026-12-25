import { blogFailureRoute } from "./blogHttp";
import { blogPublicFailureRoute } from "./blogPublicHttp";
import { isClassifiedsCanonicalRoute } from "./classifiedsCanonical";
import { isClassifiedsPhotoRoute } from "./classifiedsPhotoHttp";
import { mediaFailureRoute } from "./mediaHttp";
import { whatsappWebhookPath } from "./whatsappWebhook";

export function failureEventName(failureCategory: string | undefined, classifiedsRequest: boolean, pathname: string) {
  if (failureCategory === "email_delivery") return "authentication.email.delivery_failed";
  if (mediaFailureRoute(pathname)) return "media.request.unavailable";
  if (blogFailureRoute(pathname)) return "blog.request.unavailable";
  if (blogPublicFailureRoute(pathname)) return "blog.public.unavailable";
  if (pathname === whatsappWebhookPath) return "whatsapp.request.unavailable";
  return classifiedsRequest ? "classifieds.request.unavailable" : "authentication.request.unavailable";
}

/** Classifieds, Media, Blog, public Blog and WhatsApp webhook failures are their own signals, never authentication diagnostics. */
export const hasOwnFailureSignal = (pathname: string, classifiedsRequest: boolean) => classifiedsRequest || !!mediaFailureRoute(pathname) || !!blogFailureRoute(pathname) || !!blogPublicFailureRoute(pathname) || pathname === whatsappWebhookPath;

/** The bounded route name a failure log carries, never the requested URL. */
export function failureRoute(pathname: string) {
  const mediaRoute = mediaFailureRoute(pathname) ?? blogFailureRoute(pathname) ?? blogPublicFailureRoute(pathname);
  if (mediaRoute) return mediaRoute;
  if (isClassifiedsCanonicalRoute(pathname)) return "/api/classifieds/canonical/:target";
  if (isClassifiedsPhotoRoute(pathname)) return "/api/classifieds/photos/:operation";
  if (pathname === whatsappWebhookPath) return pathname;
  return pathname.startsWith("/api/trpc/") ? "/api/trpc/:procedure" : "/api/auth/:operation";
}
