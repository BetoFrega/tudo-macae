type DeploymentBindings = { WORKERS_ENVIRONMENT?: string; CF_VERSION_METADATA?: { id: string } };

/** Where a log line comes from. A local or test run without the bindings reads "unknown", so the fields are always present. */
export const eventOrigin = (env: DeploymentBindings) => ({
  service: "api-worker", environment: env.WORKERS_ENVIRONMENT ?? "unknown", release: env.CF_VERSION_METADATA?.id ?? "unknown",
});
