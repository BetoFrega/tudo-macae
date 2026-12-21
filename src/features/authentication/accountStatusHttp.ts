import { operationalContext } from "@/lib/operationalContext";

export function accountStatusHeaders(requestId: string) {
  return { "Cache-Control": "private, no-store", "Vary": "Cookie", "x-request-id": requestId };
}

export function reportAccountStatusFailure(event: string, route: string, requestId: string, error: unknown) {
  console.error(JSON.stringify({
    event,
    ...operationalContext(),
    outcome: "failed",
    route,
    statusClass: "5xx",
    requestId,
    failureCategory: error instanceof TypeError ? "type_error" : error instanceof SyntaxError ? "syntax_error" : "unexpected",
  }));
}
