// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AuthContext, LoginModalProvider, useLoginModal } from "../ui";
import { UI, integrationFixture } from "./uiFixture";

function Openers() {
  const { openLoginModal } = useLoginModal();
  return (
    <>
      <button type="button" onClick={() => openLoginModal(undefined, undefined, "create-business")}>cadastrar</button>
      <button type="button" onClick={() => openLoginModal()}>entrar</button>
    </>
  );
}

// The registration form's Radix checkbox measures itself; jsdom has no ResizeObserver.
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

function setup() {
  const integration = integrationFixture({ opensOnRegistration: purpose => purpose === "create-business" });
  render(
    <UI integration={integration}>
      <AuthContext.Provider value={{ user: null, isAdmin: false, isEditor: false, loading: false, login: async () => ({ success: true }), logout: async () => {} }}>
        <LoginModalProvider><Openers /></LoginModalProvider>
      </AuthContext.Provider>
    </UI>,
  );
  return userEvent.setup();
}

test("a purpose for newcomers opens on account creation, every time it is opened", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "cadastrar" }));
  expect(screen.getByRole("heading", { name: "Crie sua conta" })).toBeVisible();

  await user.click(screen.getByRole("button", { name: "Já tem conta? Fazer login" }));
  expect(screen.getByRole("heading", { name: "Entre na sua conta" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Fechar" }));

  await user.click(screen.getByRole("button", { name: "cadastrar" }));
  expect(screen.getByRole("heading", { name: "Crie sua conta" })).toBeVisible();
});

test("other openings still start on login", async () => {
  const user = setup();
  await user.click(screen.getByRole("button", { name: "entrar" }));
  expect(screen.getByRole("heading", { name: "Entre na sua conta" })).toBeVisible();
});
