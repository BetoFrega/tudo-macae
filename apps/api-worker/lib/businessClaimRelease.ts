import { flagReleased, type FlagshipBinding } from "./flagRelease";

/** Photos as proof. */
export const businessClaimPhotosReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim-photo");

/** Contesting a Business a claim already transferred. */
export const businessClaimContestsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim-contest");

/** Taking a page with a message from its published WhatsApp. */
export const businessClaimWhatsappFlag = "business-claim-whatsapp";

export const businessInvitationsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-invitation-email");

/** The single reminder after a delivered invitation offers photo proof to owners without a CNPJ, so it also needs photos released. */
export async function businessInvitationRemindersReleased(flags: FlagshipBinding | undefined): Promise<boolean> {
  return await businessClaimPhotosReleased(flags) && await flagReleased(flags, "business-invitation-reminder-email");
}
