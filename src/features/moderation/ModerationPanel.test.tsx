// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ModerationNotice } from "./ModerationNotice";
import { ModerationPanel } from "./ModerationPanel";

const mocks = vi.hoisted(() => ({ moderate: vi.fn(), requestModerationReview: vi.fn(), clearHiddenPhotos: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("./actions", () => ({ clearHiddenPhotos: mocks.clearHiddenPhotos, moderate: mocks.moderate, requestModerationReview: mocks.requestModerationReview }));

const hidden = { hiddenAt: Date.UTC(2026, 11, 20, 15), rule: "misleading" as const, reason: "Golpe" };
beforeEach(() => {
  vi.clearAllMocks();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  window.HTMLElement.prototype.hasPointerCapture = vi.fn();
});

test("an administrator hides only with a reason and keeps it on failure", async () => {
  mocks.moderate.mockResolvedValueOnce({ success: false, error: "Tente novamente." }).mockResolvedValueOnce({ success: true });
  const user = userEvent.setup();
  render(<ModerationPanel canHide kind="business" id="oficina" hasOwner />);

  await user.click(screen.getByRole("button", { name: "Ocultar negócio" }));
  const rule = screen.getByRole("combobox", { name: "Regra" });
  expect(screen.getByRole("alert")).toHaveTextContent("Escolha a regra.");
  expect(rule).toHaveFocus();
  await user.click(rule);
  await user.click(screen.getByRole("option", { name: "Informações falsas ou enganosas" }));
  await user.click(screen.getByRole("button", { name: "Ocultar negócio" }));
  const reason = screen.getByLabelText("Motivo");
  expect(screen.getByRole("alert")).toHaveTextContent("Informe o motivo.");
  expect(reason).toHaveFocus();
  expect(mocks.moderate).not.toHaveBeenCalled();

  await user.type(reason, "Golpe");
  await user.click(screen.getByRole("button", { name: "Ocultar negócio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Tente novamente.");
  expect(reason).toHaveValue("Golpe");
  await user.click(screen.getByRole("button", { name: "Ocultar negócio" }));

  expect(await screen.findByText("O negócio foi ocultado.")).toHaveFocus();
  expect(mocks.moderate).toHaveBeenLastCalledWith("hide", { kind: "business", id: "oficina", rule: "misleading", withholdNotice: false, reason: "Golpe" });
  expect(mocks.refresh).toHaveBeenCalledOnce();
});

test("a pending review request can be answered by restoring or by keeping the content hidden", async () => {
  mocks.moderate.mockResolvedValue({ success: true });
  const { rerender } = render(<ModerationPanel canHide kind="ad" id="ad-1" moderation={{ ...hidden, review: { message: "Sou eu", requestedAt: hidden.hiddenAt } }} hasOwner />);
  expect(screen.getByText(/Sou eu/u)).toBeVisible();
  expect(screen.getByRole("button", { name: "Restaurar anúncio" })).toBeVisible();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Motivo"), "Falta prova");
  await user.click(screen.getByRole("button", { name: "Manter oculto" }));
  expect(mocks.moderate).toHaveBeenCalledWith("keep", { kind: "ad", id: "ad-1", reason: "Falta prova" });

  rerender(<ModerationPanel canHide kind="ad" id="ad-1" moderation={hidden} hasOwner={false} />);
  expect(screen.queryByRole("button", { name: "Manter oculto" })).not.toBeInTheDocument();
  expect(screen.getByText(/não tem dono/u)).toBeVisible();
});

test("the owner reads the reason and asks for a review once", async () => {
  mocks.requestModerationReview.mockResolvedValue({ success: true });
  const user = userEvent.setup();
  const { rerender } = render(<ModerationNotice kind="business" id="oficina" title="Oficina" moderation={hidden} />);
  expect(screen.getByText(/Regra: Informações falsas ou enganosas/u)).toBeVisible();
  expect(screen.getByText("Motivo: Golpe")).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Pedir revisão: Oficina" }));
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.getByRole("button", { name: "Pedir revisão: Oficina" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Pedir revisão: Oficina" }));
  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Explique por que");
  await user.type(screen.getByLabelText("Por que deve voltar para o site?"), "Sou eu");
  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));
  expect(mocks.requestModerationReview).toHaveBeenCalledWith({ kind: "business", id: "oficina", message: "Sou eu" });
  expect(await screen.findByText(/Pedido enviado/u)).toHaveFocus();

  rerender(<ModerationNotice kind="business" id="oficina" title="Oficina" moderation={{ ...hidden, review: { message: "Sou eu", requestedAt: hidden.hiddenAt } }} />);
  expect(screen.getByText(/Você pediu revisão em/u)).toBeVisible();
  expect(screen.queryByRole("button", { name: /Pedir revisão/u })).not.toBeInTheDocument();
});

test("an ad of a Negócio hidden without notice says that its owner is not told either", () => {
  const withheld = { ...hidden, noticeWithheld: true as const };
  const { rerender } = render(<ModerationPanel canHide kind="ad" id="ad-1" hasOwner businessModeration={withheld} />);
  expect(screen.getByLabelText("Motivo")).toHaveAccessibleDescription("O dono não será avisado. O motivo fica só no histórico.");
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  rerender(<ModerationPanel canHide kind="ad" id="ad-1" moderation={hidden} hasOwner businessModeration={withheld} />);
  expect(screen.getByLabelText("Motivo")).toHaveAccessibleDescription("O dono não será avisado. O motivo fica só no histórico.");
  expect(screen.getByText("O dono não foi avisado, porque a lei proíbe o aviso.")).toBeVisible();

  rerender(<ModerationPanel canHide kind="ad" id="ad-1" moderation={hidden} hasOwner businessModeration={{ ...withheld, hiddenAt: hidden.hiddenAt + 1 }} />);
  expect(screen.getByLabelText("Motivo")).toHaveAccessibleDescription(/^O dono recebe este motivo por e-mail/u);
});

test("the photo purge is announced in place while it runs, when it stops and when it ends", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    mocks.clearHiddenPhotos.mockResolvedValue({ success: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const panel = (moderation?: ComponentProps<typeof ModerationPanel>["moderation"]) => <ModerationPanel canHide kind="ad" id="ad-1" moderation={moderation} hasOwner />;
    const { rerender } = render(panel());
    // The region must exist before the hide, or screen readers miss its first message.
    const [region] = screen.getAllByRole("status");
    const purging = () => ({ ...hidden, photoPurge: { startedAt: Date.now() } });
    rerender(panel(purging()));
    expect(region).toHaveTextContent("Limpeza das cópias das fotos em andamento.");
    expect(screen.queryByRole("button", { name: "Limpar as fotos de novo" })).not.toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mocks.refresh).toHaveBeenCalledOnce();

    rerender(panel({ ...hidden, photoPurge: { startedAt: Date.now(), failed: true } }));
    expect(region).toHaveTextContent("não terminou");
    await user.click(screen.getByRole("button", { name: "Limpar as fotos de novo" }));
    expect(mocks.clearHiddenPhotos).toHaveBeenCalledWith({ kind: "ad", id: "ad-1" });
    await waitFor(() => expect(screen.getByText("Nova tentativa iniciada.")).toHaveFocus());

    // An interrupted purge records nothing, so only its age tells.
    rerender(panel({ ...hidden, photoPurge: { startedAt: Date.now() - 60_000 } }));
    // The server's clock may be behind the administrator's.
    expect(region).toHaveTextContent("em andamento");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(region).toHaveTextContent("não terminou");
    rerender(panel(hidden));
    expect(region).toHaveTextContent("Nenhuma cópia das fotos continua no ar.");
  }
  finally {
    vi.useRealTimers();
  }
});

test("without the release only hidden content keeps the panel", () => {
  const { container, rerender } = render(<ModerationPanel canHide={false} kind="ad" id="ad-1" hasOwner />);
  expect(container).toBeEmptyDOMElement();
  rerender(<ModerationPanel canHide={false} kind="ad" id="ad-1" moderation={{ ...hidden, noticeWithheld: true }} hasOwner />);
  expect(screen.getByRole("button", { name: "Restaurar anúncio" })).toBeVisible();
  expect(screen.getByText("O dono não foi avisado, porque a lei proíbe o aviso.")).toBeVisible();
});
