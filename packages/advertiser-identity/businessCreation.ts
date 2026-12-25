export type BusinessCreationSurface = "home" | "catalog" | "navigation" | "account" | "referral";

/** Limit of the registration form's name field. */
export const businessNameMaxLength = 100;

export const businessCreationPath = "/minha-conta/perfis/novo?origem=catalogo";

export function businessCreationSurface(value: unknown): BusinessCreationSurface {
  return value === "home" || value === "navigation" || value === "account" || value === "referral" ? value : "catalog";
}

/** Analytics drops `nome` from every URL it reports, so the typed name stays private. */
export function businessCreationDestination(surface: BusinessCreationSurface, name?: string) {
  const path = surface === "catalog" ? businessCreationPath : `${businessCreationPath}&entrada=${surface}`;
  return name ? `${path}&nome=${encodeURIComponent(name)}` : path;
}

export function businessCreationName(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, businessNameMaxLength) : "";
}

/** Where a visitor sees the page before creating an account. */
export function businessPagePreviewPath(surface: BusinessCreationSurface) {
  return `/crie-sua-pagina?entrada=${surface}`;
}

/** Where a signed-in person publishes the draft chosen in the preview. */
export function businessPagePreviewPublicationPath(surface: BusinessCreationSurface, draftId: string) {
  return `/crie-sua-pagina/publicar?entrada=${surface}&rascunho=${encodeURIComponent(draftId)}`;
}
