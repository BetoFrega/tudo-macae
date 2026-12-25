import type { BusinessClaimFieldErrors } from "@tudomacae/advertiser-identity/businessClaim";

export type BusinessClaimFormState =
  | { status: "idle" }
  /** `request` is null when this form met a request another submission had opened, whose draft is not the one kept here. */
  | { status: "submitted"; request: number | null }
  | { status: "error"; message: string; fieldErrors: BusinessClaimFieldErrors };

export type BusinessClaimReviewState =
  | { status: "idle" }
  | { status: "reviewed"; outcome: "approved" | "rejected" }
  | { status: "error"; message: string; fieldErrors: BusinessClaimFieldErrors };
