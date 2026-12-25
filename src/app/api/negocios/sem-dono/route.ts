import type { NextRequest } from "next/server";
import { findClaimableBusinessesByNameUseCase } from "@/packages/classifieds-api";

/** Public pages without an owner whose name resembles `nome`, for the warning in the Business registration. */
export async function GET(request: NextRequest) {
  const name = request.nextUrl.searchParams.get("nome")?.trim();
  if (!name || name.length > 100) return Response.json({ error: "Informe um nome de até 100 caracteres." }, { status: 400 });
  return Response.json(await findClaimableBusinessesByNameUseCase({ name }), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
