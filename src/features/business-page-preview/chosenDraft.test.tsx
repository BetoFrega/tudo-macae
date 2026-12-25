// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AuthContext } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { LoginModalContext } from "@/features/authentication/LoginModalContext";
import { BusinessPagePreview } from "./BusinessPagePreview";
import { nameNewPage, type NewPageDraft } from "./newPageDraft";
import { PublishNewPage } from "./PublishNewPage";

const push = vi.hoisted(() => vi.fn<(path: string) => void>());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: vi.fn() }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: vi.fn() }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: vi.fn() }));

const bakery: NewPageDraft = { id: "bakery", title: "Padaria", ready: true };
const studio: NewPageDraft = { id: "studio", title: "Ateliê", ready: true };
const publicationOf = (chosen?: string) => <PublishNewPage categories={[]} surface="home" chosenDraftId={chosen} />;

function keep(draft: NewPageDraft) {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify(draft));
  window.dispatchEvent(new StorageEvent("storage"));
}
const seeFirst = () => screen.queryByRole("heading", { name: "Antes, veja a página de Ateliê" });
const publish = () => screen.queryByRole("button", { name: "Publicar minha página" });
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  window.location.hash = "";
});

test("a page that another tab put in place of this one is seen before it is published", async () => {
  keep(bakery);
  render(publicationOf("bakery"));
  await userEvent.click(publish()!);
  act(() => keep(studio));
  await waitFor(() => expect(seeFirst()).toHaveFocus());
  expect(screen.getByRole("link", { name: "Ver a página" })).toHaveAttribute("href", "/crie-sua-pagina?entrada=home");
  expect(publish()).not.toBeInTheDocument();
});

test.each([
  ["whose questions were not finished", { ...studio, ready: false }, "studio"],
  ["that the address does not name", studio, undefined],
])("a page %s is not published", (_case, draft, chosen) => {
  keep(draft);
  render(publicationOf(chosen));
  expect(seeFirst()).toBeVisible();
  expect(publish()).not.toBeInTheDocument();
});

test("another name typed in the mural does not take the step nor the publication of the first page", async () => {
  keep({ ...bakery, contacts: [], description: "" });
  window.location.hash = "#publicar:bakery";
  render(<AuthContext.Provider value={authContextFixture({})}><BusinessPagePreview origin="https://www.test" surface="home" /></AuthContext.Provider>);
  render(publicationOf("bakery"));
  expect(screen.getByRole("heading", { name: "Falta pouco para publicar" })).toBeVisible();
  act(() => nameNewPage(" padaria "));
  expect(publish()).toBeVisible();
  act(() => nameNewPage("Ateliê"));
  expect(screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Ateliê");
  expect(seeFirst()).toBeVisible();
});

test("the account opened for one page leads to its publication, even if another tab changes the page meanwhile", async () => {
  let accountReady: (() => void) | undefined;
  const openLoginModal = (then?: () => void) => void (accountReady = then);
  keep(bakery);
  render(
    <AuthContext.Provider value={authContextFixture({})}>
      <LoginModalContext.Provider value={{ openLoginModal } as never}>
        <BusinessPagePreview origin="https://www.test" surface="home" />
      </LoginModalContext.Provider>
    </AuthContext.Provider>,
  );
  await press("Gostei, quero publicar grátis");
  await press("Criar a conta ou entrar");
  act(() => keep(studio));
  accountReady!();
  expect(push).toHaveBeenCalledWith("/crie-sua-pagina/publicar?entrada=home&rascunho=bakery");
});
