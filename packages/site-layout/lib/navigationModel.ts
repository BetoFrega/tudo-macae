export interface NavigationCategory {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
}

export interface EditorialNavigationProps {
  categories: NavigationCategory[];
}

type NavigationArea = "business" | "classifieds" | "general";

export function navigationSectionForPathname(pathname: string): NavigationArea {
  if (/^\/(?:negocio|negocios)(?:\/|$)/u.test(pathname)) return "business";
  if (/^\/(?:anuncio|anunciante|categoria|publicar)(?:\/|$)/u.test(pathname)) return "classifieds";
  return "general";
}

export function activeCategories(categories: NavigationCategory[]) {
  return categories.filter(category => category.isActive);
}
