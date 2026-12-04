import { expect, test } from "vitest";
import { authorizationRestart, redirectHost } from "./authorizationQuery";

const signed = {
  response_type: "code", client_id: "client", redirect_uri: "https://claude.ai/api/mcp/auth_callback", state: "estado",
  resource: "https://www.tudomacae.com.br/api/mcp", exp: "1796069057", ba_iat: "1796068457348", ba_param: ["ba_iat", "client_id"], sig: "assinatura",
};

test("restarting authorization keeps the connector's request and drops the server's signature", () => {
  const restart = new URL(authorizationRestart(signed), "https://www.tudomacae.com.br");
  expect(restart.pathname).toBe("/api/auth/oauth2/authorize");
  expect(Object.fromEntries(restart.searchParams)).toEqual({
    response_type: "code", client_id: "client", redirect_uri: "https://claude.ai/api/mcp/auth_callback", state: "estado", resource: "https://www.tudomacae.com.br/api/mcp",
  });
});

test("the consent page names the host that receives the code, and nothing when it is unreadable", () => {
  expect(redirectHost(signed)).toBe("claude.ai");
  expect(redirectHost({ ...signed, redirect_uri: "não é url" })).toBeUndefined();
  expect(redirectHost({})).toBeUndefined();
});
