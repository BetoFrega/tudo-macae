import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import type { BusinessClaimFieldErrors } from "@tudomacae/advertiser-identity/businessClaim";

export type BusinessClaimFormState =
  | { status: "idle" }
  /** `opened` is false when this form met a request another submission had opened, whose draft is not the one kept here. */
  | { status: "submitted"; opened: boolean }
  /** `uncertain` when the answer was lost and the request may have been opened. */
  | { status: "error"; message: string; fieldErrors: BusinessClaimFieldErrors; uncertain?: true };

export type BusinessClaimReviewState =
  | { status: "idle" }
  | { status: "reviewed"; outcome: "approved" | "rejected" }
  | { status: "error"; message: string; fieldErrors: BusinessClaimFieldErrors };

export type WhatsappClaimStart =
  /** `null` when the site no longer offers the path. */
  | { status: "answered"; claim: OfferedWhatsappClaim }
  /** The page accepts no request, by any proof; `owner` when it already belongs to this account. */
  | { status: "closed"; owner: boolean }
  /** Nobody, or an account other than the page's, is signed in; nothing was opened. */
  | { status: "other_session" }
  | { status: "error"; message: string };
