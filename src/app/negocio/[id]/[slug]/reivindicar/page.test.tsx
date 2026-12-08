// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import BusinessClaimPage from "./page";

const state = vi.hoisted(() => ({
  released: true, claimable: true, contestOpen: false, owner: false,
  user: { uid: "owner", emailVerified: true } as { uid: string; emailVerified: boolean } | null,
  claim: null as null | { status: "pending" | "rejected"; submittedAt: number; reason?: string },
}));

vi.mock("next/server", async importOriginal => ({
  ...await importOriginal<typeof import("next/server")>(),
  connection: async () => {},
}));
vi.mock("next/navigation", async importOriginal => ({
  ...await importOriginal<typeof import("next/navigation")>(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  permanentRedirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", () => ({
  businessClaimVisible: async () => state.released,
  businessClaimPhotoVisible: async () => false,
}));
vi.mock("@/packages/classifieds-api", () => ({
  getBusinessUseCase: async ({ id }: { id: string }) => ({
    id, title: "Café com Arte", ...(state.claimable ? { isClaimable: true } : {}),
  }),
}));

vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => state.user }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { readOwn: async () => ({ claimable: state.claimable, contestable: state.contestOpen, owner: state.owner, claim: state.claim }) } }));
vi.mock("@/features/business-claim/BusinessContestLink", () => ({ businessContestOpen: async () => state.contestOpen }));
vi.mock("@/features/business-claim/BusinessClaimForm", () => ({ BusinessClaimForm: () => <form aria-label="Pedido para assumir" /> }));
vi.mock("@/features/business-claim/BusinessClaimSignIn", () => ({ BusinessClaimSignIn: () => <button type="button">Entrar para pedir</button> }));

beforeEach(() => {
  state.released = true;
  state.claimable = true;
  state.contestOpen = false;
  state.owner = false;
  state.user = { uid: "owner", emailVerified: true };
  state.claim = null;
});

const page = (slug = "cafe-com-arte") => BusinessClaimPage({
  params: Promise.resolve({ id: "business-id", slug }),
  searchParams: Promise.resolve({}),
});

const claimRequest = async () => render(await page());

test("a released claim explains the review and offers a signed-in owner the request form", async () => {
  await claimRequest();

  expect(screen.getByRole("heading", { level: 1, name: "Assumir a página de Café com Arte" })).toBeVisible();
  expect(screen.getByText("Envie o CNPJ do negócio.")).toBeVisible();
  expect(screen.getByRole("form", { name: "Pedido para assumir" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Voltar para Café com Arte" })).toHaveAttribute("href", "/negocio/business-id/cafe-com-arte");
});

test("a visitor is asked to sign in before requesting", async () => {
  state.user = null;
  await claimRequest();

  expect(screen.getByRole("button", { name: "Entrar para pedir" })).toBeVisible();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

test("an account without a confirmed e-mail is told the link returns to this claim, and can ask for it again", async () => {
  state.user = { uid: "owner", emailVerified: false };
  await claimRequest();

  expect(screen.getByText(/o link que enviamos traz você de volta a este pedido/u)).toBeVisible();
  expect(screen.getByRole("link", { name: "Enviar um novo link ou corrigir o e-mail" })).toHaveAttribute("href", "/minha-conta/verificar-email?claim=business-id");
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

test("a pending request shows when it entered review instead of a new form", async () => {
  state.claim = { status: "pending", submittedAt: Date.UTC(2026, 10, 6, 15) };
  await claimRequest();

  expect(screen.getByRole("status")).toHaveTextContent("Seu pedido está em análise desde 06/11/2026.");
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

test("a rejected request shows its reason and allows a new one", async () => {
  state.claim = { status: "rejected", submittedAt: 1, reason: "O CNPJ é de outra empresa." };
  await claimRequest();

  expect(screen.getByText("O CNPJ é de outra empresa.")).toBeVisible();
  expect(screen.getByRole("form", { name: "Pedido para assumir" })).toBeInTheDocument();
});

test("an unreleased claim does not exist for visitors", async () => {
  state.released = false;
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a business administered by its owner cannot be claimed", async () => {
  state.claimable = false;
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
});

test("a released contest of a transferred business explains that only a call to the earlier phone moves the page", async () => {
  state.claimable = false;
  state.contestOpen = true;
  await claimRequest();

  expect(screen.getByRole("heading", { level: 1, name: "Contestar a página de Café com Arte" })).toBeDefined();
  expect(screen.getByText(/quem a administra hoje recebe um aviso por e-mail/u)).toBeDefined();
  expect(screen.getByText(/telefone que o negócio publicava antes de a página ser assumida/u)).toBeDefined();
  expect(screen.getByRole("form", { name: "Pedido para assumir" })).toBeDefined();
});

test("the current owner is told the page is already theirs instead of a contest form", async () => {
  state.claimable = false;
  state.contestOpen = true;
  state.owner = true;
  await claimRequest();

  expect(screen.getByRole("status").textContent).toBe("Esta página já é administrada pela sua conta.");
  expect(screen.queryByRole("form")).toBeNull();
});

test("a stale slug moves to the canonical claim page", async () => {
  await expect(page("titulo-anterior")).rejects.toThrow("NEXT_REDIRECT /negocio/business-id/cafe-com-arte/reivindicar");
});
