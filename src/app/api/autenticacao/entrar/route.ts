import { loginPassword } from "@/integrations/authentication/passwordLoginCommand";
import { isSameOriginMutation, readBoundedJson } from "@/lib/sameOriginMutation";
import { operationalContext } from "@/lib/operationalContext";
import { failureCategory, resolveCorrelationId } from "@/lib/requestDiagnostics";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };

export async function POST(request: Request) {
  const operationId = resolveCorrelationId(request.headers.get("x-auth-operation-id"));
  if (!isSameOriginMutation(request)) {
    return Response.json({ success: false, error: "Não foi possível entrar. Tente novamente." }, { status: 403, headers });
  }
  const input = await readBoundedJson(request);
  if (input === null) {
    return Response.json({ success: false, error: "Não foi possível entrar. Tente novamente." }, { status: 400, headers });
  }
  try {
    const result = await loginPassword(input);
    return Response.json(result, { headers });
  }
  catch (error) {
    console.error(JSON.stringify({
      event: "authentication.login.failed",
      ...operationalContext(),
      outcome: "failed",
      failureCategory: failureCategory(error),
      route: "/api/autenticacao/entrar",
      statusClass: "5xx",
      operationId,
    }));
    return Response.json({ success: false, error: "Não foi possível entrar. Tente novamente." }, {
      status: 503,
      headers: { ...headers, "x-auth-error-reported": "1" },
    });
  }
}
