import { expect, test } from "vitest";
import { httpFailureSchema, isNextPrefetch } from "../tests/e2e/_helpers/httpDiagnostics";

const failure = {
  at: new Date().toISOString(), status: 500, method: "GET", path: "/admin/anuncios?token=private",
  rsc: false, prefetch: false, bodyKind: "html",
};

test("an HTTP failure keeps only its sanitized diagnostic shape", () => {
  const parsed = httpFailureSchema.parse(failure);
  expect(parsed.path).toBe("/admin/anuncios");
  expect(JSON.stringify(parsed)).not.toContain("private");
  expect(httpFailureSchema.safeParse({ ...failure, status: 401 }).success).toBe(false);
});

test("recognizes every Next prefetch variant", () => {
  const prefetchHeaders: Record<string, string>[] = [
    { "next-router-prefetch": "1" }, { "next-router-prefetch": "2" }, { "next-router-prefetch": "3" },
    { "next-router-segment-prefetch": "/_tree" },
  ];
  for (const headers of prefetchHeaders) expect(isNextPrefetch(headers)).toBe(true);
  expect(isNextPrefetch({ rsc: "1" })).toBe(false);
});
