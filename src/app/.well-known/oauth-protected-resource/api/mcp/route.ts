import { proxyMachineRequest } from "@/integrations/authentication/httpProxy";

/** RFC 9728 metadata for the MCP endpoint; the API Worker owns its content. */
export function GET(request: Request) {
  return proxyMachineRequest(request, "/.well-known/oauth-protected-resource/api/mcp");
}
