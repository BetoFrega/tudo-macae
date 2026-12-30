// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { decideBusinessTypeRequest } from "./actions";
import { TypeDecision } from "./TypeDecision";

vi.mock("./actions", () => ({ decideBusinessTypeRequest: vi.fn() }));

const categories = [{ id: "leisure", name: "Lazer", subcategories: [{ id: "tours", name: "Passeios" }] }];

test("keeps the requested word by default and shows why the page did not change (TDM-077 v1)", async () => {
  vi.mocked(decideBusinessTypeRequest).mockResolvedValue({ error: "Não deu para mudar o tipo." });
  const user = userEvent.setup();
  render(<TypeDecision businessId="barco" requestedAt={10} businessName="Barco da Tainá" requested="passeio de barco" categories={categories} />);

  await user.click(screen.getByText("Usar um tipo que existe"));
  expect(screen.getByRole("checkbox", { name: "Guardar “passeio de barco” como outro nome desse tipo" })).toBeChecked();
  await user.selectOptions(screen.getByLabelText("Tipo"), "leisure:tours");
  await user.click(screen.getByRole("button", { name: "Mudar a página para este tipo" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Não deu para mudar o tipo.");
  const sent = vi.mocked(decideBusinessTypeRequest).mock.calls[0]?.[3];
  expect(sent?.get("area")).toBe("leisure:tours");
});
