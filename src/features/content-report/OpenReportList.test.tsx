// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { QueueDecisions } from "@/components/admin-list/QueueDecisions";
import { OpenReportList } from "./OpenReportList";

const actions = vi.hoisted(() => ({ closeReports: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

test("a decision sends the state it was made on and stays announced after its item leaves the queue", async () => {
  actions.closeReports.mockResolvedValue({ success: true });
  const user = userEvent.setup();
  const group = { kind: "ad" as const, id: "bike", title: "Bicicleta", state: "visible" as const, reports: Array.from({ length: 101 }, (_, index) => ({ id: String(index), category: "fraud" as const, text: "Pediu depósito", createdAt: 1 })) };
  const queue = (groups: typeof group[]) => <QueueDecisions><OpenReportList groups={groups} readAt={2} /></QueueDecisions>;
  const { rerender } = render(queue([group]));
  expect(screen.getByText(/Ainda ficam na fila: 1/u)).toBeVisible();
  await user.type(screen.getByLabelText("Motivo"), "Sem indício de golpe");
  await user.click(screen.getByRole("button", { name: "Encerrar e manter no site: Bicicleta" }));
  const [[sent]] = actions.closeReports.mock.calls as [[{ reports: string[] }]];
  expect(sent).toMatchObject({ kind: "ad", id: "bike", state: "visible", reason: "Sem indício de golpe" });
  expect(sent.reports).toHaveLength(100);

  rerender(queue([]));
  expect(screen.getByText("Denúncias sobre “Bicicleta” encerradas. O conteúdo continua no site.")).toHaveFocus();
});

test("the decision on a preventive hide offers the rule and the owner's notice", async () => {
  actions.closeReports.mockReset().mockResolvedValue({ success: true });
  const user = userEvent.setup();
  const reports = [{ id: "one", category: "child_safety" as const, text: "Foto de criança", createdAt: 1 }];
  render(<OpenReportList groups={[{ kind: "ad", id: "bike", title: "Bicicleta", state: "hidden", preventive: { rule: "adult", canNotify: true, review: { requestedAt: 7, message: "A foto é minha" } }, reports }, { kind: "ad", id: "boat", title: "Barco", state: "trashed", changed: true, reports }]} readAt={2} />);
  const [reason] = screen.getAllByLabelText("Motivo");
  expect(reason).toHaveAccessibleDescription(/^O dono recebe este motivo/u);
  await user.click(screen.getByRole("checkbox", { name: /^Não avisar o dono/u }));
  expect(reason).toHaveAccessibleDescription("O motivo fica no histórico.");
  expect(screen.getByText("O dono não vai receber resposta a este pedido.")).toBeVisible();
  expect(screen.getAllByText(/^O conteúdo pode ter mudado depois da denúncia/u)).toHaveLength(1);
  await user.type(reason!, "Conferimos");
  await user.click(screen.getByRole("button", { name: "Encerrar e manter oculto: Bicicleta" }));
  expect(actions.closeReports).toHaveBeenCalledWith({ kind: "ad", id: "bike", state: "hidden", reason: "Conferimos", hide: { rule: "adult", withholdNotice: true, reviewedAt: 7 }, reports: ["one"] });
  expect(screen.getByText("A foto é minha")).toBeVisible();
  expect(screen.getByText(/^O dono pode restaurar este conteúdo/u)).toBeVisible();

  expect(screen.getByText("Na lixeira do dono")).toBeVisible();
  expect(screen.getByRole("link", { name: "Abrir para analisar ou ocultar" })).toHaveAttribute("href", "/admin/anuncios/boat");
});
