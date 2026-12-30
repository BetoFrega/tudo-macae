import type { BusinessTypeDecision } from "./businessTypeRequest";

/** What a model answers about a requested type. Probabilities go from 0 to 1. */
export interface BusinessTypeJudgment {
  /** The listed type closest to the request. */
  closest: { categoryId: string; subcategoryId: string; probability: number };
  /** The request is the same activity as `closest`. */
  sameActivity: number;
  forbidden: number;
  /** The request names a flavour, brand, model, year, neighbourhood or person. */
  specific: number;
  /** The request praises, offends, identifies, advertises or names no activity. */
  badName: number;
  /** The category a new type would enter, when one fits. */
  categoryId?: string;
}

/**
 * Cut-offs measured with `@cf/cloudflare/clef-flash` on 48 invented requests (30/12/2026). Another model
 * or other questions need their own measurement. In that run one of 12 repeated types was created again.
 */
const cutoff = { forbidden: 0.5, badName: 0.4, specific: 0.5, closest: 0.6, same: 0.5, different: 0.2 };

/** `undefined` leaves the request waiting for an administrator; `"forbidden"` also asks one to look at the page. */
export function decideBusinessTypeAutomatically(text: string, judgment: BusinessTypeJudgment): BusinessTypeDecision | "forbidden" | undefined {
  const { closest: { probability, ...area }, sameActivity, forbidden, specific, badName, categoryId } = judgment;
  if (forbidden >= cutoff.forbidden) return "forbidden";
  if (badName >= cutoff.badName) return undefined;
  const near = probability >= cutoff.closest;
  // A request only one business would use takes the broader type, and its word is not kept.
  if (specific >= cutoff.specific) return near ? { kind: "existing", ...area, keepName: false } : undefined;
  if (near) return sameActivity >= cutoff.same ? { kind: "existing", ...area, keepName: true } : undefined;
  if (sameActivity >= cutoff.different || !categoryId) return undefined;
  return { kind: "create", categoryId, name: text };
}
