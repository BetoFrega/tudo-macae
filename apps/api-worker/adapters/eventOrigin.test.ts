import { expect, test } from "vitest";
import { eventOrigin } from "../lib/eventOrigin";

test("a log line names the deployment that wrote it, and says so when the bindings are missing", () => {
  expect(eventOrigin({ WORKERS_ENVIRONMENT: "production", CF_VERSION_METADATA: { id: "version-1" } }))
    .toEqual({ service: "api-worker", environment: "production", release: "version-1" });
  expect(eventOrigin({})).toEqual({ service: "api-worker", environment: "unknown", release: "unknown" });
});
