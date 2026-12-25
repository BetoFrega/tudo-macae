// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { AuthContext } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { BusinessPagePreview } from "./BusinessPagePreview";
import { nameNewPage, type NewPageDraft } from "./newPageDraft";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));

const draftKey = "tudo-macae:page-draft:v1:novo";
const bakery: NewPageDraft = { id: "bakery", title: "Padaria", description: "Pães", ready: true };
const bakeryWithPhotoLeft: NewPageDraft = { ...bakery, photo: "data:image/jpeg;base64,", published: { profileId: "profile", revision: 1, uploadId: "upload" } };
const keep = (draft: NewPageDraft) => window.localStorage.setItem(draftKey, JSON.stringify(draft));
const kept = () => JSON.parse(window.localStorage.getItem(draftKey) ?? "null") as NewPageDraft;
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

function openAfterTyping(name: string) {
  nameNewPage(name);
  render(<AuthContext.Provider value={authContextFixture({})}><BusinessPagePreview origin="https://www.test" surface="home" /></AuthContext.Provider>);
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.clear();
  window.location.hash = "";
});

test("another name starts a page of its own, with nothing from the first business", async () => {
  keep(bakery);
  openAfterTyping("Ateliê");
  expect(kept()).toMatchObject({ title: "Padaria", description: "Pães" });
  await press("Começar a página de Ateliê");
  expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Ateliê");
  expect(kept()).toEqual({ id: expect.not.stringMatching("bakery") as string, title: "Ateliê", expiresAt: expect.any(Number) as number });
});

test("the first page can go on as it was, or with the new name", async () => {
  keep(bakery);
  openAfterTyping("Padaria Central");
  await press("É o mesmo negócio: mudar o nome para Padaria Central");
  expect(await screen.findByRole("heading", { name: "Esta é a sua página" })).toHaveFocus();
  expect(kept()).toMatchObject({ id: "bakery", title: "Padaria Central", description: "Pães" });
});

test("a page waiting for its photo is offered next to the new one", async () => {
  keep(bakeryWithPhotoLeft);
  openAfterTyping("Ateliê");
  expect(screen.getByRole("heading", { name: "Falta enviar a foto de Padaria" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Começar a página de Ateliê" })).toBeVisible();
  await press("Cuidar da foto de Padaria");
  expect(screen.getByRole("heading", { name: "Sua página já está publicada" })).toBeVisible();
  expect(kept()).toMatchObject(bakeryWithPhotoLeft);
});

test("a choice about a draft that another tab replaced changes nothing", async () => {
  keep(bakery);
  openAfterTyping("Ateliê");
  keep({ ...bakery, id: "garage", title: "Oficina" });
  await press("Começar a página de Ateliê");
  expect(kept()).toMatchObject({ id: "garage", title: "Oficina" });
});

test("a draft that another tab published asks again, now about its photo", async () => {
  keep(bakery);
  openAfterTyping("Ateliê");
  keep({ ...kept(), ...bakeryWithPhotoLeft });
  await press("Começar a página de Ateliê");
  expect(await screen.findByRole("heading", { name: "Falta enviar a foto de Padaria" })).toBeVisible();
  expect(kept()).toMatchObject(bakeryWithPhotoLeft);
});

test("when the photo arrives from another tab, the new page starts with the typed name", async () => {
  keep(bakeryWithPhotoLeft);
  openAfterTyping("Ateliê");
  const { expiresAt } = kept();
  window.localStorage.clear();
  await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: draftKey, newValue: null })));
  expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Ateliê");
  expect(kept()).toEqual({ id: expect.not.stringMatching("bakery") as string, title: "Ateliê", expiresAt });
});

test("after 30 days without an answer, the typed name goes away with the draft", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    keep(bakery);
    openAfterTyping("Ateliê");
    vi.setSystemTime(Date.now() + 31 * 24 * 60 * 60 * 1000);
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("");
    expect(kept()).toBeNull();
  }
  finally { vi.useRealTimers(); }
});

test.each([["Pa", "Continuar a página de Pa"], ["", "Continuar a página anterior"]])("a kept name cut to “%s” still asks before anything changes", (title, goOn) => {
  keep({ ...bakery, title });
  openAfterTyping("Ateliê");
  expect(screen.getByRole("button", { name: goOn })).toBeVisible();
  expect(kept()).toMatchObject({ id: "bakery", title, description: "Pães" });
});

test.each([
  ["the same name", bakery, " padaria "],
  ["a draft with only a name", { id: "bakery", title: "Padaria" }, "Ateliê"],
])("%s asks nothing", (_case, draft, typed) => {
  keep(draft);
  openAfterTyping(typed);
  expect(screen.queryByText(/começou outra página/u)).not.toBeInTheDocument();
});
