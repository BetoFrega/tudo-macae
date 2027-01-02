// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { OfferNoticeQuote } from "@tudomacae/advertiser-identity/businessOfferNotice";
import { OfferNoticePanel } from "./OfferNoticePanel";

const mocks = vi.hoisted(() => ({ sendOfferNotice: vi.fn() }));
vi.mock("./actions", () => ({ sendOfferNotice: mocks.sendOfferNotice }));

const quote: OfferNoticeQuote = { businessId: "bolos", businessTitle: "Bolos da Ana", adId: "bolo", adTitle: "Bolo de pote", price: 10, balance: 20, recipients: 2 };
const open = /^Avisar 2 pessoas por 10 pontos$/u;
beforeEach(() => {
  vi.clearAllMocks();
});

test("cancelling the confirmation returns the keyboard focus to the button that opened it", async () => {
  const user = userEvent.setup();
  render(<OfferNoticePanel quote={quote} />);
  await user.click(screen.getByRole("button", { name: open }));
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  await waitFor(() => expect(screen.getByRole("button", { name: open })).toHaveFocus());
  expect(mocks.sendOfferNotice).not.toHaveBeenCalled();
});

test("a refused send moves the focus to the message that replaces the button, without saying why for a moderation hide", async () => {
  mocks.sendOfferNotice.mockResolvedValue({ outcome: "refused", quote: { ...quote, refusal: "unavailable" } });
  const user = userEvent.setup();
  render(<OfferNoticePanel quote={quote} />);
  await user.click(screen.getByRole("button", { name: open }));
  await user.click(screen.getByRole("button", { name: "Avisar agora" }));
  const message = await screen.findByText("Este anúncio não pode ser avisado agora.");
  await waitFor(() => expect(message.parentElement).toHaveFocus());
  expect(screen.queryByRole("button", { name: open })).toBeNull();
  expect(screen.queryByText("Vão receber")).toBeNull();
  expect(screen.queryByText(/^Mande um e-mail/u)).toBeNull();
});

test("an Ad hidden by moderation shows only the neutral sentence, with no count or e-mail preview", () => {
  render(<OfferNoticePanel quote={{ ...quote, recipients: 1, refusal: "unavailable" }} />);
  expect(screen.getByText("Este anúncio não pode ser avisado agora.")).toBeVisible();
  expect(screen.queryByText("Vão receber")).toBeNull();
  expect(screen.queryByText("O e-mail que elas recebem")).toBeNull();
  expect(screen.queryByText(/^Mande um e-mail/u)).toBeNull();
});

test("a send that left for delivery says the points come back if no e-mail can leave, and takes the focus", async () => {
  mocks.sendOfferNotice.mockResolvedValue({ outcome: "sending", recipients: 2, balance: 10 });
  const user = userEvent.setup();
  render(<OfferNoticePanel quote={quote} />);
  await user.click(screen.getByRole("button", { name: open }));
  await user.click(screen.getByRole("button", { name: "Avisar agora" }));
  const status = await screen.findByRole("status");
  expect(status).toHaveTextContent("Enviando o aviso para 2 pessoas");
  expect(status).toHaveTextContent("Saldo: 10 pontos. O próximo aviso fica liberado em 7 dias. Se nenhum e-mail puder sair, seus pontos voltam.");
  await waitFor(() => expect(status).toHaveFocus());
});

test("a send whose answer was lost keeps the dialog usable and retries with the same key", async () => {
  mocks.sendOfferNotice.mockRejectedValueOnce(new Error("lost")).mockResolvedValueOnce({ outcome: "sending", recipients: 2, balance: 10 });
  const user = userEvent.setup();
  render(<OfferNoticePanel quote={quote} />);
  await user.click(screen.getByRole("button", { name: open }));
  await user.click(screen.getByRole("button", { name: "Avisar agora" }));
  await screen.findByText(/^Não deu para confirmar o envio\./u);
  await user.click(screen.getByRole("button", { name: "Avisar agora" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Enviando o aviso para 2 pessoas");
  const [[, first], [, second]] = mocks.sendOfferNotice.mock.calls as [string, string][];
  expect(second).toBe(first);
});
