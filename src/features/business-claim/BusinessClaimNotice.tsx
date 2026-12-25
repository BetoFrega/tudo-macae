import { Suspense } from "react";
import { BusinessAdministrationStatus, BusinessClaimInvite } from "@tudomacae/advertiser-identity/presentation";
import { IdentityAppLink } from "@/integrations/advertiser-identity/rendering";
import { AccountClaimInvite } from "./AccountClaimInvite";

/** Who maintains the page and, while it is claimable, the way to take it. The account's own request never holds the page. */
export function BusinessClaimNotice({ business, entryPath }: { business: { id: string; title: string; isClaimable?: boolean | undefined }; entryPath: string }) {
  const claimable = business.isClaimable === true;
  return (
    <>
      <div className="mt-4">
        <BusinessAdministrationStatus isClaimable={claimable} />
      </div>
      {claimable && (
        <Suspense fallback={<BusinessClaimInvite href={entryPath} Link={IdentityAppLink} />}>
          <AccountClaimInvite business={business} entryPath={entryPath} />
        </Suspense>
      )}
    </>
  );
}
