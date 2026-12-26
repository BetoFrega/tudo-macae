import { flagReleased, type FlagshipBinding } from "./flagRelease";

/** Photos as proof. */
export const businessClaimPhotosReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim-photo");

/** Contesting a Business a claim already transferred. */
export const businessClaimContestsReleased = (flags: FlagshipBinding | undefined) => flagReleased(flags, "business-claim-contest");

/** Taking a page with a message from its published WhatsApp. */
export const businessClaimWhatsappFlag = "business-claim-whatsapp";
