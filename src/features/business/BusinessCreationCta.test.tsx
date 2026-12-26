// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AuthContext, type AuthContextType } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { LoginModalContext } from "@/features/authentication/LoginModalContext";
import { BusinessCreationCta } from "./BusinessCreationCta";

const mocks = vi.hoisted(() => ({ push: vi.fn(), openLoginModal: vi.fn(), capture: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: mocks.capture } }));

function cta(auth: Partial<AuthContextType> = {}, pagePreview?: Promise<boolean>) {
  return (
    <LoginModalContext.Provider value={{
      openLoginModal: mocks.openLoginModal,
      registerDefaultOnSuccess: () => () => undefined,
    }}
    >
      <AuthContext.Provider value={authContextFixture(auth)}>
        <BusinessCreationCta {...(pagePreview ? { pagePreview } : {})} />
      </AuthContext.Provider>
    </LoginModalContext.Provider>
  );
}
const renderCta = (...props: Parameters<typeof cta>) => render(cta(...props));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IntersectionObserver", undefined);
});

test("shows the catalog invitation and returns a visitor to creation after login", async () => {
  renderCta();

  expect(screen.getByRole("heading", { name: "Cadastre seu negócio ou serviço" })).toBeVisible();
  expect(mocks.capture).toHaveBeenCalledWith("business_creation_cta_viewed", {
    source_surface: "catalog",
    cta_variant: "create_business",
  });

  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));
  expect(mocks.capture).toHaveBeenCalledWith("business_creation_cta_clicked", {
    source_surface: "catalog",
    cta_variant: "create_business",
    authentication_state: "visitor",
  });
  expect(mocks.openLoginModal).toHaveBeenCalledOnce();
  expect(mocks.openLoginModal).toHaveBeenCalledWith(
    expect.any(Function),
    undefined,
    "create-business",
    undefined,
  );
  expect(mocks.push).not.toHaveBeenCalled();

  mocks.openLoginModal.mock.calls[0][0]();
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/novo?origem=catalogo");
});

test("sends an authenticated person directly to business creation", async () => {
  renderCta({ user: { uid: "owner", email: null } });

  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));

  expect(mocks.openLoginModal).not.toHaveBeenCalled();
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/novo?origem=catalogo");
  expect(mocks.capture).toHaveBeenCalledWith("business_creation_cta_clicked", {
    source_surface: "catalog",
    cta_variant: "create_business",
    authentication_state: "authenticated",
  });
});

test("counts exposure only when the invitation enters the viewport", () => {
  let notify: IntersectionObserverCallback = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) {
      notify = callback;
    }

    observe() {}
    disconnect = disconnect;
  });

  renderCta();
  expect(mocks.capture).not.toHaveBeenCalled();

  const entry = { isIntersecting: true } as IntersectionObserverEntry;
  notify([entry], {} as IntersectionObserver);
  notify([entry], {} as IntersectionObserver);

  expect(mocks.capture).toHaveBeenCalledExactlyOnceWith(
    "business_creation_cta_viewed",
    { source_surface: "catalog", cta_variant: "create_business" },
  );
  expect(disconnect).toHaveBeenCalled();
});

/** What a client component receives for a promise prop: `then` answers, but returns nothing to chain on. */
function promiseSentByReact(answer: boolean | Error | undefined) {
  const then = (resolve: (value: boolean) => void, reject: (reason: Error) => void) => answer === undefined ? undefined : answer instanceof Error ? reject(answer) : resolve(answer);
  return Object.assign(Object.create(Promise.prototype) as Promise<boolean>, { then });
}

test("with the page preview released, a visitor sees the page before the account and an owner keeps the form", async () => {
  const visitor = renderCta({}, promiseSentByReact(true));
  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));
  expect(mocks.push).toHaveBeenCalledWith("/crie-sua-pagina?entrada=catalog");
  expect(mocks.openLoginModal).not.toHaveBeenCalled();
  visitor.unmount();

  renderCta({ user: { uid: "owner", email: null } }, promiseSentByReact(true));
  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));
  expect(mocks.push).toHaveBeenLastCalledWith("/minha-conta/perfis/novo?origem=catalogo");
});

test.each([
  ["still loading", undefined],
  ["turned off", false],
  ["lost with the page load", new Error("Connection closed.")],
])("with the page preview %s, a visitor is asked for the account", async (_state, answer) => {
  renderCta({}, promiseSentByReact(answer));
  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));
  expect(mocks.openLoginModal).toHaveBeenCalledOnce();
  expect(mocks.push).not.toHaveBeenCalled();
});

test("a release that answers after the click, while the session is still read, does not change where the visitor goes", async () => {
  let release: (answer: boolean) => void = () => undefined;
  let readSession: (signedIn: boolean) => void = () => undefined;
  renderCta({ afterSessionRead: action => readSession = action }, new Promise(resolve => release = resolve));
  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));
  await act(async () => release(true));
  act(() => readSession(false));
  expect(mocks.openLoginModal).toHaveBeenCalledOnce();
  expect(mocks.push).not.toHaveBeenCalled();
});

test.each([
  ["is still loading", async () => undefined],
  ["said no before the earlier one said yes", async (answerNew: (answer: boolean) => void) => answerNew(false)],
])("only the latest release counts: when it %s, a visitor is asked for the account", async (_state, settle) => {
  let answerOld: (answer: boolean) => void = () => undefined;
  let answerNew: (answer: boolean) => void = () => undefined;
  const { rerender } = renderCta({}, promiseSentByReact(true));
  await act(async () => rerender(cta({}, new Promise(resolve => answerOld = resolve))));
  await act(async () => rerender(cta({}, new Promise(resolve => answerNew = resolve))));
  await act(async () => settle(answerNew));
  await act(async () => answerOld(true));
  await userEvent.click(screen.getByRole("button", { name: "Cadastre seu negócio ou serviço" }));
  expect(mocks.openLoginModal).toHaveBeenCalledOnce();
  expect(mocks.push).not.toHaveBeenCalled();
});
