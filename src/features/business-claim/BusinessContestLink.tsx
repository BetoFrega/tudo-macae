import Link from "next/link";
import { businessClaimPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { businessClaimContestVisible, businessClaimVisible } from "@/integrations/advertiser-identity/businessClaimVisibility";
import { businessClaims } from "@/packages/classifieds-api/businessClaims";

/** Contesting is available only while both releases are on; a failed read hides the link rather than the page. */
export async function businessContestOpen(businessId: string) {
  const [claims, contests] = await Promise.all([businessClaimVisible(), businessClaimContestVisible()]);
  if (!claims || !contests) return false;
  return businessClaims.readContestable(businessId).then(result => result.contestable, () => false);
}

/** A quiet footer line on a Business a claim transferred, so a wrongly approved claim can be challenged. A claimable Business offers the claim instead. */
export async function BusinessContestLink({ business }: { business: { id: string; title: string; isClaimable?: boolean } }) {
  if (business.isClaimable === true || !await businessContestOpen(business.id)) return null;
  return (
    <p className="
      mt-10 border-t border-border pt-4 text-sm text-muted-foreground
    "
    >
      Este negócio é seu e outra pessoa administra esta página?
      {" "}
      <Link
        href={businessClaimPath(business)}
        className="font-medium text-foreground underline underline-offset-4"
      >
        Contestar
      </Link>
    </p>
  );
}
