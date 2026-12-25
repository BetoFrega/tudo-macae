import { presentAdText } from "@tudomacae/ads/adText";
import { slugify } from "@tudomacae/text-normalization/slugify";
import type { BusinessReadinessGap } from "./business";

const gapLabels: Record<BusinessReadinessGap, string> = {
  identity: "identificação do responsável",
  name: "nome",
  contact: "contato",
  activityArea: "Área de atuação ativa",
};

export function businessMissingRequirements(missing: BusinessReadinessGap[]): string {
  return missing.map(gap => gapLabels[gap]).join(", ");
}

export function businessCanonicalPath(business: { id: string; title: string }) {
  return `/negocio/${business.id}/${slugify(business.title)}`;
}

export function businessClaimPath(business: { id: string; title: string }) {
  return `${businessCanonicalPath(business)}/reivindicar`;
}

/** What the owner sends on WhatsApp: the text, then the address of the page. */
export function businessShareMessage(business: { id: string; title: string }, origin: string) {
  return { text: `Conheça ${business.title} no Tudo Macaé: `, address: `${origin}${businessCanonicalPath(business)}` };
}

/** Where the owner of a claimable Business compares the page before asking for it. */
export function businessClaimPreviewPath(business: { id: string; title: string }) {
  return `${businessCanonicalPath(business)}/esta-pagina-e-sua`;
}

export function businessMetadataDescription(business: {
  title: string;
  description?: string;
}) {
  const supplied = presentAdText(business.description ?? "").trim().replace(/\s+/gu, " ");
  const description = supplied
    || `Encontre informações e contatos de ${business.title}, negócio de Macaé, no Tudo Macaé.`;
  if (description.length <= 160) return description;
  const shortened = description.slice(0, 157).replace(/\s+\S*$/u, "").trimEnd();
  return `${shortened}…`;
}

export interface ResolvedBusinessActivity {
  categoryId: string;
  subcategoryId: string;
  categoryName: string;
  subcategoryName: string;
  href: string;
}
