import { useFormContext } from "react-hook-form";
import { presentAdText } from "@tudomacae/ads/adText";
import { Button } from "@tudomacae/react-primitives/button";
import type { BusinessPublicData } from "../../business";
import { businessClaimPath } from "../../businessPresentation";
import { formatPhoneNumber } from "../../phonePresentation";
import type { ActivityAreaCategory } from "./ActivityAreaSelector";
import type { FormValues } from "./advertiserProfileFormValues";
import { useProfileCommands } from "./context";
import type { useExistingBusinessCheck } from "./useExistingBusinessCheck";

const heading = "Este negócio já tem página aqui?";

function activityName(business: BusinessPublicData, categories: ActivityAreaCategory[]) {
  return categories.flatMap(category => category.subcategories
    .filter(subcategory => business.activityAreas.some(area => area.categoryId === category.id && area.subcategoryId === subcategory.id))
    .map(subcategory => subcategory.name)).join(", ");
}

function ExistingBusiness({ business, categories, onClaim }: { business: BusinessPublicData; categories: ActivityAreaCategory[]; onClaim(): void }) {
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
      <Button type="button" wrap className="min-h-11 w-full" aria-label={`É o meu, quero assumir: ${business.title}`} onClick={onClaim}>
        É o meu, quero assumir
      </Button>
    </li>
  );
}

export function ExistingBusinessNotice({ check, categories }: { check: ReturnType<typeof useExistingBusinessCheck>; categories: ActivityAreaCategory[] }) {
  const { businesses, answerRequired, noticeRef } = check;
  const { navigation } = useProfileCommands();
  const { setFocus } = useFormContext<FormValues>();
  const found = businesses.length > 0;

  function claim(business: BusinessPublicData) {
    check.claim(business);
    navigation.push(businessClaimPath(business));
  }

  function decline() {
    // Focus leaves with the warning: a person stopped at creation goes back to it, anyone else to the next field.
    const createButton = noticeRef.current?.closest("form")?.querySelector<HTMLButtonElement>("button[type=submit]:enabled");
    if (answerRequired && createButton) createButton.focus();
    else setFocus("description");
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
          className="scroll-mt-24 space-y-3 rounded-md bg-muted p-3 text-sm"
        >
          {answerRequired && (
            <p
              id="existing-business-required"
              className="font-medium text-destructive"
            >
              Antes de criar, diga se a página que já existe é a sua.
            </p>
          )}
          <h2 id="existing-business-title" className="text-base font-semibold">{heading}</h2>
          <p>O catálogo já tem páginas feitas com informações públicas. O nome pode estar um pouco diferente: confira o telefone.</p>
          <ul className="space-y-3">
            {businesses.map(business => (
              <ExistingBusiness key={business.id} business={business} categories={categories} onClaim={() => claim(business)} />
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
