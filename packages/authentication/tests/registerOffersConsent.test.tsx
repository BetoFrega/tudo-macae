// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { AuthContext, RegisterForm } from "../ui";
import { authContextFixture, integrationFixture, UI } from "./uiFixture";

const initiallyWanted: (string | null)[] = [];

afterEach(() => vi.unstubAllGlobals());

async function register(grant: () => Promise<boolean>, login = vi.fn(async () => ({ success: true }))) {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const onSuccess = vi.fn();
  const user = userEvent.setup();
  render(
    <UI integration={integrationFixture({ offersConsent: { offered: async () => true, grant } })}>
      <AuthContext.Provider value={authContextFixture({ login })}>
        <RegisterForm offersOffered email="ana@example.com" onEmailChange={vi.fn()} onSuccess={onSuccess} onSwitchToLogin={vi.fn()} />
      </AuthContext.Provider>
    </UI>,
  );
  await user.type(screen.getByLabelText("Senha"), "safe-fixture-password");
  await user.click(screen.getByRole("checkbox", { name: /Concordo com os/u }));
  const offers = await screen.findByRole("checkbox", { name: "Desejo receber comunicações de ofertas e promoções" });
  initiallyWanted.push(offers.getAttribute("aria-checked"));
  await user.click(offers);
  await user.click(screen.getByRole("button", { name: "Criar conta" }));
  return { onSuccess, user };
}

test("tells the new account when its yes to offers was not recorded and points to Preferências", async () => {
  const { onSuccess, user } = await register(async () => false);
  expect(await screen.findByRole("alert")).toHaveTextContent("Sua conta foi criada, mas não conseguimos registrar que você quer receber ofertas. Você pode ligar isso em Preferências.");
  expect(screen.getByRole("link", { name: "Abrir Preferências" })).toHaveAttribute("href", "/minha-conta/preferencias");
  expect(onSuccess).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Continuar" })).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  expect(onSuccess).toHaveBeenCalledOnce();
});

test("the offers box starts unchecked at sign-up (TDM-033 v1)", async () => {
  initiallyWanted.length = 0;
  await register(async () => true);
  expect(initiallyWanted).toEqual(["false"]);
});

test("goes straight on once the yes to offers is recorded", async () => {
  const { onSuccess } = await register(async () => true);
  await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
  expect(screen.queryByRole("link", { name: "Abrir Preferências" })).toBeNull();
});

test("keeps the offers answer given at the press while the account is being created", async () => {
  let created!: () => void;
  const login = vi.fn(() => new Promise<{ success: boolean }>((resolve) => {
    created = () => resolve({ success: true });
  }));
  const grant = vi.fn(async () => true);
  const { onSuccess, user } = await register(grant, login);
  const offers = screen.getByRole("checkbox", { name: "Desejo receber comunicações de ofertas e promoções" });
  expect(offers).toBeDisabled();
  await user.click(offers);
  expect(offers).toHaveAttribute("aria-checked", "true");
  created();
  await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
  expect(grant).toHaveBeenCalledOnce();
});
