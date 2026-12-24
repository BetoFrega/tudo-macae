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

test("a cancelled reason never reaches a later deletion", async () => {
  vi.mocked(deleteAd).mockReset().mockResolvedValue({ success: false, reasonRequired: true, error: "Informe o motivo." });
  render(<DeleteAdButton adId="ad-1" />);
  const remove = () => userEvent.click(screen.getByRole("button", { name: "Excluir" }));

  await remove();
  await remove();
  await userEvent.type(await screen.findByLabelText("Motivo"), "Rascunho");
  await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  await remove();
  await remove();

  expect(await screen.findByLabelText("Motivo")).toHaveValue("");
  expect(vi.mocked(deleteAd).mock.calls).toEqual([["ad-1", ""], ["ad-1", ""]]);
});

test("the dialog stays open until the deletion answers", async () => {
  const answer = Promise.withResolvers<Awaited<ReturnType<typeof deleteAd>>>();
  vi.mocked(deleteAd).mockReset().mockReturnValue(answer.promise);
  render(<DeleteAdButton adId="ad-1" />);
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));

  await userEvent.keyboard("{Escape}");
  answer.resolve({ success: false, reasonRequired: false, error: "Este perfil está na lixeira." });

  expect(await screen.findByRole("alert")).toHaveTextContent("Este perfil está na lixeira.");
});

test("a failed call keeps the typed reason for the next attempt", async () => {
  push.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(deleteAd).mockReset()
    .mockResolvedValueOnce({ success: false, reasonRequired: true, error: "Informe o motivo." })
    .mockRejectedValueOnce(new Error("network unavailable"))
    .mockResolvedValueOnce({ success: true, byAdministrator: true });
  render(<DeleteAdButton adId="ad-1" />);
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.type(await screen.findByLabelText("Motivo"), "Golpe");
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));

  expect(await screen.findByText(/Não foi possível excluir o anúncio/u)).toHaveRole("alert");
  expect(screen.getByLabelText("Motivo")).toHaveValue("Golpe");
  await userEvent.type(screen.getByLabelText("Motivo"), " no preço");
  await userEvent.click(screen.getByRole("button", { name: "Tentar excluir novamente" }));

  expect(deleteAd).toHaveBeenLastCalledWith("ad-1", "Golpe no preço");
  expect(push).toHaveBeenCalledWith("/admin/anuncios");
});

test.each([
  ["failed call", () => Promise.reject(new Error("network unavailable")), "Tentar excluir novamente"],
  ["refusal", () => Promise.resolve({ success: false as const, reasonRequired: false, error: "Este perfil está na lixeira." }), "Excluir"],
])("a repeated %s is announced again", async (_answer, answer, nextLabel) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(deleteAd).mockReset().mockImplementationOnce(answer);
  render(<DeleteAdButton adId="ad-1" />);
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await userEvent.click(screen.getByRole("button", { name: "Excluir" }));
  const first = await screen.findByRole("alert");

  const release = Promise.withResolvers<void>();
  vi.mocked(deleteAd).mockImplementationOnce(() => release.promise.then(answer));
  await userEvent.click(screen.getByRole("button", { name: nextLabel }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  release.resolve();

  expect(await screen.findByRole("alert")).not.toBe(first);
});
