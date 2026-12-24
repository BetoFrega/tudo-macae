"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { businessPointsStoreVisible } from "@/integrations/advertiser-identity/businessPointsStoreVisibility";
import { offersConsent } from "@/packages/classifieds-api/businessOfferNotices";

const change = z.object({ granted: z.boolean(), source: z.enum(["signup", "preferences"]) });

/**
 * The Worker takes the account from the session; signup calls this right after the account exists.
 * Only granting waits for the points store: a revocation goes through with it off, so a rollback never strands a consent.
 */
export async function changeOffersConsent(granted: boolean, source: "signup" | "preferences"): Promise<{ status: "saved"; granted: boolean } | { status: "error" }> {
  const parsed = change.safeParse({ granted, source });
  if (!parsed.success || (parsed.data.granted && !await businessPointsStoreVisible())) return { status: "error" };
  try {
    return { status: "saved", ...await offersConsent.change(parsed.data) };
  }
  catch {
    return { status: "error" };
  }
}

/** Revokes the consent the e-mail token names; an unknown token says so instead of pretending. */
export async function revokeOffersConsent(token: string) {
  let revoked: boolean;
  try {
    ({ revoked } = await offersConsent.revoke(token));
  }
  catch {
    redirect(`/ofertas/parar/${encodeURIComponent(token)}?resultado=indisponivel`);
  }
  redirect(`/ofertas/parar/${encodeURIComponent(token)}?resultado=${revoked ? "ok" : "desconhecido"}`);
}
