// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import ClaimedBusinessPage from "./page";

const own = vi.hoisted(() => ({ value: { owner: true, claim: { status: "approved", submittedAt: 7 } } as { owner: boolean; claim: { status: string; submittedAt: number } | null } }));
const owned = vi.hoisted(() => ({ value: { id: "business", title: "Café com Arte" } as { id: string; title: string } | null }));
vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("next/navigation", async importOriginal => ({ ...await importOriginal<typeof import("next/navigation")>(), notFound: () => {
  throw new Error("NEXT_NOT_FOUND");
} }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: async () => owned.value }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { readOwn: async () => own.value } }));

const page = () => ClaimedBusinessPage({ params: Promise.resolve({ businessId: "business" }), searchParams: Promise.resolve({}) });

test("the new owner is invited to publish the first Ad and check the Business", async () => {
  render(await page());

  expect(screen.getByRole("heading", { level: 1, name: "Agora você administra Café com Arte" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Publicar o primeiro anúncio" })).toHaveAttribute("href", "/publicar");
  expect(screen.getByRole("link", { name: "Conferir as informações" })).toHaveAttribute("href", "/minha-conta/perfis/business/editar");
  expect(screen.getByRole("link", { name: "Ver a página pública" })).toHaveAttribute("href", "/negocio/business/cafe-com-arte");
});

test("a draft kept in this browser comes before the other steps and takes the main button", async () => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ request: 7, description: "Cafés" }));
  render(await page());

  expect(screen.getByText("O que você escreveu antes do pedido está guardado. Ainda não está na página.")).toBeVisible();
  expect(screen.getAllByRole("link")[0]).toHaveAccessibleName("Revisar e publicar o que escrevi");
  window.localStorage.clear();
});

test.each([
  ["without a claim", null],
  ["with a rejected claim", { status: "rejected", submittedAt: 7 }],
  ["approved by another request", { status: "approved", submittedAt: 8 }],
])("an owner %s is not offered the draft of this browser", async (_, claim) => {
  own.value = { owner: true, claim };
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ request: 7, description: "Cafés" }));
  render(await page());

  expect(screen.getByRole("link", { name: "Conferir as informações" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Revisar e publicar o que escrevi" })).not.toBeInTheDocument();
  window.localStorage.clear();
});

test("someone who does not own the Business cannot open its welcome", async () => {
  owned.value = null;
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
});
