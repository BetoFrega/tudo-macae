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
