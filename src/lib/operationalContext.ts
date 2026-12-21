/** The runtime identity every server-side operational event carries (OBSERVABILITY.md). */
export function operationalContext() {
  return {
    service: process.env.K_SERVICE ?? "next",
    environment: process.env.NEXT_PUBLIC_APP_ENV ?? process.env.NODE_ENV,
    release: process.env.K_REVISION ?? process.env.NEXT_PUBLIC_APP_RELEASE ?? "unknown",
  };
}
