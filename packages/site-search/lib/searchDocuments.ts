import { slugify } from "@tudomacae/text-normalization/slugify";
import type { SiteSearchResultType } from "./siteSearch";

/** One public page as the site's own index stores it. */
export interface SiteSearchDocument {
  /** Stable per entity, so reindexing replaces the document instead of adding another. */
  id: string;
  type: SiteSearchResultType;
  /** Site-relative canonical path, the same one `presentSiteSearchChunks` accepts. */
  path: string;
  title: string;
  description: string;
  /** Everything the keyword and vector indexes read. */
  text: string;
}

export interface SearchTaxonomyNode {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface SearchTaxonomy {
  categories: Array<SearchTaxonomyNode & { subcategories: SearchTaxonomyNode[] }>;
}

/** Public Business data, as `listAll` returns it: the caller already applied catalog eligibility. */
export interface SearchableBusiness {
  id: string;
  title: string;
  description?: string;
  activityAreas: Array<{ categoryId: string; subcategoryId: string }>;
  /** Visible items of a released offering catalog; what the Business sells is what visitors search for. */
  offerings?: Array<{ name: string; description: string }>;
}

/** An active public Ad: the caller already applied visibility. */
export interface SearchableAd {
  id: string;
  title: string;
  slug: string;
  text: string;
  categoryId: string;
  subcategoryId: string;
  /** Visible photos; their captions describe what the Ad shows. */
  images?: Array<{ title?: string | undefined; description?: string | undefined }>;
}

const staticPages: Array<{ path: string; title: string; description: string }> = [
  { path: "/", title: "Tudo Macaé", description: "Negócios e classificados em Macaé." },
  { path: "/negocios", title: "Negócios em Macaé", description: "Catálogo de negócios de Macaé por área de atuação." },
  { path: "/termos-e-condicoes", title: "Termos e condições", description: "Termos de uso do Tudo Macaé." },
  { path: "/politica-de-privacidade", title: "Política de privacidade", description: "Como o Tudo Macaé trata dados pessoais." },
];

function joinText(...parts: Array<string | undefined>) {
  return parts.map(part => part?.replace(/\s+/gu, " ").trim()).filter(Boolean).join("\n");
}

function activityLabels(taxonomy: SearchTaxonomy, areas: SearchableBusiness["activityAreas"]) {
  return areas.flatMap((area) => {
    const category = taxonomy.categories.find(candidate => candidate.id === area.categoryId);
    const subcategory = category?.subcategories.find(candidate => candidate.id === area.subcategoryId);
    return category && subcategory ? [`${category.name} › ${subcategory.name}`] : [];
  });
}

export function businessSearchDocument(business: SearchableBusiness, taxonomy: SearchTaxonomy): SiteSearchDocument {
  const description = business.description?.trim() ?? "";
  return {
    id: `business:${business.id}`,
    type: "business",
    path: `/negocio/${business.id}/${slugify(business.title)}`,
    title: business.title,
    description,
    text: joinText(business.title, description, ...activityLabels(taxonomy, business.activityAreas),
      ...(business.offerings ?? []).map(item => joinText(item.name, item.description).replace("\n", ": "))),
  };
}

export function adSearchDocument(ad: SearchableAd, taxonomy: SearchTaxonomy): SiteSearchDocument {
  return {
    id: `ad:${ad.id}`,
    type: "ad",
    path: `/anuncio/${encodeURIComponent(ad.id)}/${ad.slug}`,
    title: ad.title,
    description: ad.text.trim(),
    text: joinText(ad.title, ad.text, ...activityLabels(taxonomy, [ad]),
      ...(ad.images ?? []).map(image => joinText(image.title, image.description).replace("\n", ": "))),
  };
}

/**
 * Active Categories and active Subcategories of active Categories, as the sitemap lists them.
 * A Subcategory title "Padarias | Restaurantes" is what `presentSiteSearchChunks` shows as
 * "Restaurantes › Padarias".
 */
export function taxonomySearchDocuments(taxonomy: SearchTaxonomy): SiteSearchDocument[] {
  return taxonomy.categories.filter(category => category.isActive).flatMap((category) => {
    const categoryPath = `/categoria/${category.id}/${category.slug}`;
    const subcategories = category.subcategories.filter(subcategory => subcategory.isActive);
    return [
      {
        id: `category:${category.id}`,
        type: "category" as const,
        path: categoryPath,
        title: category.name,
        description: `${category.name} em Macaé.`,
        text: joinText(category.name, ...subcategories.map(subcategory => subcategory.name)),
      },
      ...subcategories.map(subcategory => ({
        id: `subcategory:${category.id}/${subcategory.id}`,
        type: "subcategory" as const,
        path: `${categoryPath}/${subcategory.id}/${subcategory.slug}`,
        title: `${subcategory.name} | ${category.name}`,
        description: `${subcategory.name} em Macaé, em ${category.name}.`,
        text: joinText(subcategory.name, category.name),
      })),
    ];
  });
}

export function staticPageSearchDocuments(): SiteSearchDocument[] {
  return staticPages.map(page => ({
    id: `page:${page.path}`,
    type: "page",
    path: page.path,
    title: page.title,
    description: page.description,
    text: joinText(page.title, page.description),
  }));
}

/** Every public page the site search presents, the full input of an index sync. */
export function siteSearchProjection(input: { taxonomy: SearchTaxonomy; businesses: SearchableBusiness[]; ads: SearchableAd[] }): SiteSearchDocument[] {
  return [
    ...staticPageSearchDocuments(),
    ...taxonomySearchDocuments(input.taxonomy),
    ...input.businesses.map(business => businessSearchDocument(business, input.taxonomy)),
    ...input.ads.map(ad => adSearchDocument(ad, input.taxonomy)),
  ];
}
