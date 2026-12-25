import posthog from "@/integrations/analytics/posthog";

type BrowserFailure = { event: string; outcome: string; operationId: string; route: string; [detail: string]: unknown };

/** Reports an authentication failure seen by the browser with the same fields in the console and in PostHog. */
export function reportBrowserFailure(posthogEvent: string, { event, ...details }: BrowserFailure) {
  const report = {
    event,
    service: "browser",
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_APP_RELEASE ?? "unknown",
    ...details,
  };
  console.warn(JSON.stringify(report));
  posthog.capture(posthogEvent, report);
}
