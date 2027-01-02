import { ClassifiedsRequestError, isClassifiedsRequestId } from "../protocol";

export type ClassifiedsCredential = {
  session?: string | undefined;
  /** The visitor's address at the edge; the Worker trusts it only from the web Worker. */
  clientAddress?: string | undefined;
};

export function classifiedsRequestId(correlationId: string) {
  return isClassifiedsRequestId(correlationId) ? correlationId : crypto.randomUUID();
}

export function classifiedsHeaders(publicOrigin: string, requestId: string, credential: ClassifiedsCredential) {
  const headers = new Headers({ "origin": publicOrigin, "x-request-id": requestId, "x-classifieds-protocol": "1", "x-authentication-protocol": "1" });
  if (credential.session) headers.set("cookie", `session=${encodeURIComponent(credential.session)}`);
  if (credential.clientAddress) headers.set("x-authentication-client-ip", credential.clientAddress);
  return headers;
}

/** Rejects a response outside the Classifieds protocol; returns whether the server already reported the failure. */
export function checkProtocol(response: Response, requestId: string) {
  const serverReportedFailure = response.headers.get("x-classifieds-error-reported") === "1";
  if (response.headers.get("x-classifieds-protocol") !== "1") throw new ClassifiedsRequestError("incompatible", requestId, serverReportedFailure);
  return serverReportedFailure;
}

export function unexpectedStatusError(status: number, requestId: string, serverReportedFailure: boolean) {
  return new ClassifiedsRequestError(status === 401 || status === 403 ? "forbidden" : "unavailable", requestId, serverReportedFailure);
}
