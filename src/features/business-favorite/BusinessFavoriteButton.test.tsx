// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LoginModalContext } from "@/features/authentication/LoginModalContext";
import { BusinessFavoriteButton } from "./BusinessFavoriteButton";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), openLoginModal: vi.fn(), capture: vi.fn(), setBusinessFavorite: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("posthog-js", () => ({ default: { capture: mocks.capture } }));
vi.mock("./actions", () => ({ setBusinessFavorite: mocks.setBusinessFavorite }));

function renderButton(props: { signedIn: boolean; initialFavorited: boolean }) {
  return render(
    <LoginModalContext.Provider value={{ openLoginModal: mocks.openLoginModal, closeLoginModal: vi.fn(), registerDefaultOnSuccess: () => () => undefined }}>
      <BusinessFavoriteButton businessId="trilhas" {...props} />
    </LoginModalContext.Provider>,
  );
}

beforeEach(() => vi.clearAllMocks());

test("a signed-in account toggles the favorite with a pressed state and records each change without personal data", async () => {
  mocks.setBusinessFavorite.mockImplementation(async (_id: string, favorited: boolean) => ({ status: "saved", favorited }));
  renderButton({ signedIn: true, initialFavorited: false });
  const button = screen.getByRole("button", { name: "Favoritar" });
  expect(button).toHaveAttribute("aria-pressed", "false");

  await userEvent.click(button);
  expect(await screen.findByRole("button", { name: "Favoritado" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("link", { name: "Ver meus favoritos" })).toHaveAttribute("href", "/minha-conta/favoritos");
  await userEvent.click(screen.getByRole("button", { name: "Favoritado" }));
  expect(await screen.findByRole("button", { name: "Favoritar" })).toHaveAttribute("aria-pressed", "false");

  expect(mocks.setBusinessFavorite.mock.calls).toEqual([["trilhas", true], ["trilhas", false]]);
  expect(mocks.capture.mock.calls).toEqual([
    ["business_favorited", { source_surface: "business_profile", business_id: "trilhas" }],
    ["business_unfavorited", { source_surface: "business_profile", business_id: "trilhas" }],
  ]);
});

test("a signed-out visitor is asked to sign in, and the favorite is saved once the sign-in succeeds", async () => {
  mocks.setBusinessFavorite.mockResolvedValue({ status: "saved", favorited: true });
  renderButton({ signedIn: false, initialFavorited: false });
  await userEvent.click(screen.getByRole("button", { name: "Favoritar" }));
  expect(mocks.setBusinessFavorite).not.toHaveBeenCalled();
  expect(mocks.openLoginModal).toHaveBeenCalledWith(expect.any(Function), undefined, "favorite-business", screen.getByRole("button", { name: "Favoritar" }));

  mocks.openLoginModal.mock.calls[0]![0]();
  await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
  expect(mocks.setBusinessFavorite.mock.calls).toEqual([["trilhas", true]]);
});

test("keeps the previous state and says so when saving fails", async () => {
  mocks.setBusinessFavorite.mockResolvedValue({ status: "error" });
  renderButton({ signedIn: true, initialFavorited: true });
  await userEvent.click(screen.getByRole("button", { name: "Favoritado" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Não foi possível salvar o favorito. Tente de novo.");
  expect(screen.getByRole("button", { name: "Favoritado" })).toHaveAttribute("aria-pressed", "true");
  expect(mocks.capture).not.toHaveBeenCalled();
});

test("after a sign-in whose save fails, keeps the error on screen and retries without asking to sign in again", async () => {
  mocks.setBusinessFavorite.mockResolvedValueOnce({ status: "error" }).mockResolvedValueOnce({ status: "saved", favorited: true });
  renderButton({ signedIn: false, initialFavorited: false });
  await userEvent.click(screen.getByRole("button", { name: "Favoritar" }));
  mocks.openLoginModal.mock.calls[0]![0]();

  expect(await screen.findByRole("status")).toHaveTextContent("Não foi possível salvar o favorito. Tente de novo.");
  expect(mocks.refresh).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Favoritar" }));
  expect(await screen.findByRole("button", { name: "Favoritado" })).toHaveAttribute("aria-pressed", "true");
  expect(mocks.openLoginModal).toHaveBeenCalledTimes(1);
});

test("when the session has ended, says so and sends the next tap through sign-in", async () => {
  mocks.setBusinessFavorite.mockResolvedValue({ status: "signed-out" });
  renderButton({ signedIn: true, initialFavorited: false });
  await userEvent.click(screen.getByRole("button", { name: "Favoritar" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Sua sessão terminou. Toque de novo para entrar.");

  await userEvent.click(screen.getByRole("button", { name: "Favoritar" }));
  expect(mocks.openLoginModal).toHaveBeenCalledTimes(1);
  expect(mocks.setBusinessFavorite).toHaveBeenCalledTimes(1);
});

test("an unfavorite whose session had ended is the change saved after signing in again", async () => {
  mocks.setBusinessFavorite.mockResolvedValueOnce({ status: "signed-out" }).mockResolvedValueOnce({ status: "saved", favorited: false });
  renderButton({ signedIn: true, initialFavorited: true });
  await userEvent.click(screen.getByRole("button", { name: "Favoritado" }));
  await screen.findByText("Sua sessão terminou. Toque de novo para entrar.");
  await userEvent.click(screen.getByRole("button", { name: "Favoritado" }));
  mocks.openLoginModal.mock.calls[0]![0]();

  expect(await screen.findByRole("button", { name: "Favoritar" })).toHaveAttribute("aria-pressed", "false");
  expect(mocks.setBusinessFavorite.mock.calls).toEqual([["trilhas", false], ["trilhas", false]]);
});
