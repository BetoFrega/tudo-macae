// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { OfferingCatalogManager } from "./OfferingCatalogManager";
import { changeOfferingCatalog } from "./actions";
vi.mock("./actions", () => ({ changeOfferingCatalog: vi.fn() }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
test("source validation is associated with its input and saving announces progress", async () => {
  vi.mocked(changeOfferingCatalog).mockResolvedValue({ error: "Confira os campos do catálogo.", fieldErrors: { sourceUrl: "Informe uma fonte pública com URL HTTP ou HTTPS." } });
  render(<OfferingCatalogManager businessId="business" initial={{ withdrawn: false, revision: 0, items: [] }} admin />);
  fireEvent.change(screen.getByLabelText("Nome do item"), { target: { value: "Consulta" } });
  const button = screen.getByRole("button", { name: "Adicionar item" });
  fireEvent.submit(button.closest("form")!);
  await waitFor(() => expect(screen.getByLabelText("Fonte pública das informações")).toHaveAttribute("aria-invalid", "true"));
  expect(screen.getByLabelText("Fonte pública das informações")).toHaveAccessibleDescription("Informe uma fonte pública com URL HTTP ou HTTPS.");
  expect(screen.getByRole("status")).toHaveTextContent("Confira os campos do catálogo.");
});
test("saved items keep their controls separate from the new item form and editing is expandable", () => {
  render(<OfferingCatalogManager businessId="business" initial={{ withdrawn: false, revision: 1, items: [{ id: "consultation", name: "Consulta", description: "", price: { mode: "fixed", cents: 2500 }, visible: false }] }} admin={false} />);
  expect(screen.getByRole("heading", { name: "Consulta" })).toBeVisible();
  expect(screen.getByText("R$ 25,00")).toBeVisible();
  expect(screen.getByRole("button", { name: "Exibir item" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Salvar item" })).not.toBeVisible();
  fireEvent.click(screen.getByText("Editar item"));
  expect(screen.getByRole("button", { name: "Salvar item" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Adicionar item" })).toBeVisible();
  expect(screen.queryByLabelText("Fonte pública das informações")).not.toBeInTheDocument();
});

test("adding an item resets its form and moves focus to the success status", async () => {
  vi.mocked(changeOfferingCatalog).mockResolvedValue({ state: { withdrawn: false, revision: 1, items: [{ id: "consultation", name: "Consulta", description: "", price: { mode: "on_request" }, visible: false }] } });
  render(<OfferingCatalogManager businessId="business" initial={{ withdrawn: false, revision: 0, items: [] }} admin={false} />);
  fireEvent.change(screen.getByLabelText("Nome do item"), { target: { value: "Consulta" } });
  const button = screen.getByRole("button", { name: "Adicionar item" });
  button.focus();
  fireEvent.submit(button.closest("form")!);
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Item salvo."));
  await waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
  expect(screen.getByLabelText("Nome do item", { selector: "#new-name" })).toHaveValue("");
});

test.each([
  ["a refused save", () => vi.mocked(changeOfferingCatalog).mockResolvedValue({ error: "Este catálogo mudou. Recarregue a página." }), "Este catálogo mudou. Recarregue a página."],
  ["a save that never reaches the server", () => vi.mocked(changeOfferingCatalog).mockRejectedValue(new TypeError("Failed to fetch")), "Não foi possível salvar. Confira sua conexão e tente novamente."],
])("%s keeps what was typed", async (_case, arrange, message) => {
  arrange();
  render(<OfferingCatalogManager businessId="business" initial={{ withdrawn: false, revision: 0, items: [] }} admin={false} />);
  fireEvent.change(screen.getByLabelText("Nome do item"), { target: { value: "Consulta" } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar item" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(message));
  await waitFor(() => expect(screen.getByRole("group", { name: "Itens do catálogo" })).toBeEnabled());
  expect(screen.getByLabelText("Nome do item")).toHaveValue("Consulta");
});

test("saving an edit closes its form and returns focus to the control that opens it", async () => {
  const state = { withdrawn: false, revision: 1, items: [{ id: "consultation", name: "Consulta", description: "", price: { mode: "on_request" as const }, visible: true }] };
  vi.mocked(changeOfferingCatalog).mockResolvedValue({ state: { ...state, revision: 2 } });
  render(<OfferingCatalogManager businessId="business" initial={state} admin={false} />);
  fireEvent.click(screen.getByText("Editar item"));
  fireEvent.click(screen.getByRole("button", { name: "Salvar item" }));
  await waitFor(() => expect(screen.getByText("Editar item")).toHaveFocus());
  expect(screen.getByRole("status")).toHaveTextContent("Item salvo.");
  expect(screen.getByRole("button", { name: "Salvar item", hidden: true })).not.toBeVisible();
});

test("an owner with items jumps straight to the new item form", () => {
  render(<OfferingCatalogManager businessId="business" initial={{ withdrawn: false, revision: 1, items: [{ id: "a", name: "Consulta", description: "", price: { mode: "on_request" }, visible: true }] }} admin={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Ir para novo item" }));
  expect(screen.getByLabelText("Nome do item", { selector: "#new-name" })).toHaveFocus();
});

test("hiding an item keeps focus on its button", async () => {
  const item = { id: "consultation", name: "Consulta", description: "", price: { mode: "on_request" as const }, visible: true };
  vi.mocked(changeOfferingCatalog).mockResolvedValue({ state: { withdrawn: false, revision: 2, items: [{ ...item, visible: false }] } });
  render(<OfferingCatalogManager businessId="business" initial={{ withdrawn: false, revision: 1, items: [item] }} admin={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Ocultar item" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Exibir item" })).toHaveFocus());
});
