import { classifiedsFailureReport } from "@tudomacae/classifieds-client/protocol";
import { operationalContext } from "@/lib/operationalContext";

/** Logs a photo route's 5xx once: a failure the API Worker already logged is not logged again. */
export function reportPhotoRouteFailure(failure: { event: string; route: string; outcome: string; operationId: string }, error: unknown) {
  if (classifiedsFailureReport(error).alreadyLogged) return;
  console.error(JSON.stringify({
    ...failure,
    ...operationalContext(),
    statusClass: "5xx",
    cause: error instanceof Error ? error.name : "UnknownError",
  }));
}
