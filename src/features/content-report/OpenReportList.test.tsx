// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { QueueDecisions } from "@/components/admin-list/QueueDecisions";
import { OpenReportList } from "./OpenReportList";

const actions = vi.hoisted(() => ({ closeReports: vi.fn() }));
vi.mock("./actions", () => actions);
vi.mock("@/integrations/public-images/PublicImage", () => ({ PublicImage: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

test("a decision sends the state it was made on and stays announced after its item leaves the queue", async () => {
  actions.closeReports.mockResolvedValue({ success: true });
  const user = userEvent.setup();
  const group = { kind: "ad" as const, id: "bike", title: "Bicicleta", state: "visible" as const, reports: Array.from({ length: 101 }, (_, index) => ({ id: String(index), category: "fraud" as const, text: "Pediu depósito", createdAt: 1, marked: [] })), withheld: [], canNotify: true };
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

test("the administrator chooses which marked photos leave and whether the owner hears it", async () => {
  actions.closeReports.mockReset().mockResolvedValue({ success: true });
  const user = userEvent.setup();
  const reports = [{ id: "one", category: "intimate" as const, text: "Sou eu", createdAt: 1, marked: ["front", "back"] }];
  const group = { kind: "ad" as const, id: "bike", title: "Bicicleta", state: "visible" as const, withheld: ["front"], canNotify: true, reports };
  render(<OpenReportList groups={[group, { ...group, id: "boat", title: "Barco", state: "trashed", changed: true, withheld: [], reports: [{ ...reports[0]!, marked: [] }] }]} readAt={2} />);
  const [reason] = screen.getAllByLabelText("Motivo");
  // The photo already off the site stays chosen.
  expect(screen.getByRole("checkbox", { name: "Tirar a foto 1" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Tirar a foto 2" })).not.toBeChecked();
  await user.click(screen.getByRole("checkbox", { name: "Tirar a foto 2" }));
  expect(reason).toHaveAccessibleDescription(/^O dono recebe este motivo/u);
  await user.click(screen.getByRole("checkbox", { name: /^Não avisar o dono/u }));
  expect(reason).toHaveAccessibleDescription("O motivo fica no histórico.");
  await user.type(reason!, "Conferimos");
  await user.click(screen.getByRole("button", { name: "Encerrar e tirar 2 fotos: Bicicleta" }));
  expect(actions.closeReports).toHaveBeenCalledWith({ kind: "ad", id: "bike", state: "visible", reason: "Conferimos", removePhotos: ["front", "back"], withholdNotice: true, reports: ["one"] });
  expect(screen.getByText(/^O conteúdo pode ter mudado depois da denúncia/u)).toBeVisible();
  expect(screen.getByText(/^O dono pode restaurar este conteúdo/u)).toBeVisible();
  expect(screen.getAllByRole("link", { name: "Abrir para analisar ou ocultar" })).toHaveLength(2);
});
