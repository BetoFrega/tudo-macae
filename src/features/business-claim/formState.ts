import type { BusinessClaimFieldErrors } from "@tudomacae/advertiser-identity/businessClaim";

export type BusinessClaimFormState =
  | { status: "idle" }
  /** `request` is null when this form met a request another submission had opened, whose draft is not the one kept here. */
  | { status: "submitted"; request: number | null }
  /** `uncertain` when the answer was lost and the request may have been opened. */
  | { status: "error"; message: string; fieldErrors: BusinessClaimFieldErrors; uncertain?: true };

export type BusinessClaimReviewState =
  | { status: "idle" }
  | { status: "reviewed"; outcome: "approved" | "rejected" }
  | { status: "error"; message: string; fieldErrors: BusinessClaimFieldErrors };
