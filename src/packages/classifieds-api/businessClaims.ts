import type { createBusinessClaims } from "@tudomacae/advertiser-identity/businessClaim";
import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { route } from "./route";

type Claims = ReturnType<typeof createBusinessClaims>;
/** Photos travel to the Worker as base64; it decodes and checks them. */
type Submission = Omit<Parameters<Claims["submit"]>[0], "actor" | "photos"> & { operationId: string; photos?: string[] };
type PhotoReference = Omit<Parameters<Claims["readPhoto"]>[0], "actor">;
type Review = Omit<Parameters<Claims["review"]>[0], "actor">;

/** The Worker resolves the actor from the session; callers never name it. */
export const businessClaims = {
  readContestable: route<(businessId: string) => ReturnType<Claims["readContestable"]>>("claims.contestable", businessId => ({ businessId })),
  readOwn: route<(businessId: string) => ReturnType<Claims["readOwn"]>>("claims.own", businessId => ({ businessId })),
  submit: route<(input: Submission) => ReturnType<Claims["submit"]>>("claims.submit", input => input, true),
  /** Whether the site can receive a confirming message now, for a visitor whose account is not known. */
  offersWhatsapp: route<() => Promise<boolean>>("claims.whatsapp.offered", () => ({})),
  readWhatsapp: route<(businessId: string) => Promise<OfferedWhatsappClaim>>("claims.whatsapp", businessId => ({ businessId })),
  startWhatsapp: route<(businessId: string, operationId: string) => Promise<OfferedWhatsappClaim>>("claims.whatsapp.start", (businessId, operationId) => ({ businessId, operationId }), true),
  listPending: route<() => ReturnType<Claims["listPending"]>>("claims.pending", () => ({})),
  readPhoto: route<(reference: PhotoReference) => Promise<{ mimeType: string; base64: string } | null>>("claims.photo", reference => reference),
  review: route<(input: Review) => ReturnType<Claims["review"]>>("claims.review", input => input, true),
};
