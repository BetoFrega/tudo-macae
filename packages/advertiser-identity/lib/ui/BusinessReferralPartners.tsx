import { businessCanonicalPath } from "../../businessPresentation";
import type { BusinessReferralPartners as Partners } from "../../businessReferral";
import type { IdentityLink } from "./rendering";

const partnerLinkClassName = `
  inline-flex min-h-11 items-center font-medium text-primary underline
  underline-offset-4
`;

export function BusinessReferralPartners({ partners, Link }: { partners: Partners; Link: IdentityLink }) {
  const { referrer, referred } = partners;
  if (!referrer && referred.length === 0) return null;
  return (
    <section
      aria-labelledby="business-partners-title"
      className="mt-8 border-t border-border pt-6"
    >
      <h2 id="business-partners-title" className="text-lg font-semibold">Parceiros</h2>
      {referrer && (
        <p className="mt-2 flex flex-wrap items-center gap-x-1 text-sm">
          Indicado por
          <Link href={businessCanonicalPath(referrer)} className={partnerLinkClassName}>{referrer.title}</Link>
        </p>
      )}
      {referred.length > 0 && (
        <div className="mt-2 text-sm">
          <p id="business-partners-referred">Indicou</p>
          <ul
            aria-labelledby="business-partners-referred"
            className="flex flex-wrap gap-x-4"
          >
            {referred.map(partner => (
              <li key={partner.id}>
                <Link href={businessCanonicalPath(partner)} className={partnerLinkClassName}>{partner.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
