import { expect, test } from "vitest";
import { ClassifiedsRequestError, classifiedsFailureReport } from "../protocol";

test("a failure the API Worker logged is not logged again and keeps its request ID", () => {
  expect(classifiedsFailureReport(new ClassifiedsRequestError("unavailable", "request-1", true), "local-1"))
    .toEqual({ alreadyLogged: true, cause: "unavailable", correlationId: "request-1" });
});

test("a failed request the API Worker did not log is logged under its request ID", () => {
  expect(classifiedsFailureReport(new ClassifiedsRequestError("incompatible", "request-2"), "local-1"))
    .toEqual({ alreadyLogged: false, cause: "incompatible", correlationId: "request-2" });
});

test("any other error is logged under the caller's ID, or a new one", () => {
  expect(classifiedsFailureReport(new Error("boom"), "local-1")).toEqual({ alreadyLogged: false, cause: "unexpected", correlationId: "local-1" });
  expect(classifiedsFailureReport(new Error("boom")).correlationId).toMatch(/^[\da-f-]{36}$/);
});
