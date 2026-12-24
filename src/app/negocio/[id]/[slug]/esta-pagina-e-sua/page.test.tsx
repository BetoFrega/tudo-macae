// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import BusinessClaimPreviewPage from "./page";

const state = vi.hoisted(() => ({ released: true, photos: true, business: null as object | null }));

vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  permanentRedirect: (url: string) => {
    throw new Error(`PERMANENT ${url}`);
  },
  redirect: (url: string) => {
    throw new Error(`TEMPORARY ${url}`);
  },
}));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", () => ({
  businessClaimPhotoVisible: async () => state.photos,
  businessClaimPreviewVisible: async () => state.released,
}));
vi.mock("@/packages/classifieds-api", () => ({ getBusinessUseCase: async () => state.business }));
vi.mock("@/features/categories/actions/getCategories", () => ({ getCategories: async () => [] }));

const claimable = { id: "business", title: "Café com Arte", activityAreas: [], contacts: [], isClaimable: true };
const page = (slug = "cafe-com-arte") => BusinessClaimPreviewPage({ params: Promise.resolve({ id: "business", slug }), searchParams: Promise.resolve({}) });

beforeEach(() => {
  Object.assign(state, { released: true, photos: true, business: claimable });
});

test.each([
  [true, "Você comprova que o negócio é seu com o CNPJ ou, se não tiver, com a foto de um documento seu que mostre o nome ou o telefone do negócio, junto com um bilhete escrito à mão."],
  [false, "Você comprova que o negócio é seu com o CNPJ."],
])("names only the proofs the claim accepts now (photos: %s)", async (photos, proof) => {
  state.photos = photos;
  render(await page());
  expect(screen.getByText(proof)).toBeVisible();
  expect(screen.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/politica-de-privacidade");
});

test("names the same responsible person and address as the Privacy Policy", async () => {
  render(await page());
  const responsible = screen.getByText(/^Quem responde pelo Tudo Macaé é/u).textContent.match(/Macaé é ([^.]+)\. Para/u)?.[1];
  const policy = readFileSync("src/content/privacy-policy.md", "utf8");
  expect(policy).toContain(`**Responsável:** ${responsible},`);
  expect(policy).toContain(`(${screen.getByRole("link", { name: "privacidade@tudomacae.com.br" }).getAttribute("href")})`);
});

test.each([
  ["owned", { ...claimable, isClaimable: undefined }],
  ["hidden or missing", null],
])("an %s page does not open the comparison", async (_case, business) => {
  state.business = business;
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
});

test("while the release is off, the address leads to the claim", async () => {
  state.released = false;
  await expect(page()).rejects.toThrow("TEMPORARY /negocio/business/cafe-com-arte/reivindicar");
});

test("a stale slug moves to the current address", async () => {
  await expect(page("antigo")).rejects.toThrow("PERMANENT /negocio/business/cafe-com-arte/esta-pagina-e-sua");
});
