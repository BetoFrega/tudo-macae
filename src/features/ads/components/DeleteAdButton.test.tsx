// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { deleteAd } from "../actions/deleteAd";
import { DeleteAdButton } from "./DeleteAdButton";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("../actions/deleteAd", () => ({ deleteAd: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

test.each([
  ["an administrator to the administrative list", true, "/admin/anuncios"],
  ["an owner to their own Ads", false, "/minha-conta/anuncios"],
])("deleting returns %s", async (_who, byAdministrator, destination) => {
  vi.mocked(deleteAd).mockResolvedValue({ success: true, byAdministrator });
  render(<DeleteAdButton adId="ad-1" onDialogOpenChange={vi.fn()} />);

  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));

  expect(push).toHaveBeenLastCalledWith(destination);
});

test("a refusal that no reason solves shows only its explanation", async () => {
  push.mockClear();
  vi.mocked(deleteAd).mockResolvedValue({ success: false, reasonRequired: false, error: "Este perfil está na lixeira." });
  render(<DeleteAdButton adId="ad-1" />);

  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Este perfil está na lixeira.");
  expect(screen.queryByLabelText("Motivo")).not.toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});
