import type { CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import { flagReleasedOrFailed, type FlagshipBinding } from "./flagRelease";

/** Releases the Offering Catalog for every Business at once; a failed evaluation is "unavailable", which search indexing retries. */
export function offeringCatalogFlag(flags: FlagshipBinding | undefined) {
  return async (): Promise<CatalogFlagDecision> => {
    try {
      return await flagReleasedOrFailed(flags, "business-offering-catalog") ? "enabled" : "disabled";
    }
    catch (error) {
      console.warn(JSON.stringify({ severity: "WARNING", event: "feature_flag_evaluation_failed", flagKey: "business-offering-catalog", outcome: "closed", causeCode: error instanceof Error && typeof error.cause === "string" ? error.cause : "unknown" }));
      return "unavailable";
    }
  };
}
