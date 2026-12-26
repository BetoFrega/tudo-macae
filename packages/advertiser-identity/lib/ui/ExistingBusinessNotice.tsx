import { presentAdText } from "@tudomacae/ads/adText";
import { Button } from "@tudomacae/react-primitives/button";
import type { BusinessPublicData } from "../../business";
import { formatPhoneNumber } from "../../phonePresentation";
import type { ActivityAreaCategory } from "./ActivityAreaSelector";
import type { useExistingBusinessCheck } from "./useExistingBusinessCheck";

const heading = "Este negócio já tem página aqui?";

function activityName(business: BusinessPublicData, categories: ActivityAreaCategory[]) {
  return categories.flatMap(category => category.subcategories
    .filter(subcategory => business.activityAreas.some(area => area.categoryId === category.id && area.subcategoryId === subcategory.id))
    .map(subcategory => subcategory.name)).join(", ");
}

function ExistingBusiness({ business, categories, claimLabel, onClaim }: { business: BusinessPublicData; categories: ActivityAreaCategory[]; claimLabel: string; onClaim(): void }) {
  const contacts = business.contacts ?? [];
  return (
    <li className="space-y-2 rounded-md border border-border bg-background p-3">
      <p className="font-semibold wrap-anywhere">{business.title}</p>
      {contacts.map(contact => (
        <p key={contact.number}>
          {contact.isWhatsapp ? "WhatsApp" : "Telefone"}
          {" "}
          {formatPhoneNumber(contact.number)}
        </p>
      ))}
      {business.description && (
        <p className="line-clamp-2 wrap-anywhere text-muted-foreground">
          {presentAdText(business.description)}
        </p>
      )}
      {(!business.description || !contacts.length) && (
        <p className="text-muted-foreground">
          {activityName(business, categories)}
        </p>
      )}
      <Button type="button" wrap className="min-h-11 w-full" aria-label={`${claimLabel}: ${business.title}`} onClick={onClaim}>
        {claimLabel}
      </Button>
    </li>
  );
}

interface ExistingBusinessNoticeProps {
  check: ReturnType<typeof useExistingBusinessCheck>;
  categories: ActivityAreaCategory[];
  claimLabel: string;
  /** What stops the person who did not answer the warning. */
  requiredText: string;
  /** Leads the owner to the page that exists. */
  openClaim(business: BusinessPublicData): void;
  /** Where focus goes when the person declines without having been stopped at the submit button. */
  focusNext(): void;
}

export function ExistingBusinessNotice({ check, categories, claimLabel, requiredText, openClaim, focusNext }: ExistingBusinessNoticeProps) {
  const { businesses, answerRequired, noticeRef } = check;
  const found = businesses.length > 0;

  function claim(business: BusinessPublicData) {
    check.claim(business);
    openClaim(business);
  }

  function decline() {
    // Focus leaves with the warning: a person stopped at creation goes back to it, anyone else to the next field.
    const submit = noticeRef.current?.closest("form")?.querySelector<HTMLButtonElement>("button[type=submit]");
    if (answerRequired && submit) submit.focus();
    else focusNext();
    check.decline();
  }

  return (
    <>
      {/* Stays mounted so that a screen reader announces the warning, and names the pages so that a change of pages is announced too. */}
      <p role="status" className="sr-only">{found && `${heading} Confira abaixo do nome: ${businesses.map(business => business.title).join(", ")}.`}</p>
      {found && (
        <section
          ref={noticeRef}
          tabIndex={-1}
          aria-labelledby="existing-business-title"
          aria-describedby={answerRequired ? "existing-business-required" : undefined}
          className="space-y-3 rounded-md bg-muted p-3 text-sm"
        >
          {answerRequired && (
            <p
              id="existing-business-required"
              className="font-medium text-destructive"
            >
              {requiredText}
            </p>
          )}
          <h2 id="existing-business-title" className="text-base font-semibold">{heading}</h2>
          <p>O catálogo já tem páginas feitas com informações públicas. O nome pode estar um pouco diferente: confira o telefone.</p>
          <ul className="space-y-3">
            {businesses.map(business => (
              <ExistingBusiness key={business.id} business={business} categories={categories} claimLabel={claimLabel} onClaim={() => claim(business)} />
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            wrap
            className="min-h-11 w-full"
            onClick={decline}
          >
            {businesses.length > 1 ? "Nenhum é o meu, continuar" : "Não é o meu, continuar"}
          </Button>
        </section>
      )}
    </>
  );
}
