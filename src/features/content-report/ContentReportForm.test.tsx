// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ContentReportForm } from "./ContentReportForm";

const actions = vi.hoisted(() => ({ submitAnonymousReport: vi.fn(), submitIdentifiedReport: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), unstable_rethrow: vi.fn() }));
beforeEach(() => vi.clearAllMocks());

const form = (account: { emailVerified: boolean } | null) => <ContentReportForm kind="ad" id="bike" account={account} />;
const send = () => screen.getByRole("button", { name: "Enviar denúncia" });

test("each missing answer is named and focused, and a refusal keeps what was written", async () => {
  const user = userEvent.setup();
  actions.submitAnonymousReport.mockResolvedValueOnce({ success: false, error: "Tente de novo mais tarde." }).mockResolvedValueOnce(undefined);
  render(form(null));
  await user.click(send());
  expect(screen.getByRole("alert")).toHaveTextContent("Escolha o que aconteceu.");
  expect(screen.getByRole("radio", { name: "Suspeita de golpe" })).toHaveFocus();
  await user.click(screen.getByRole("radio", { name: "Suspeita de golpe" }));
  await user.click(screen.getByRole("radio", { name: /Sem me identificar/u }));
  await user.click(send());
  expect(screen.getByLabelText("O que está errado?")).toHaveFocus();
  expect(actions.submitAnonymousReport).not.toHaveBeenCalled();

  await user.type(screen.getByLabelText("O que está errado?"), "Pediu depósito");
  await user.click(send());
  expect(await screen.findByText("Tente de novo mais tarde.")).toBeVisible();
  await user.click(send());
  expect(actions.submitAnonymousReport).toHaveBeenLastCalledWith({ kind: "ad", id: "bike", category: "fraud", text: "Pediu depósito" });
});

test("sending with identification needs an account with a confirmed address, and the answers wait for it", async () => {
  const user = userEvent.setup();
  actions.submitIdentifiedReport.mockResolvedValue(undefined);
  const view = render(form(null));
  await user.click(screen.getByRole("radio", { name: "Imagem íntima publicada sem autorização" }));
  await user.click(screen.getByRole("radio", { name: /Com meu nome e e-mail/u }));
  expect(screen.getByRole("button", { name: "Entrar ou criar conta" })).toBeVisible();
  view.rerender(form({ emailVerified: false }));
  expect(screen.getByRole("link", { name: "Confirmar e-mail" })).toHaveAttribute("href", "/minha-conta/verificar-email");
  expect(screen.queryByRole("button", { name: "Enviar denúncia" })).toBeNull();

  view.rerender(form({ emailVerified: true }));
  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.type(screen.getByLabelText("O que está errado?"), "Sou eu");
  await user.click(send());
  expect(actions.submitIdentifiedReport).toHaveBeenCalledWith({ kind: "ad", id: "bike", category: "intimate", text: "Sou eu", name: "Ana" });
});
