// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ContentReportForm } from "./ContentReportForm";

const actions = vi.hoisted(() => ({ submitAnonymousReport: vi.fn(), submitIdentifiedReport: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("@/integrations/public-images/PublicImage", () => ({ PublicImage: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), unstable_rethrow: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

const form = (account: { emailVerified: boolean } | null, photos: string[] = []) => <ContentReportForm kind="ad" id="bike" account={account} photos={photos} />;
const send = () => screen.getByRole("button", { name: "Enviar denúncia" });

test("each missing answer is named and focused, and a refusal keeps what was written", async () => {
  const user = userEvent.setup();
  actions.submitAnonymousReport.mockResolvedValueOnce({ success: false, error: "Tente de novo mais tarde." }).mockResolvedValueOnce(undefined);
  render(form(null));
  await user.click(send());
  expect(screen.getByRole("alert")).toHaveTextContent("Escolha o que aconteceu.");
  expect(screen.getByRole("radio", { name: "Suspeita de golpe" })).toHaveFocus();
  await user.click(screen.getByRole("radio", { name: "Suspeita de golpe" }));
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(screen.getByRole("radio", { name: /Sem me identificar/u }));
  await user.click(send());
  expect(screen.getByLabelText("O que está errado?")).toHaveFocus();
  expect(actions.submitAnonymousReport).not.toHaveBeenCalled();

  await user.type(screen.getByLabelText("O que está errado?"), "Pediu depósito");
  await user.click(send());
  expect(await screen.findByText("Tente de novo mais tarde.")).toBeVisible();
  await user.click(send());
  const [[sent], [repeated]] = actions.submitAnonymousReport.mock.calls as [[{ submissionId: string }], [{ submissionId: string }]];
  expect(repeated.submissionId).toBe(sent.submissionId);
  expect(actions.submitAnonymousReport).toHaveBeenLastCalledWith({ submissionId: expect.any(String) as string, kind: "ad", id: "bike", category: "fraud", text: "Pediu depósito", photos: [] });
});

test("sending with identification needs an account with a confirmed address, and the answers wait for it", async () => {
  const user = userEvent.setup();
  actions.submitIdentifiedReport.mockResolvedValue(undefined);
  const view = render(form(null));
  await user.click(screen.getByRole("radio", { name: "Imagem íntima publicada sem autorização" }));
  await user.click(screen.getByRole("radio", { name: /Com meu nome e e-mail/u }));
  expect(screen.getByRole("button", { name: "Entrar ou criar conta" })).toBeVisible();
  view.rerender(form({ emailVerified: false }));
  expect(screen.getByRole("link", { name: "Confirmar e-mail" })).toHaveAttribute("href", "/minha-conta/verificar-email?report=ad-bike");
  expect(screen.queryByRole("button", { name: "Enviar denúncia" })).toBeNull();

  view.rerender(form({ emailVerified: true }));
  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.type(screen.getByLabelText("O que está errado?"), "Sou eu");
  await user.click(send());
  expect(actions.submitIdentifiedReport).toHaveBeenCalledWith({ submissionId: expect.any(String) as string, kind: "ad", id: "bike", category: "intimate", text: "Sou eu", name: "Ana", photos: [] });
});

test("answers corrected after a failed attempt are sent as another report", async () => {
  const user = userEvent.setup();
  const failed = { success: false, error: "Tente novamente." };
  actions.submitAnonymousReport.mockResolvedValue(failed);
  actions.submitIdentifiedReport.mockResolvedValue(failed);
  render(form({ emailVerified: true }));
  await user.click(screen.getByRole("radio", { name: "Imagem íntima publicada sem autorização" }));
  await user.click(screen.getByRole("radio", { name: /Sem me identificar/u }));
  await user.type(screen.getByLabelText("O que está errado?"), "Sou eu");
  await user.click(send());
  await user.type(await screen.findByLabelText("O que está errado?"), " na foto");
  await user.click(send());
  await user.click(screen.getByRole("radio", { name: /Com meu nome e e-mail/u }));
  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.click(send());
  const sent = [...actions.submitAnonymousReport.mock.calls, ...actions.submitIdentifiedReport.mock.calls].map(([report]) => (report as { submissionId: string }).submissionId);
  expect([sent.length, new Set(sent).size]).toEqual([3, 3]);
});

test("leaving to confirm the address keeps the answers for the return, once and for the same content", async () => {
  const user = userEvent.setup();
  const first = render(form({ emailVerified: false }));
  await user.click(screen.getByRole("radio", { name: /Sem me identificar/u }));
  await user.type(screen.getByLabelText("O que está errado?"), "Sou eu");
  await user.click(screen.getByRole("radio", { name: /Com meu nome e e-mail/u }));
  const link = screen.getByRole("link", { name: "Confirmar e-mail" });
  link.addEventListener("click", event => event.preventDefault());
  await user.click(link);
  first.unmount();

  const back = render(form({ emailVerified: true }));
  expect(await screen.findByLabelText("O que está errado?")).toHaveValue("Sou eu");
  expect(screen.getByRole("radio", { name: /Com meu nome e e-mail/u })).toBeChecked();
  back.unmount();
  render(form({ emailVerified: true }));
  expect(screen.getByLabelText("O que está errado?")).toHaveValue("");
});

test("the form is ready again for whoever returns after a report was accepted", async () => {
  const user = userEvent.setup();
  actions.submitAnonymousReport.mockResolvedValue(undefined);
  render(form(null));
  await user.click(screen.getByRole("radio", { name: "Suspeita de golpe" }));
  await user.click(screen.getByRole("radio", { name: /Sem me identificar/u }));
  await user.type(screen.getByLabelText("O que está errado?"), "Pediu depósito");
  await user.click(send());
  expect(await screen.findByRole("button", { name: "Enviar denúncia" })).toBeEnabled();
});

test("claiming a Negócio always identifies the person, and an Anúncio does not offer it", async () => {
  const user = userEvent.setup();
  actions.submitIdentifiedReport.mockResolvedValue(undefined);
  const ad = render(form(null));
  expect(screen.queryByRole("radio", { name: "Esse negócio é meu" })).toBeNull();
  ad.unmount();
  const claim = (account: { emailVerified: boolean } | null) => <ContentReportForm photos={[]} kind="business" id="padaria" account={account} />;
  const view = render(claim(null));
  await user.click(screen.getByRole("radio", { name: /Sem me identificar/u }));
  await user.click(screen.getByRole("radio", { name: "Esse negócio é meu" }));
  expect(screen.queryByRole("radio", { name: /Sem me identificar/u })).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("O envio não passa a página para você.");
  expect(screen.getByRole("button", { name: "Entrar ou criar conta" })).toBeVisible();

  view.rerender(claim({ emailVerified: true }));
  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.type(screen.getByLabelText("Qual é a sua ligação com o negócio?"), "Sou a dona");
  await user.click(send());
  expect(actions.submitIdentifiedReport).toHaveBeenCalledWith({ submissionId: expect.any(String) as string, kind: "business", id: "padaria", category: "ownership", text: "Sou a dona", name: "Ana", photos: [] });
  expect(actions.submitAnonymousReport).not.toHaveBeenCalled();
});

test("an identified report of an intimate image marks at least one photo and sends the marked ones (TDM-020 v3)", async () => {
  const user = userEvent.setup();
  actions.submitIdentifiedReport.mockResolvedValue(undefined);
  render(form({ emailVerified: true }, ["front", "back"]));
  expect(screen.queryByRole("checkbox")).toBeNull();
  await user.click(screen.getByRole("radio", { name: "Imagem íntima publicada sem autorização" }));
  await user.click(screen.getByRole("radio", { name: /Com meu nome e e-mail/u }));
  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.type(screen.getByLabelText("O que está errado?"), "Sou eu");
  await user.click(send());
  expect(screen.getByRole("alert")).toHaveTextContent("Marque pelo menos uma foto.");
  expect(screen.getByRole("checkbox", { name: "Marcar a foto 1" })).toHaveFocus();
  await user.click(screen.getByRole("checkbox", { name: "Marcar a foto 2" }));
  await user.click(send());
  expect(actions.submitIdentifiedReport).toHaveBeenCalledWith(expect.objectContaining({ photos: ["back"] }));
});

test("the reason \u201cEsse negócio é meu\u201d offers the page to take only when there is one, and still sends (TDM-093 v1)", async () => {
  const user = userEvent.setup();
  const form = (claimHref?: string) => <ContentReportForm kind="business" id="padaria" account={{ emailVerified: true }} photos={[]} claimHref={claimHref} />;
  const { rerender } = render(form("/negocio/padaria/assumir"));
  expect(screen.queryByRole("link", { name: "Assumir esta página" })).toBeNull();
  await user.click(screen.getByRole("radio", { name: "Esse negócio é meu" }));
  expect(screen.getByRole("link", { name: "Assumir esta página" }).getAttribute("href")).toBe("/negocio/padaria/assumir");
  expect(screen.getByRole("button", { name: "Enviar denúncia" })).toBeTruthy();
  rerender(form());
  expect(screen.queryByRole("link", { name: "Assumir esta página" })).toBeNull();
});
