// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AuthContext, LoginModal } from "../ui";
import { authContextFixture, UI, integrationFixture } from "./uiFixture";

test("explains business creation and updates and removes an explicitly supplied login affordance", async () => {
  const login = vi.fn(async () => ({ success: true }));
  const cleanup = vi.fn();
  const install = vi.fn((_login: (email: string, password: string) => Promise<void>) => cleanup);
  const integration = integrationFixture({ installTestLogin: install, describeLogin: () => "Entre para cadastrar seu negócio." });
  const view = (operation: typeof login) => (
    <UI integration={integration}>
      <AuthContext.Provider value={authContextFixture({ login: operation })}>
        <LoginModal isOpen purpose="create-business" onClose={vi.fn()} onSuccess={vi.fn()} />
      </AuthContext.Provider>
    </UI>
  );
  const { rerender, unmount } = render(view(login));
  expect(screen.getByText("Entre para cadastrar seu negócio.")).toBeVisible();
  await install.mock.calls[0]![0]("ana@example.com", "Password123!");
  expect(login).toHaveBeenCalledWith({ action: "login", email: "ana@example.com", password: "Password123!" });
  const nextLogin = vi.fn(async () => ({ success: true }));
  rerender(view(nextLogin));
  expect(cleanup).toHaveBeenCalledOnce();
  await install.mock.calls[1]![0]("ana@example.com", "Password123!");
  expect(nextLogin).toHaveBeenCalledOnce();
  unmount();
  expect(cleanup).toHaveBeenCalledTimes(2);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function openRegistration(offered: () => Promise<boolean>) {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const integration = integrationFixture({ opensOnRegistration: () => true, offersConsent: { offered, grant: async () => true } });
  render(
    <UI integration={integration}>
      <AuthContext.Provider value={authContextFixture()}>
        <LoginModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} />
      </AuthContext.Provider>
    </UI>,
  );
}

const offersBox = () => screen.queryByRole("checkbox", { name: "Desejo receber comunicações de ofertas e promoções" });
const submit = () => screen.queryByRole("button", { name: "Criar conta" });

test("draws the sign-up form once, with the offers box, after the release answers", async () => {
  let answer!: (offered: boolean) => void;
  openRegistration(() => new Promise((resolve) => {
    answer = resolve;
  }));
  expect(screen.getByRole("status")).toHaveTextContent("Carregando…");
  expect(submit()).toBeNull();
  await act(async () => answer(true));
  expect(submit()).not.toBeNull();
  expect(offersBox()).not.toBeNull();
});

test("draws the sign-up form without the offers box after a second, and a late answer does not add it", async () => {
  vi.useFakeTimers();
  let answer!: (offered: boolean) => void;
  openRegistration(() => new Promise((resolve) => {
    answer = resolve;
  }));
  await act(async () => vi.advanceTimersByTimeAsync(999));
  expect(submit()).toBeNull();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(submit()).not.toBeNull();
  await act(async () => answer(true));
  expect(offersBox()).toBeNull();
});

test("draws the sign-up form without the offers box when the release cannot be read", async () => {
  openRegistration(async () => {
    throw new Error("offline");
  });
  expect(await screen.findByRole("button", { name: "Criar conta" })).toBeVisible();
  expect(offersBox()).toBeNull();
});
