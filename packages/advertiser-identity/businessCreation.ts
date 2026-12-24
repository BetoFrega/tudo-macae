export type BusinessCreationSurface = "home" | "catalog" | "navigation" | "account" | "referral";

export const businessCreationPath = "/minha-conta/perfis/novo?origem=catalogo";

export function businessCreationSurface(value: unknown): BusinessCreationSurface {
  return value === "home" || value === "navigation" || value === "account" || value === "referral" ? value : "catalog";
}

export function businessCreationDestination(surface: BusinessCreationSurface) {
  return surface === "catalog" ? businessCreationPath : `${businessCreationPath}&entrada=${surface}`;
}

/** Where a visitor sees the page before creating an account. */
export function businessPagePreviewPath(surface: BusinessCreationSurface) {
  return `/crie-sua-pagina?entrada=${surface}`;
}

/** Where a signed-in person publishes the page from the preview. */
export function businessPagePreviewPublicationPath(surface: BusinessCreationSurface) {
  return `/crie-sua-pagina/publicar?entrada=${surface}`;
}
