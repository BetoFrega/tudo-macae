import { z } from "zod";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { parseStored } from "./classifiedsSupport";
import { sha256 } from "../sha256";

const invitationNamespace = "business_invitations";
const tokenNamespace = "business_invitation_tokens";
const suppressionNamespace = "email_suppressions";
const tokenSchema = z.object({ businessId: z.string().min(1) });
const invitationSchema = z.object({ email: z.email() });

/** Suppressions are keyed by a digest, so the unsubscribe list holds no readable address. */
function suppressionId(email: string) {
  return sha256(email.trim().toLowerCase());
}

/**
 * Suppresses the address an invitation was sent to; false for an unknown token. No code sends
 * invitations, but the e-mails already delivered link here (docs/agents/business-invitations.md),
 * so their invitation and token records must stay.
 */
export async function unsubscribeFromBusinessInvitations(persistence: ClassifiedsPersistence, token: string, at: number): Promise<boolean> {
  const tokenRecord = await persistence.read("operation", token, tokenNamespace);
  if (!tokenRecord) return false;
  const { businessId } = parseStored(tokenSchema, tokenRecord.body);
  const invitation = await persistence.read("operation", businessId, invitationNamespace);
  if (!invitation) return false;
  const id = suppressionId(parseStored(invitationSchema, invitation.body).email);
  await persistence.transact(null, async (tx) => {
    if (await tx.read("operation", id, suppressionNamespace)) return null;
    tx.put({ kind: "operation", namespace: suppressionNamespace, id, body: asBody({ suppressedAt: at, source: "business_invitation" }) });
    return null;
  });
  return true;
}
