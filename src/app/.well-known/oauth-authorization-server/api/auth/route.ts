import { proxyMachineRequest } from "@/integrations/authentication/httpProxy";

/** RFC 8414 metadata for the issuer `<origin>/api/auth`, at its path-inserted well-known URL. */
export function GET(request: Request) {
  return proxyMachineRequest(request, "/api/auth/.well-known/oauth-authorization-server");
}
