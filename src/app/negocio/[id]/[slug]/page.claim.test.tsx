// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { BusinessContent } from "./page";

const state = vi.hoisted(() => ({ claimable: true, previewReleased: false }));

vi.mock("next/server", async importOriginal => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => {},
}));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", async importOriginal => ({
  ...await importOriginal<typeof import("@/integrations/advertiser-identity/businessClaimVisibility")>(),
  businessClaimPreviewVisible: async () => state.previewReleased,
}));
vi.mock("@/packages/classifieds-api", () => ({
  getBusinessUseCase: async ({ id }: { id: string }) => ({
    id, title: "Café com Arte", activityAreas: [], ...(state.claimable ? { isClaimable: true } : {}),
  }),
}));
vi.mock("@/packages/classifieds-api/offerings", () => ({ offeringCatalog: { readPublic: async () => null } }));
vi.mock("@/features/categories/actions/getCategories", () => ({ getCategories: async () => [] }));
vi.mock("@/features/ads/actions/listAdsByProfile", () => ({ listAdsByProfilePage: async () => ({ items: [] }) }));

beforeEach(() => {
  state.claimable = true;
  state.previewReleased = false;
});

async function renderBusiness() {
  render(await BusinessContent({
    params: Promise.resolve({ id: "business-id", slug: "cafe-com-arte" }),
    searchParams: Promise.resolve({}),
  }));
}

const invite = () => screen.queryByRole("link", { name: "Assumir esta página" });

test("a claimable business invites its owner to the claim page", async () => {
  await renderBusiness();

  expect(screen.getByText("É o dono deste negócio?", { exact: false })).toBeVisible();
  expect(invite()).toHaveAttribute("href", "/negocio/business-id/cafe-com-arte/reivindicar");
});

test("while its release is on, the invite opens the comparison before the claim", async () => {
  state.previewReleased = true;
  await renderBusiness();

  expect(invite()).toHaveAttribute("href", "/negocio/business-id/cafe-com-arte/esta-pagina-e-sua?origem=business_profile");
});

test("a business administered by its owner never offers the claim", async () => {
  state.claimable = false;
  await renderBusiness();

  expect(invite()).not.toBeInTheDocument();
});
