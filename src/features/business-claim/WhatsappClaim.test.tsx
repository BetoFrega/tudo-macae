// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ComponentProps } from "react";
import type { OfferedWhatsappClaim } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { WhatsappClaim } from "./WhatsappClaim";

const start = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => {
  const router = { refresh };
  return { useRouter: () => router };
});
vi.mock("./BusinessClaimSignIn", () => ({ BusinessClaimSignIn: ({ onSignedIn }: { onSignedIn: () => void }) => <button type="button" onClick={onSignedIn}>Entrar</button> }));
vi.mock("./actions", () => ({ startWhatsappClaim: start }));
const fetched = vi.fn();

type Claim = NonNullable<OfferedWhatsappClaim>;
const message = "Confirmo que a conta an***@example.test pode administrar a página \"Café\" no Tudo Macaé. Código: TM-0123456789abcdef-01234567";
const offered: Claim = { owner: false, claimable: true, numbers: ["22999990000"], receiver: "552231880088", request: null };
const waiting: Claim = { ...offered, request: { status: "waiting", message, expiresAt: Date.UTC(2026, 11, 24, 18, 30) } };
const taken: Claim = { ...offered, owner: true, claimable: false, numbers: [] };

const claimOf = (initial: Claim, props: Partial<ComponentProps<typeof WhatsappClaim>> = {}) => (
  <WhatsappClaim
    business={{ id: "cafe", title: "Café" }}
    accountId="ana"
    initial={initial}
    steps={{ whatsapp: <p>Envie do WhatsApp publicado</p>, review: <p>Envie o CNPJ</p> }}
    reviewForm={<form aria-label="Outra prova"><input aria-label="Seu nome" /></form>}
    {...props}
  />
);
const show = (initial: Claim) => render(claimOf(initial));
const answer = (claim: OfferedWhatsappClaim, accountId = "ana") => fetched.mockResolvedValue(new Response(JSON.stringify({ accountId, claim })));

beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  fetched.mockReset();
  start.mockReset();
  refresh.mockReset();
});

test("starting opens the exact message to our number and explains that opening the conversation is not enough", async () => {
  start.mockResolvedValue({ status: "answered", claim: waiting });
  show(offered);

  await userEvent.click(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" }));

  const heading = await screen.findByRole("heading", { name: "Envie a mensagem para confirmar" });
  await waitFor(() => expect(heading).toHaveFocus());
  const conversation = new URL(screen.getByRole<HTMLAnchorElement>("link", { name: "Abrir a conversa no WhatsApp" }).href);
  expect([conversation.origin, conversation.pathname, conversation.searchParams.get("text")]).toEqual(["https://wa.me", "/552231880088", message]);
  expect(screen.getByText("Abrir a conversa não basta: a mensagem precisa ser enviada.")).toBeVisible();
  expect(screen.getByText(/Este pedido vale até 24\/12\/2026/u)).toBeVisible();
  expect(screen.queryByText("Página assumida")).toBeNull();
});

test("a refused start explains why and keeps the other proof", async () => {
  start.mockResolvedValue({ status: "error", message: "Não foi possível começar agora. Tente novamente em alguns minutos." });
  show(offered);

  await userEvent.click(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível começar agora.");
  expect(screen.getByText("Não uso esse WhatsApp: enviar outra prova")).toBeVisible();
});

test.each([
  ["a page that closed", { status: "closed", owner: false }, "Esta página não pode mais ser assumida por aqui", false],
  ["a page this account already took", { status: "closed", owner: true }, "Página assumida", false],
  ["a path that closed", { status: "answered", claim: null }, "A confirmação pelo WhatsApp não está disponível agora", true],
])("%s before the start leaves only what still works", async (_case, result, title, reviewed) => {
  start.mockResolvedValue(result);
  render(claimOf(offered, { notice: <p>Seu pedido está em análise</p> }));
  await userEvent.click(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: title })).toHaveFocus());
  expect([!!screen.queryByText("Envie o CNPJ"), !!screen.queryByLabelText("Seu nome"), !!screen.queryByText("Seu pedido está em análise")]).toEqual([reviewed, reviewed, reviewed]);
});

test.each([
  ["another account", () => answer(offered, "bia"), "Retomando o seu pedido"],
  ["nobody", () => fetched.mockResolvedValue(new Response("null", { status: 401 })), "Você saiu da sua conta"],
])("a start refused because %s is signed in goes through the session recovery", async (_case, arrange, heading) => {
  arrange();
  start.mockResolvedValue({ status: "other_session" });
  show(offered);
  await userEvent.click(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" }));

  expect(await screen.findByRole("heading", { name: heading })).toBeVisible();
  expect(start).toHaveBeenCalledWith("cafe", "ana", expect.any(String));
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("coming back without sending keeps waiting, and the page is taken once the site records it", async () => {
  answer(waiting);
  show(waiting);

  await userEvent.click(screen.getByRole("button", { name: "Já enviei, verificar agora" }));
  expect(await screen.findByText("Ainda não recebemos uma mensagem que confirme o pedido.")).toBeVisible();
  expect(fetched).toHaveBeenLastCalledWith("/api/negocios/cafe/pedido-whatsapp", expect.objectContaining({ cache: "no-store" }));

  answer(taken);
  fireEvent(document, new Event("visibilitychange"));
  const heading = await screen.findByRole("heading", { name: "Página assumida" });
  await waitFor(() => expect(heading).toHaveFocus());
  expect(screen.getByRole("link", { name: "Editar a página" })).toHaveAttribute("href", "/minha-conta/perfis/cafe/editar");
});

test("the open page checks by itself and stops once there is nothing to wait for", async () => {
  vi.useFakeTimers();
  answer(taken);
  show(waiting);

  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(screen.getByRole("heading", { name: "Página assumida" })).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(fetched).toHaveBeenCalledTimes(1);
});

test("a check that fails says so and can be repeated", async () => {
  fetched.mockRejectedValueOnce(new Error("offline"));
  show(waiting);
  const check = screen.getByRole("button", { name: "Já enviei, verificar agora" });

  await userEvent.click(check);
  expect(await screen.findByText("Não foi possível verificar agora. Tente de novo em alguns instantes.")).toBeVisible();
  answer(taken);
  await userEvent.click(check);
  expect(await screen.findByRole("heading", { name: "Página assumida" })).toBeVisible();
});

test("a message from another number is explained while the request stays open", () => {
  show({ ...waiting, request: { ...waiting.request, problem: "other_number" } as Claim["request"] });

  expect(screen.getByRole("alert")).toHaveTextContent("A mensagem chegou de outro número.");
  expect(screen.getByRole("link", { name: "Abrir a conversa no WhatsApp" })).toBeVisible();
});

test.each<[string, Claim, string]>([
  ["a conflict", { ...offered, request: { status: "suspended", reason: "competing_claim" } }, "Não podemos liberar esta página só pelo WhatsApp."],
  ["a page without WhatsApp", { ...offered, numbers: [] }, "Esta página não publica um WhatsApp que possa confirmar o pedido."],
])("%s leaves only the review, with its form open", (_case, claim, reason) => {
  show(claim);

  expect(screen.getByText(reason, { exact: false })).toBeVisible();
  expect(screen.getByRole("form", { name: "Outra prova" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /WhatsApp/u })).toBeNull();
});

test("an expired request offers a new one", () => {
  show({ ...offered, request: { status: "expired" } });

  expect(screen.getByText(/O pedido pelo WhatsApp venceu sem confirmação/u)).toBeVisible();
  expect(screen.getByRole("button", { name: "Confirmar pelo WhatsApp" })).toBeVisible();
});

test.each<[string, OfferedWhatsappClaim, RegExp]>([
  ["expires", { ...offered, request: { status: "expired" } }, /venceu sem confirmação/u],
  ["is suspended", { ...offered, request: { status: "suspended", reason: "competing_claim" } }, /Este pedido precisa de conferência/u],
  ["stops being offered", null, /não está disponível agora/u],
])("what was typed in the other proof survives a request that %s, which is announced without moving focus", async (_case, next, announcement) => {
  show(waiting);
  await userEvent.click(screen.getByText("Não uso esse WhatsApp: enviar outra prova"));
  const name = screen.getByRole("textbox", { name: "Seu nome" });
  await userEvent.type(name, "Ana");

  answer(next);
  fireEvent(document, new Event("visibilitychange"));

  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(announcement));
  expect(name).toBeVisible();
  expect(name).toHaveValue("Ana");
  expect(name).toHaveFocus();
});

test("a path that stops being offered ends the wait and leaves the review", async () => {
  vi.useFakeTimers();
  answer(null);
  show(waiting);

  await act(() => vi.advanceTimersByTimeAsync(5_000));
  await act(() => vi.advanceTimersByTimeAsync(60_000));

  expect(fetched).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("heading", { name: "A confirmação pelo WhatsApp não está disponível agora" })).toHaveFocus();
  expect(screen.getByRole("form", { name: "Outra prova" })).toBeVisible();
  expect(screen.queryByText("Envie do WhatsApp publicado")).toBeNull();
  expect(screen.getByText("Envie o CNPJ")).toBeVisible();
});

test("a page that someone else took says so and asks for no proof", async () => {
  answer({ ...offered, claimable: false, numbers: [] });
  show(waiting);

  fireEvent(document, new Event("visibilitychange"));

  await waitFor(() => expect(screen.getByRole("heading", { name: "Esta página não pode mais ser assumida por aqui" })).toHaveFocus());
  expect(screen.queryByRole("form")).toBeNull();
});

test("a second tap waits for the check in progress", async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();
  fetched.mockReturnValue(promise);
  show(waiting);
  const check = screen.getByRole("button", { name: "Já enviei, verificar agora" });

  await userEvent.click(check);
  await userEvent.click(check);
  expect(fetched).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Verificando…")).toBeVisible();

  await act(async () => resolve(new Response(JSON.stringify({ accountId: "ana", claim: waiting }))));
  expect(screen.getByText("Ainda não recebemos uma mensagem que confirme o pedido.")).toBeVisible();
});

test("a path that closes while the focus is on the other proof's control moves it to the new heading", async () => {
  show(waiting);
  await userEvent.click(screen.getByText("Não uso esse WhatsApp: enviar outra prova"));
  screen.getByText("Não uso esse WhatsApp: enviar outra prova").focus();

  answer(null);
  fireEvent(document, new Event("visibilitychange"));

  await waitFor(() => expect(screen.getByRole("heading", { name: "A confirmação pelo WhatsApp não está disponível agora" })).toHaveFocus());
});

/** The other proof is half filled when the site answers that nobody is signed in. */
async function endSessionWhileTyping() {
  fetched.mockResolvedValue(new Response("null", { status: 401 }));
  show(waiting);
  await userEvent.click(screen.getByText("Não uso esse WhatsApp: enviar outra prova"));
  await userEvent.type(screen.getByRole("textbox", { name: "Seu nome" }), "Ana");
  fireEvent(document, new Event("visibilitychange"));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Você saiu da sua conta" })).toHaveFocus());
  expect(screen.queryByRole("textbox")).toBeNull();
}

test("a session that ends stops the checks, and signing in to a settled request never shows the old state", async () => {
  await endSessionWhileTyping();
  fireEvent(document, new Event("visibilitychange"));
  expect(fetched).toHaveBeenCalledTimes(1);

  const { promise, resolve } = Promise.withResolvers<Response>();
  fetched.mockReturnValue(promise);
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
  expect(screen.getByRole("heading", { name: "Retomando o seu pedido" })).toBeVisible();
  expect(screen.queryByText(message)).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();

  await act(async () => resolve(new Response(JSON.stringify({ accountId: "ana", claim: taken }))));
  expect(screen.getByRole("heading", { name: "Página assumida" })).toBeVisible();
});

test("the same account finds what it typed, also after a first answer that fails", async () => {
  await endSessionWhileTyping();

  fetched.mockRejectedValueOnce(new Error("offline"));
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
  expect(await screen.findByRole("heading", { name: "Não foi possível retomar o pedido" })).toBeVisible();
  answer(waiting);
  await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));

  expect(await screen.findByRole("textbox", { name: "Seu nome" })).toHaveValue("Ana");
  expect(refresh).not.toHaveBeenCalled();
});

test("another account gets the page rendered for it and nothing of the first one", async () => {
  await endSessionWhileTyping();

  answer(waiting, "bia");
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));

  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  expect(screen.queryByText(message)).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("a control that stays keeps the focus while the change is announced", async () => {
  answer(taken);
  render(
    <>
      <button type="button">Voltar</button>
      {claimOf(waiting, { notice: <p>Seu pedido está em análise</p> })}
    </>,
  );
  expect(screen.getByText("Seu pedido está em análise")).toBeVisible();
  const back = screen.getByRole("button", { name: "Voltar" });
  back.focus();
  fireEvent(document, new Event("visibilitychange"));

  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Página assumida"));
  expect(back).toHaveFocus();
  expect(screen.queryByText("Seu pedido está em análise")).toBeNull();
});
