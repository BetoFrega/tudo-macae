// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { changePageDraft } from "@/features/business-claim/pageDraft";
import posthog from "@/integrations/analytics/posthog";
import { AuthContext } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { BusinessPagePreview } from "./BusinessPagePreview";
import { browserLocks } from "./browserLocksFixture";
import { nameNewPage, type NewPageDraft } from "./newPageDraft";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));

const draftKey = "tudo-macae:page-draft:v1:novo";
const bakery: NewPageDraft = { id: "bakery", title: "Padaria", description: "Pães", ready: true };
const bakeryWithPhotoLeft: NewPageDraft = { ...bakery, photo: "data:image/jpeg;base64,", published: { profileId: "profile", revision: 1, uploadId: "upload" } };
const keep = (draft: NewPageDraft) => window.localStorage.setItem(draftKey, JSON.stringify(draft));
const kept = () => JSON.parse(window.localStorage.getItem(draftKey) ?? "null") as NewPageDraft;
/** What another tab does when the first page's photo arrives. */
const finishFirstPage = () => act(async () => {
  window.localStorage.removeItem(draftKey);
  window.dispatchEvent(new StorageEvent("storage", { key: draftKey, newValue: null }));
});
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

function open() {
  render(<AuthContext.Provider value={authContextFixture({})}><BusinessPagePreview origin="https://www.test" surface="home" /></AuthContext.Provider>);
}

function openAfterTyping(name: string) {
  nameNewPage(name);
  open();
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

test.each([
  ["while the choice is open", async () => {
    open();
    await finishFirstPage();
  }],
  ["before the preview opens", async () => {
    await finishFirstPage();
    open();
  }],
])("when the photo arrives %s, the new page starts with the typed name", async (_moment, arrive) => {
  keep(bakeryWithPhotoLeft);
  nameNewPage("Ateliê");
  await arrive();
  expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Ateliê");
  expect(kept()).toEqual({ id: expect.not.stringMatching("bakery") as string, title: "Ateliê", expiresAt: expect.any(Number) as number });
});

/** The other tab already started the page with the name that waited, so this one reads the new draft without starting it. */
const startWaitingPageElsewhere = () => act(async () => {
  window.localStorage.removeItem("tudo-macae:page-draft:v1:novo-em-espera");
  keep({ id: "studio", title: "Ateliê" });
  window.dispatchEvent(new StorageEvent("storage", { key: draftKey }));
});

describe.each([["this tab", finishFirstPage], ["another tab", startWaitingPageElsewhere]])("a page that %s starts by itself", (_tab, start) => {
  test.each(["#foto:bakery", "#pagina:bakery", "#publicar:bakery"])("asks for the name when the address still has %s of the first one", async (address) => {
    window.location.hash = address;
    keep(bakeryWithPhotoLeft);
    openAfterTyping("Ateliê");
    vi.mocked(posthog.capture).mockClear();
    await start();
    expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Ateliê");
    expect(posthog.capture).not.toHaveBeenCalled();
    await press("Continuar");
    expect(await screen.findByRole("heading", { name: "Qual é o seu WhatsApp?" })).toBeVisible();
  });
});

test("when another tab finishes the new page, this one shows that page instead of the step it had for the first one", async () => {
  window.location.hash = "#publicar:bakery";
  keep(bakeryWithPhotoLeft);
  openAfterTyping("Ateliê");
  await startWaitingPageElsewhere();
  keep({ id: "studio", title: "Ateliê", ready: true });
  await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: draftKey })));
  expect(await screen.findByRole("heading", { name: "Esta é a sua página" })).toBeVisible();
});

test.each([
  ["another draft", "#publicar:bakery", "Esta é a sua página"],
  ["the same draft", "#publicar:studio", "Falta pouco para publicar"],
])("a step restored with the address of %s", (_case, address, title) => {
  window.location.hash = address;
  keep({ id: "studio", title: "Ateliê", ready: true });
  open();
  expect(screen.getByRole("heading", { name: title })).toBeVisible();
});

test("while another tab sends the photo, no page can take the place of the first one", async () => {
  const locks = browserLocks();
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { locks }));
  try {
    let finish = () => undefined as void;
    void locks.request("tudo-macae:page-photo:bakery", () => new Promise<void>(resolve => finish = resolve));
    keep(bakeryWithPhotoLeft);
    openAfterTyping("Ateliê");
    expect(await screen.findByText("A sua foto está sendo enviada em outra aba.")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await act(async () => finish());
    await press("Começar a página de Ateliê");
    expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Ateliê");
  }
  finally { vi.unstubAllGlobals(); }
});

describe("30 days after the other name was typed", () => {
  const day = 24 * 60 * 60 * 1000;
  const nameField = () => screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?");
  const comeBack = () => act(async () => void window.dispatchEvent(new Event("focus")));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The first page's publication, recorded on day 29, gives its draft 30 more days. */
  function publishFirstPageOnDay29() {
    vi.setSystemTime(Date.now() + 29 * day);
    changePageDraft<NewPageDraft>("novo", { ...bakeryWithPhotoLeft, expiresAt: Date.now() + 30 * day });
  }

  test("the name goes away with an untouched draft", async () => {
    keep({ ...bakery, expiresAt: Date.now() + 30 * day });
    openAfterTyping("Ateliê");
    vi.setSystemTime(Date.now() + 31 * day);
    await comeBack();
    expect(nameField()).toHaveValue("");
    expect(kept()).toBeNull();
  });

  test("the name goes away alone when the first page was published meanwhile", async () => {
    keep(bakery);
    openAfterTyping("Ateliê");
    await act(async () => publishFirstPageOnDay29());
    const { expiresAt } = kept();
    vi.setSystemTime(Date.now() + 2 * day);
    await comeBack();
    expect(screen.getByRole("heading", { name: "Sua página já está publicada" })).toBeVisible();
    expect(kept()).toEqual({ ...bakeryWithPhotoLeft, expiresAt });
  });

  test("a page started from the name, after the first one's photo arrived, keeps the name's own 30 days", async () => {
    keep(bakery);
    openAfterTyping("Ateliê");
    const typedUntil = Date.now() + 30 * day;
    await act(async () => publishFirstPageOnDay29());
    await finishFirstPage();
    expect(nameField()).toHaveValue("Ateliê");
    expect(kept().expiresAt).toBeLessThanOrEqual(typedUntil);
    vi.setSystemTime(Date.now() + 2 * day);
    await comeBack();
    expect(nameField()).toHaveValue("");
    expect(kept()).toBeNull();
  });
});

test.each([["Pa", "Continuar a página de Pa"], ["", "Continuar a página anterior"]])("a kept name cut to “%s” still asks before anything changes", (title, goOn) => {
  keep({ ...bakery, title });
  openAfterTyping("Ateliê");
  expect(screen.getByRole("button", { name: goOn })).toBeVisible();
  expect(kept()).toMatchObject({ id: "bakery", title, description: "Pães" });
});

test("the same name written another way corrects a draft that only has a name", () => {
  keep({ id: "bakery", title: "padaria", reached: "foto" });
  nameNewPage("Padaria");
  expect(kept()).toMatchObject({ id: "bakery", title: "Padaria", reached: "foto" });
});

test.each([
  ["the same name", bakery, " padaria "],
  ["a draft with only a name", { id: "bakery", title: "Padaria" }, "Ateliê"],
])("%s asks nothing", (_case, draft, typed) => {
  keep(draft);
  openAfterTyping(typed);
  expect(screen.queryByText(/começou outra página/u)).not.toBeInTheDocument();
});
