import type { CatalogFlagDecision } from "@tudomacae/advertiser-identity/offeringCatalog";
import { flagReleasedOrFailed, type FlagshipBinding } from "./flagRelease";

/** Releases the Offering Catalog for every Business at once; a failed evaluation is "unavailable", which search indexing retries. */
export function offeringCatalogFlag(flags: FlagshipBinding | undefined) {
  return async (): Promise<CatalogFlagDecision> => {
    try {
      return await flagReleasedOrFailed(flags, "business-offering-catalog") ? "enabled" : "disabled";
    }
    catch {
      return "unavailable";
    }
  };
}
