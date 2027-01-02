// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AuthContext, type AuthContextType } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { LoginModalContext } from "@/features/authentication/LoginModalContext";
import { YourPlace, YourPlaceDraft } from "./YourPlace";

const mocks = vi.hoisted(() => ({ push: vi.fn(), openLoginModal: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));

const draftKey = "tudo-macae:page-draft:v1:novo";
const keptDraft = () => JSON.parse(window.localStorage.getItem(draftKey) ?? "null") as unknown;

async function askForThePageOf(name: string, released: boolean, afterSessionRead?: AuthContextType["afterSessionRead"]) {
  await act(async () => render(
    <LoginModalContext.Provider value={{ openLoginModal: mocks.openLoginModal, registerDefaultOnSuccess: () => () => undefined }}>
      <AuthContext.Provider value={authContextFixture(afterSessionRead ? { afterSessionRead } : {})}>
        <YourPlaceDraft><YourPlace pagePreview={Promise.resolve(released)} /></YourPlaceDraft>
      </AuthContext.Provider>
    </LoginModalContext.Provider>,
  ));
  await userEvent.type(screen.getByRole("textbox", { name: "Nome do negócio, ou o seu" }), name);
  await userEvent.click(screen.getByRole("button", { name: "Ver minha página" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

test("with the preview released, a visitor finds there the name typed on the mural", async () => {
  await askForThePageOf("Bolos da Ana ", true);
  expect(mocks.push).toHaveBeenCalledWith("/crie-sua-pagina?entrada=home");
  expect(mocks.openLoginModal).not.toHaveBeenCalled();
  expect(keptDraft()).toMatchObject({ title: "Bolos da Ana" });
});

test("without the preview, the name goes to the registration that follows the account", async () => {
  await askForThePageOf("Bolos da Ana", false);
  mocks.openLoginModal.mock.calls[0]![0]();
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/minha-conta/perfis/novo?origem=catalogo&entrada=home&nome=Bolos%20da%20Ana");
  expect(keptDraft()).toBeNull();
});

test("the preview gets the name as it was sent, even if the person edits the field before the session is read", async () => {
  let answerSession: (signedIn: boolean) => void = () => undefined;
  await askForThePageOf("Bolos da Ana", true, action => answerSession = action);
  await userEvent.type(screen.getByRole("textbox", { name: "Nome do negócio, ou o seu" }), " e Bia");
  act(() => answerSession(false));
  expect(keptDraft()).toMatchObject({ title: "Bolos da Ana" });
});
