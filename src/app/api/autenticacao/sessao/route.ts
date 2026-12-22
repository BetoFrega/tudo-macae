import { synchronizeSessionRequest } from "@/features/authentication/synchronizeSessionRequest";
import { hasEmptyBody, isSameOriginMutation } from "@/lib/sameOriginMutation";
import { operationalContext } from "@/lib/operationalContext";
import { failureCategory, resolveCorrelationId } from "@/lib/requestDiagnostics";

const headers = { "Cache-Control": "private, no-store", "Vary": "Cookie" };

function resolveOperationId(request: Request) {
  return resolveCorrelationId(request.headers.get("x-session-operation-id"));
}

async function synchronizeSession(operationId: string) {
  try {
    return Response.json(await synchronizeSessionRequest(), { headers });
  }
  catch (error) {
    console.error(JSON.stringify({
      event: "authentication.session.synchronize_failed",
      ...operationalContext(),
      outcome: "failed",
      failureCategory: failureCategory(error),
      route: "/api/autenticacao/sessao",
      statusClass: "5xx",
      operationId,
    }));
    return Response.json({ error: "Não foi possível sincronizar a sessão." }, {
      status: 503,
      headers: { ...headers, "x-session-error-reported": "1" },
    });
  }
}

export async function POST(request: Request) {
  const operationId = resolveOperationId(request);
  if (!isSameOriginMutation(request) || !(await hasEmptyBody(request))) {
    return Response.json({ error: "Não foi possível sincronizar a sessão." }, { status: 403, headers });
  }
  return synchronizeSession(operationId);
}

export async function GET(request: Request) {
  return synchronizeSession(resolveOperationId(request));
}
