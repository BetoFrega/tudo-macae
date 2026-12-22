import { operationalContext } from "@/lib/operationalContext";
import { failureCategory } from "@/lib/requestDiagnostics";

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
    failureCategory: failureCategory(error),
  }));
}
