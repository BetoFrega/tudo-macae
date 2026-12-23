import type { OfferNoticeQuote, OfferNoticeResult } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { route } from "./route";

/** The Worker takes the owner from the session and checks that the Ad and its Business are theirs. */
export const businessOfferNotices = {
  quote: route<(adId: string) => Promise<OfferNoticeQuote>>("offerNotices.quote", adId => ({ adId })),
  send: route<(input: { adId: string; idempotencyKey: string }) => Promise<OfferNoticeResult>>("offerNotices.send", input => input, true),
};

/** `revoke` needs no session: the token from the notice e-mail is the only credential. */
export const offersConsent = {
  mine: route<() => Promise<{ granted: boolean }>>("offersConsent.mine", () => null),
  change: route<(input: { granted: boolean; source: "signup" | "preferences" }) => Promise<{ granted: boolean }>>("offersConsent.change", input => input, true),
  revoke: route<(token: string) => Promise<{ revoked: boolean }>>("offersConsent.revoke", token => ({ token }), true),
};
