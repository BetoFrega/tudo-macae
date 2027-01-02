// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browserLocks } from "./browserLocksFixture";
import { PublishNewPage } from "./PublishNewPage";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), upload: vi.fn(), read: vi.fn(), requestType: vi.fn() }));
vi.mock("@/features/business-type-request/actions", () => ({ requestBusinessType: mocks.requestType }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: mocks.create }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: mocks.read }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: mocks.upload }));

const draftKey = "tudo-macae:page-draft:v1:novo";
const categories = [{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }] }];
let answerUpload: (result: unknown) => void;

/** One tab publishes and its photo is on the way; the other, opened on the same draft, shows the page as published. */
async function publishWithSlowPhoto() {
  const draft = { id: "draft", ready: true, title: "Bolos da Ana", description: "Bolos caseiros", contacts: [{ number: "22999998888", isWhatsapp: true }], photo: `data:image/jpeg;base64,${btoa("foto")}` };
  window.localStorage.setItem(draftKey, JSON.stringify(draft));
  const [publishing, other] = [1, 2].map(() => within(render(<PublishNewPage categories={categories} surface="home" chosenDraftId="draft" />).container)) as [ReturnType<typeof within>, ReturnType<typeof within>];
  await userEvent.selectOptions(publishing.getByRole("combobox"), "Bolos");
  await userEvent.click(publishing.getByRole("button", { name: "Publicar minha página" }));
  expect(await other.findByText("A sua foto está sendo enviada em outra aba.")).toBeVisible();
  return { publishing, other };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator) as Navigator, { locks: browserLocks() }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  mocks.create.mockResolvedValue({ success: true, profileId: "profile", revision: 1 });
  mocks.upload.mockImplementation(() => new Promise(resolve => answerUpload = resolve));
});
afterEach(() => vi.unstubAllGlobals());

test("while a tab sends the photo, another one offers neither to skip nor to send it, and then shows the page", async () => {
  const { publishing, other } = await publishWithSlowPhoto();
  expect(publishing.getByRole("button", { name: "Publicando…" })).toBeDisabled();
  expect(other.queryByRole("button")).not.toBeInTheDocument();

  await act(async () => answerUpload({ success: true }));
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(other.getByRole("heading", { name: "Sua página já está publicada" })).toBeVisible();
  expect(other.queryByRole("button")).not.toBeInTheDocument();
  expect(other.queryByRole("alert")).not.toBeInTheDocument();
});

test("when the photo does not arrive, the other tab can skip it, but not while it is sent again", async () => {
  const { publishing, other } = await publishWithSlowPhoto();
  await act(async () => answerUpload({ success: false, error: "Sem conexão." }));
  await other.findByRole("button", { name: "Deixar sem foto" });
  const kept = JSON.parse(window.localStorage.getItem(draftKey)!) as object;
  expect(Object.keys(kept).toSorted()).toEqual(["expiresAt", "id", "photo", "published", "ready", "title"]);

  await userEvent.click(await publishing.findByRole("button", { name: "Enviar a foto" }));
  expect(await other.findByText("A sua foto está sendo enviada em outra aba.")).toBeVisible();
  expect(other.queryByRole("button")).not.toBeInTheDocument();
  expect(publishing.getByRole("button", { name: "Enviando a foto…" })).toBeDisabled();

  await act(async () => answerUpload({ success: false, error: "Sem conexão." }));
  await userEvent.click(await other.findByRole("button", { name: "Deixar sem foto" }));
  expect(window.localStorage.getItem(draftKey)).toBeNull();
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido?origem=previa");
  expect(screen.queryByRole("button", { name: "Enviar a foto" })).not.toBeInTheDocument();
});

test("another tab sends the photo again as the latest upload of the first one", async () => {
  const { publishing, other } = await publishWithSlowPhoto();
  mocks.read.mockResolvedValue({ id: "profile", revision: 2 });
  await act(async () => answerUpload({ success: false, reason: "conflict", error: "O conteúdo mudou." }));
  await act(async () => answerUpload({ success: false, error: "Sem conexão." }));
  await publishing.findByRole("button", { name: "Enviar a foto" });

  await userEvent.click(await other.findByRole("button", { name: "Enviar a foto" }));
  const uploads = mocks.upload.mock.calls.map(([, revision, form]) => [revision, (form as FormData).get("uploadId")]);
  expect(uploads.map(([revision]) => revision as number)).toEqual([1, 2, 2]);
  expect(uploads[2]).toEqual(uploads[1]);
});

test.each([
  ["the actions that another tab takes away", "Deixar sem foto", "Sua página já está publicada"],
  ["another part of the page", "Mudar texto, contato ou foto", "Mudar texto, contato ou foto"],
])("keyboard focus on %s is not lost", async (_place, focused, expected) => {
  const { publishing, other } = await publishWithSlowPhoto();
  await act(async () => answerUpload({ success: false, error: "Sem conexão." }));
  const send = await publishing.findByRole("button", { name: "Enviar a foto" });
  (await other.findByText(focused)).focus();
  await act(async () => send.click());
  expect(await other.findByText("A sua foto está sendo enviada em outra aba.")).toBeVisible();
  expect(other.getByText(expected)).toHaveFocus();
  await act(async () => answerUpload({ success: true }));
  expect(other.getByText(expected)).toHaveFocus();
});

test("says the type request was lost on the screen that still waits for the photo", async () => {
  mocks.requestType.mockResolvedValue(false);
  mocks.upload.mockResolvedValue({ success: false, error: "Sem conexão." });
  window.localStorage.setItem(draftKey, JSON.stringify({ id: "draft", ready: true, title: "Bolos da Ana", contacts: [{ number: "22999998888", isWhatsapp: true }], photo: `data:image/jpeg;base64,${btoa("foto")}` }));
  render(<PublishNewPage categories={categories} surface="home" chosenDraftId="draft" canRequestType />);
  await userEvent.selectOptions(screen.getByLabelText("Que tipo de negócio é o seu?"), "Bolos");
  await userEvent.type(screen.getByLabelText("Não achou o seu tipo? Diga qual é (opcional)"), "trufas");
  await userEvent.click(screen.getByRole("button", { name: "Publicar minha página" }));

  expect(await screen.findByText(/Não recebemos o pedido do tipo “trufas”.*Sem conexão\./u)).toBeVisible();
});
