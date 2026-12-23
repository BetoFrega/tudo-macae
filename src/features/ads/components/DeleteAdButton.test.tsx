// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { deleteAd } from "../actions/deleteAd";
import { DeleteAdButton } from "./DeleteAdButton";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("../actions/deleteAd", () => ({ deleteAd: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

test.each([[true, "/minha-conta/anuncios"], [false, "/admin/anuncios"]])("after deleting, returns to the list the person came from (own ad: %s)", async (ownedByViewer, list) => {
  vi.mocked(deleteAd).mockResolvedValue({ success: true, ownedByViewer });
  render(<DeleteAdButton adId="ad" />);

  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Excluir" }));

  await waitFor(() => expect(push).toHaveBeenLastCalledWith(list));
});
