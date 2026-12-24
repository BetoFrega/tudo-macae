// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import BusinessClaimPage from "./page";

const state = vi.hoisted(() => ({
  claimable: true, contestOpen: false, owner: false, whatsappReleased: false, contacts: [{ number: "22999990000", isWhatsapp: true }],
  whatsapp: null as unknown,
  ownFailure: null as Error | null,
  configured: true as boolean | Error,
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
  useRouter: () => ({ refresh: () => {} }),
  permanentRedirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", () => ({
  businessClaimPhotoVisible: async () => false,
  businessClaimWhatsappVisible: async () => state.whatsappReleased,
}));
vi.mock("@/packages/classifieds-api", () => ({
  getBusinessUseCase: async ({ id }: { id: string }) => ({
    id, title: "Café com Arte", contacts: state.contacts, ...(state.claimable ? { isClaimable: true } : {}),
  }),
}));

vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => state.user }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: { offersWhatsapp: async () => {
  if (state.configured instanceof Error) throw state.configured;
  return state.configured;
}, readOwn: async () => {
  if (state.ownFailure) throw state.ownFailure;
  return { claimable: state.claimable, contestable: state.contestOpen, owner: state.owner, claim: state.claim };
}, readWhatsapp: async () => {
  if (state.whatsapp instanceof Error) throw state.whatsapp;
  return state.whatsapp;
} } }));
vi.mock("@/features/business-claim/BusinessContestLink", () => ({ businessContestOpen: async () => state.contestOpen }));
vi.mock("@/features/business-claim/BusinessClaimForm", () => ({ BusinessClaimForm: () => <form aria-label="Pedido para assumir" /> }));
vi.mock("@/features/business-claim/actions", () => ({ startWhatsappClaim: vi.fn() }));
vi.mock("@/features/business-claim/BusinessClaimSignIn", () => ({ BusinessClaimSignIn: () => <button type="button">Criar conta ou entrar</button> }));

beforeEach(() => {
  state.claimable = true;
  state.contestOpen = false;
  state.owner = false;
  state.whatsappReleased = false;
  state.whatsapp = null;
  state.ownFailure = null;
  state.configured = true;
  state.user = { uid: "owner", emailVerified: true };
  state.claim = null;
});

const page = (slug = "cafe-com-arte") => BusinessClaimPage({
  params: Promise.resolve({ id: "business-id", slug }),
  searchParams: Promise.resolve({}),
});

const claimRequest = async () => render(await page());

test("the claim page explains the review and offers a signed-in owner the request form", async () => {
  await claimRequest();

  expect(screen.getByRole("heading", { level: 1, name: "Assumir a página de Café com Arte" })).toBeVisible();
  expect(screen.getByText("Envie o CNPJ do negócio.")).toBeVisible();
  expect(screen.getByRole("form", { name: "Pedido para assumir" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Voltar para Café com Arte" })).toHaveAttribute("href", "/negocio/business-id/cafe-com-arte");
});

test("a visitor is asked to sign in before requesting", async () => {
  state.user = null;
  await claimRequest();

  expect(screen.getByRole("button", { name: "Criar conta ou entrar" })).toBeVisible();
  expect(screen.queryByRole("form")).not.toBeInTheDocument();
});

test("an account without a confirmed e-mail is told to confirm and come back, and can ask for a claim link", async () => {
  state.user = { uid: "owner", emailVerified: false };
  await claimRequest();

  expect(screen.getByText(/volte a esta página para enviar o pedido/u)).toBeVisible();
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

test("a business administered by its owner cannot be claimed", async () => {
  state.claimable = false;
  state.ownFailure = new Error("unavailable");
  await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
  await expect(page("titulo-anterior")).rejects.toThrow("NEXT_NOT_FOUND");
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

describe("with the WhatsApp path released", () => {
  beforeEach(() => {
    state.whatsappReleased = true;
    state.whatsapp = { owner: false, claimable: true, numbers: ["22999990000"], receiver: "552231880088", request: null };
  });

  test("the owner is offered the published WhatsApp first, with the reviewed proof as the alternative", async () => {
    await claimRequest();

    expect(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" })).toBeVisible();
    expect(screen.getByText("(22) 99999-0000")).toBeVisible();
    expect(screen.getByText("Não uso esse WhatsApp: enviar outra prova")).toBeVisible();
  });

  test.each([["is", true, 1], ["is not", false, 0], ["may not be", new Error("unavailable"), 0]])("a visitor hears of the message only when the site %s ready to receive it", async (_case, configured, shown) => {
    state.user = null;
    state.configured = configured;
    await claimRequest();

    expect(screen.queryAllByText(/a mensagem pronta que vamos mostrar/u)).toHaveLength(shown);
  });

  test("a failed read keeps the reviewed request", async () => {
    state.whatsapp = new Error("unavailable");
    await claimRequest();

    expect(screen.queryByRole("button", { name: "Confirmar pelo WhatsApp" })).not.toBeInTheDocument();
    expect(screen.queryByText(/a mensagem pronta que vamos mostrar/u)).not.toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Pedido para assumir" })).toBeVisible();
  });

  test("a request under review says that editing still waits and how to come back", async () => {
    state.claim = { status: "pending", submittedAt: Date.UTC(2026, 10, 6, 15) };
    await claimRequest();

    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Seu pedido está em análise desde 06/11/2026. Vamos avisar no e-mail da sua conta. Até a decisão, você ainda não pode editar a página. Para voltar a este pedido, use “Acompanhar pedido”, na página do negócio.");
    expect(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" })).toBeVisible();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  test.each([
    ["no WhatsApp", { numbers: [] }],
    ["a conflict", { request: { status: "suspended", reason: "competing_claim" } }],
  ])("a request under review stands alone on a page with %s", async (_case, change) => {
    state.claim = { status: "pending", submittedAt: 1 };
    state.whatsapp = { ...state.whatsapp as object, ...change };
    await claimRequest();

    expect(screen.getByRole("status")).toHaveTextContent("Seu pedido está em análise");
    expect(screen.queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    expect(screen.queryByText(/a mensagem pronta que vamos mostrar/u)).not.toBeInTheDocument();
  });

  test("reloading after the transfer shows the page as taken to its new owner only", async () => {
    state.claimable = false;
    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");

    state.owner = true;
    await claimRequest();
    expect(screen.getByRole("heading", { level: 1, name: "Página assumida" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Editar a página" })).toHaveAttribute("href", "/minha-conta/perfis/business-id/editar");
  });
});
