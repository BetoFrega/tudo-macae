// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import ClaimedBusinessPage from "./page";

const owned = vi.hoisted(() => ({ value: { id: "business", title: "Café com Arte" } as { id: string; title: string } | null }));
vi.mock("next/server", async importOriginal => ({ ...await importOriginal<typeof import("next/server")>(), connection: async () => {} }));
vi.mock("next/navigation", async importOriginal => ({ ...await importOriginal<typeof import("next/navigation")>(), notFound: () => {
  throw new Error("NEXT_NOT_FOUND");
} }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: async () => owned.value }));

const page = () => ClaimedBusinessPage({ params: Promise.resolve({ businessId: "business" }), searchParams: Promise.resolve({}) });

test("the new owner is invited to publish the first Ad and check the Business", async () => {
  render(await page());

  expect(screen.getByRole("heading", { level: 1, name: "Agora você administra Café com Arte" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Publicar o primeiro anúncio" })).toHaveAttribute("href", "/publicar");
  expect(screen.getByRole("link", { name: "Conferir as informações" })).toHaveAttribute("href", "/minha-conta/perfis/business/editar");
  expect(screen.getByRole("link", { name: "Ver a página pública" })).toHaveAttribute("href", "/negocio/business/cafe-com-arte");
});

const keepDraft = () => window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ request: 7, description: "Cafés" }));

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

test("a draft kept in this browser for the approved request comes first and takes the main button", async () => {
  keepDraft();
  vi.stubGlobal("fetch", async () => Response.json({ request: 7 }));
  render(await page());

  expect(await screen.findByText("O que você escreveu antes do pedido está guardado. Ainda não está na página.")).toBeVisible();
  expect(screen.getAllByRole("link")[0]).toHaveAccessibleName("Revisar e publicar o que escrevi");
});

test("the next steps do not wait for the answer about the draft", async () => {
  keepDraft();
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  render(await page());

  expect(screen.getByRole("link", { name: "Publicar o primeiro anúncio" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Revisar e publicar o que escrevi" })).not.toBeInTheDocument();
});

test("a draft of another request is not offered", async () => {
  keepDraft();
  vi.stubGlobal("fetch", async () => Response.json({ request: null }));
  render(await page());

  await waitFor(() => expect(screen.queryByText(/^Procurando/u)).not.toBeInTheDocument());
  expect(screen.queryByRole("link", { name: "Revisar e publicar o que escrevi" })).not.toBeInTheDocument();
});

test("someone who does not own the Business cannot open its welcome", async () => {
  owned.value = null;
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
});
