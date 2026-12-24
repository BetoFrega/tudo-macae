// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { AuthContext, type AuthContextType } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { LoginModalContext } from "@/features/authentication/LoginModalContext";
import UserSidebar from "./UserSidebar";

const openLoginModal = vi.fn();
const capture = vi.hoisted(() => vi.fn());
vi.mock("posthog-js", () => ({ default: { capture } }));

function renderSidebar(auth: Partial<AuthContextType>) {
  return render(
    <LoginModalContext.Provider
      value={{ openLoginModal, registerDefaultOnSuccess: () => () => undefined }}
    >
      <AuthContext.Provider value={authContextFixture({ user: { uid: "u1", email: "alguem@example.com" }, ...auth })}>
        <UserSidebar />
      </AuthContext.Provider>
    </LoginModalContext.Provider>,
  );
}

const openSheet = () =>
  userEvent.click(screen.getByRole("button", { name: "Minha conta" }));

const newsroomLink = () => screen.queryByRole("link", { name: "Blog" });
const adminLink = () => screen.queryByRole("link", { name: "Painel Admin" });

describe("UserSidebar", () => {
  test("focuses registration first and retains the secondary ad action", async () => {
    const user = userEvent.setup();
    renderSidebar({});
    await openSheet();
    const registration = screen.getByRole("link", { name: "Cadastre seu negócio ou serviço" });
    expect(registration).toHaveAttribute("href", "/minha-conta/perfis/novo?origem=catalogo&entrada=account");
    expect(registration).toHaveFocus();
    await user.keyboard("{Tab}");
    expect(screen.getByRole("link", { name: "Criar anúncio" })).toHaveFocus();
  });
  test("counts account registration exposure once per mount and records its click", async () => {
    capture.mockClear();
    const user = userEvent.setup();
    renderSidebar({});
    expect(capture).not.toHaveBeenCalled();
    await openSheet();
    expect(capture).toHaveBeenCalledExactlyOnceWith("business_creation_cta_viewed", {
      source_surface: "account", cta_variant: "create_business",
    });
    await user.keyboard("{Escape}");
    await openSheet();
    expect(capture).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("link", { name: "Cadastre seu negócio ou serviço" }));
    expect(capture).toHaveBeenLastCalledWith("business_creation_cta_clicked", {
      source_surface: "account", cta_variant: "create_business",
      authentication_state: "authenticated",
    });
  });
  test("opens from the keyboard with logical focus and restores it after Escape", async () => {
    const user = userEvent.setup();
    renderSidebar({});

    const trigger = screen.getByRole("button", { name: "Minha conta" });
    trigger.focus();
    await user.keyboard("{Enter}");

    const sheet = screen.getByRole("dialog");
    const firstLink = within(sheet).getByRole("link", { name: "Cadastre seu negócio ou serviço" });
    const secondLink = within(sheet).getByRole("link", { name: "Criar anúncio" });
    expect(firstLink).toHaveFocus();

    await user.keyboard("{Tab}");
    expect(secondLink).toHaveFocus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(firstLink).toHaveFocus();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  test("opens from Space with focus on the first useful navigation link", async () => {
    const user = userEvent.setup();
    renderSidebar({});

    screen.getByRole("button", { name: "Minha conta" }).focus();
    await user.keyboard(" ");

    expect(within(screen.getByRole("dialog")).getByRole("link", { name: "Cadastre seu negócio ou serviço" })).toHaveFocus();
  });

  test("offers the newsroom to an editor", async () => {
    renderSidebar({ isEditor: true });
    await openSheet();

    expect(newsroomLink()).toHaveAttribute("href", "/redacao");
  });

  test("offers the blog to an administrator who is not an editor", async () => {
    renderSidebar({ isAdmin: true });
    await openSheet();

    expect(adminLink()).toBeInTheDocument();
    expect(newsroomLink()).toHaveAttribute("href", "/redacao");
  });

  test("does not offer the admin panel to an editor who is not an administrator", async () => {
    renderSidebar({ isEditor: true });
    await openSheet();

    expect(adminLink()).not.toBeInTheDocument();
  });

  test("offers both to someone holding both roles", async () => {
    renderSidebar({ isAdmin: true, isEditor: true });
    await openSheet();

    expect(newsroomLink()).toBeInTheDocument();
    expect(adminLink()).toBeInTheDocument();
  });

  test("offers neither to someone holding no role", async () => {
    renderSidebar({});
    await openSheet();

    expect(newsroomLink()).not.toBeInTheDocument();
    expect(adminLink()).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Meus anúncios" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Favoritos" })).toHaveAttribute("href", "/minha-conta/favoritos");
  });

  test("asks a signed-out visitor to sign in instead of showing the sheet", async () => {
    renderSidebar({ user: null });

    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));

    expect(openLoginModal).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Minha conta" })).not.toBeInTheDocument();
  });
});

test("keeps the account sheet and accessible retry message visible after refused logout", async () => {
  const logout = vi.fn().mockResolvedValue(undefined);
  renderSidebar({ logout, logoutError: "Não foi possível sair. Tente novamente." });
  await openSheet();
  await userEvent.click(screen.getByRole("button", { name: "Sair" }));
  expect(logout).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível sair. Tente novamente.");
  expect(screen.getByRole("button", { name: "Sair" })).toBeEnabled();
  expect(screen.getByRole("link", { name: "Meus anúncios" })).toBeInTheDocument();
});
