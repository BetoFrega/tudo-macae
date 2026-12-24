import { accountStatusHeaders, reportAccountStatusFailure } from "@/features/authentication/accountStatusHttp";
import { getCurrentUser } from "@/features/authentication/actions/getCurrentUser";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

/** The signed-in account's own request, read again while it waits for the WhatsApp message. */
export async function GET(_request: Request, { params }: { params: Promise<{ businessId: string }> }) {
  const requestId = crypto.randomUUID();
  const headers = accountStatusHeaders(requestId);
  const { businessId } = await params;
  try {
    if (!await getCurrentUser()) return Response.json(null, { status: 401, headers });
    return Response.json(await businessClaims.readWhatsapp(businessId), { headers });
  }
  catch (error) {
    reportAccountStatusFailure("business_claim.whatsapp.read_failed", "/api/negocios/[businessId]/pedido-whatsapp", requestId, error);
    return Response.json({ error: "Não foi possível consultar o pedido." }, { status: 503, headers });
  }
}
