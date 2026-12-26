// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { PublishNewPage } from "./PublishNewPage";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), upload: vi.fn(), read: vi.fn(), capture: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: mocks.capture } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: mocks.create }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: mocks.read }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: mocks.upload }));

const categories = [{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }, { id: "old", name: "Antiga", isActive: false }] }];
const draftKey = "tudo-macae:page-draft:v1:novo";
const draftId = "11111111-1111-4111-8111-111111111111";
const whatsapp = { number: "22999998888", isWhatsapp: true };
function open(draft: Record<string, unknown>) {
  window.localStorage.setItem(draftKey, JSON.stringify({ id: draftId, title: "Bolos da Ana", ready: true, ...draft }));
  return render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} />);
}
/** What another tab, or this one before the person came back, keeps. */
function rewrite(draft: Record<string, unknown>) {
  window.localStorage.setItem(draftKey, JSON.stringify(draft));
  window.dispatchEvent(new StorageEvent("storage"));
}
const publish = () => userEvent.click(screen.getByRole("button", { name: "Publicar minha página" }));
const chooseCakes = () => userEvent.selectOptions(screen.getByLabelText("Que tipo de negócio é o seu?"), "Bolos");
const sent = (attempt: number) => Object.fromEntries(mocks.create.mock.calls[attempt]![0] as FormData);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.startsWith("/api/negocios/sem-dono") ? [] : { area: null })));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.localStorage.clear();
  mocks.create.mockResolvedValue({ success: true, profileId: "profile", revision: 1 });
});

test("publishes what was written, asking only the type, and erases the draft", async () => {
  open({ description: "Bolos caseiros", contacts: [whatsapp] });
  expect(screen.queryByRole("option", { name: "Antiga" })).not.toBeInTheDocument();
  await publish();
  expect(screen.getByRole("alert")).toHaveTextContent("Escolha o tipo de negócio.");
  expect(screen.getByLabelText("Que tipo de negócio é o seu?")).toHaveFocus();
  await chooseCakes();
  await publish();

  expect(mocks.create).toHaveBeenCalledOnce();
  expect(sent(0)).toEqual({
    identityType: "business", operationId: draftId, title: "Bolos da Ana", description: "Bolos caseiros",
    contacts: JSON.stringify([whatsapp]), activityAreas: JSON.stringify([{ categoryId: "food", subcategoryId: "cakes" }]),
  });
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido?origem=previa");
  expect(window.localStorage.getItem(draftKey)).toBeNull();
  expect(mocks.capture.mock.calls).toEqual([
    ["advertiser_profile_created", { contact_count: 1, has_new_photo: false, source_surface: "home", cta_variant: "page_preview" }],
    ["business_page_preview_published", { source_surface: "home", business_id: "profile", type_suggestion: "none" }],
  ]);
});

test("a person who skipped the phone gives a landline when publishing", async () => {
  open({});
  await chooseCakes();
  await publish();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Telefone para o cliente falar com você")).toHaveFocus();
  await userEvent.keyboard("2227591234");
  await publish();
  expect(sent(0).contacts).toBe(JSON.stringify([{ number: "2227591234", isWhatsapp: false }]));
});

test("a publication without an answer keeps the draft, and the next attempt cannot create a second page", async () => {
  mocks.create.mockRejectedValueOnce(new Error("offline"));
  open({ contacts: [whatsapp] });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("Não conseguimos publicar agora.");
  expect(window.localStorage.getItem(draftKey)).toContain("Bolos da Ana");

  mocks.create.mockResolvedValueOnce({ success: false, outcome: "already_created", profileId: "profile" });
  await publish();
  expect(sent(1).operationId).toBe(sent(0).operationId);
  expect(await screen.findByRole("heading", { name: "Sua página já está publicada" })).toHaveFocus();
  expect(screen.getByRole("link", { name: "Mudar texto, contato ou foto" })).toHaveAttribute("href", "/minha-conta/perfis/profile/editar");
});

const photo = `data:image/jpeg;base64,${btoa("foto")}`;

test("a photo that did not arrive can be sent again after a reload, as the same upload", async () => {
  mocks.upload.mockResolvedValueOnce({ success: false, error: "Sem conexão." }).mockResolvedValueOnce({ success: true });
  const first = open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("A foto não foi enviada: Sem conexão.");
  expect(mocks.push).not.toHaveBeenCalled();
  first.unmount();

  render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} />);
  await userEvent.click(screen.getByRole("button", { name: "Enviar a foto" }));
  expect(mocks.create).toHaveBeenCalledOnce();
  const uploads = mocks.upload.mock.calls.map(([profileId, revision, form]) => [profileId, revision, (form as FormData).get("uploadId")]);
  expect(uploads[1]).toEqual(uploads[0]);
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido?origem=previa");
  expect(window.localStorage.getItem(draftKey)).toBeNull();
});

test("a page created by an attempt whose answer was lost still gets the photo", async () => {
  mocks.create.mockResolvedValueOnce({ success: false, outcome: "already_created", profileId: "profile" });
  mocks.upload.mockResolvedValueOnce({ success: false, error: "Sem conexão." }).mockResolvedValueOnce({ success: true });
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("A foto não foi enviada: Sem conexão.");
  expect(window.localStorage.getItem(draftKey)).toContain(photo);

  await userEvent.click(screen.getByRole("button", { name: "Enviar a foto" }));
  expect(mocks.upload.mock.calls.map(([profileId, revision]) => [profileId, revision])).toEqual([["profile", 1], ["profile", 1]]);
  expect(await screen.findByRole("alert")).toHaveTextContent("com as respostas daquela hora");
  expect(window.localStorage.getItem(draftKey)).toBeNull();
});

/** What this tab sees when another one erases the draft. */
function eraseElsewhere(notify = true) {
  window.localStorage.removeItem(draftKey);
  if (notify) window.dispatchEvent(new StorageEvent("storage"));
}

test("answers erased in another tab are not published, even before this tab hears of it", async () => {
  open({ contacts: [whatsapp] });
  await chooseCakes();
  eraseElsewhere(false);
  await publish();
  expect(mocks.create).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Começar" })).toBeVisible();
});

test("a phone removed in another tab is asked for again, and the other answers go as that tab left them", async () => {
  open({ contacts: [whatsapp] });
  await chooseCakes();
  window.localStorage.setItem(draftKey, JSON.stringify({ id: draftId, title: "Nome novo", ready: true, contacts: [] }));
  await publish();
  expect(screen.getByLabelText("Telefone para o cliente falar com você")).toHaveFocus();
  await userEvent.keyboard("2227591234");
  await publish();
  expect(sent(0)).toMatchObject({ title: "Nome novo", contacts: JSON.stringify([{ number: "2227591234", isWhatsapp: false }]) });
});

test("a photo erased in another tab after it failed to arrive is no longer offered", async () => {
  mocks.upload.mockResolvedValueOnce({ success: false, error: "Sem conexão." });
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("button", { name: "Enviar a foto" })).toBeVisible();
  act(() => eraseElsewhere());
  expect(screen.queryByRole("button", { name: "Enviar a foto" })).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a photo erased in another tab is not sent, even before this tab hears of it", async () => {
  mocks.upload.mockResolvedValueOnce({ success: false, error: "Sem conexão." });
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  await screen.findByRole("button", { name: "Enviar a foto" });
  eraseElsewhere(false);
  await userEvent.click(screen.getByRole("button", { name: "Enviar a foto" }));
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido?origem=previa");
});

test.each([
  ["the page is created", () => mocks.create.mockImplementationOnce(async () => {
    eraseElsewhere();
    return { success: true, profileId: "profile", revision: 1 };
  }), 0],
  ["the changed page is read", () => {
    mocks.upload.mockResolvedValueOnce(conflict);
    mocks.read.mockImplementationOnce(async () => {
      eraseElsewhere();
      return { id: "profile", revision: 2 };
    });
  }, 1],
])("a photo erased in another tab while %s is not sent", async (_moment, arrange, uploads) => {
  arrange();
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido?origem=previa");
  expect(mocks.upload).toHaveBeenCalledTimes(uploads);
});

test("a photo without an answer is reported with the upload's id and nothing the person wrote", async () => {
  mocks.upload.mockRejectedValueOnce(new TypeError("offline"));
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("A foto não foi enviada. Tente de novo.");
  const uploadId = (mocks.upload.mock.calls[0]![2] as FormData).get("uploadId");
  expect(mocks.capture).toHaveBeenCalledWith("business_page_preview_publication_failed", {
    service: "browser", environment: expect.any(String) as string, release: expect.any(String) as string,
    outcome: "failed", operation: "send_photo", operationId: uploadId, profileId: "profile", errorType: "TypeError", route: "/crie-sua-pagina/publicar",
  });
});

const uploadedTo = () => mocks.upload.mock.calls.map(([, revision]) => revision as number);
const conflict = { success: false, reason: "conflict", error: "O conteúdo mudou." };

test("a photo goes to the page as it is after the person changed its text", async () => {
  mocks.upload.mockResolvedValueOnce(conflict).mockResolvedValueOnce({ success: true });
  mocks.read.mockResolvedValue({ id: "profile", revision: 2 });
  open({ contacts: [whatsapp], photo, published: { profileId: "profile", revision: 1, uploadId: "first" } });
  await userEvent.click(screen.getByRole("button", { name: "Enviar a foto" }));
  expect(uploadedTo()).toEqual([1, 2]);
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido?origem=previa");
});

test.each([
  ["the same answers", { success: true, profileId: "profile", revision: 2 }],
  ["other answers", { success: false, outcome: "already_created", profileId: "profile" }],
])("a page created with %s by a lost attempt keeps the photo it got since", async (_answers, answer) => {
  mocks.create.mockResolvedValueOnce(answer);
  mocks.upload.mockResolvedValueOnce(conflict);
  mocks.read.mockResolvedValue({ id: "profile", revision: 2, photoURL: "/outra.jpg" });
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("A sua página já tem uma foto.");
  expect(uploadedTo()).toEqual([1]);
  expect(window.localStorage.getItem(draftKey)).toBeNull();
});

test("a photo the site refuses is not offered again", async () => {
  mocks.upload.mockResolvedValueOnce({ success: false, reason: "invalid_photo", error: "Formato inválido." });
  open({ contacts: [whatsapp], photo });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("A foto não foi enviada: Formato inválido.");
  expect(screen.queryByRole("button", { name: "Enviar a foto" })).not.toBeInTheDocument();
  expect(window.localStorage.getItem(draftKey)).toBeNull();
});

test("two tabs that publish the same draft send one operation and count one publication", async () => {
  const answers: ((result: unknown) => void)[] = [];
  mocks.create.mockImplementation(() => new Promise(resolve => answers.push(resolve)));
  open({ contacts: [whatsapp] });
  render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} />);
  for (const type of screen.getAllByRole("combobox")) await userEvent.selectOptions(type, "Bolos");
  for (const button of screen.getAllByRole("button", { name: "Publicar minha página" })) await userEvent.click(button);
  await act(async () => answers.forEach(answer => answer({ success: true, profileId: "profile", revision: 1 })));
  expect([sent(0).operationId, sent(1).operationId]).toEqual([draftId, draftId]);
  expect(mocks.capture.mock.calls.map(([name]) => name as string)).toEqual(["advertiser_profile_created", "business_page_preview_published"]);
});

test("a publication that ends after another draft began leaves that draft in the browser", async () => {
  let answer: (result: unknown) => void = () => undefined;
  mocks.create.mockImplementation(() => new Promise(resolve => answer = resolve));
  open({ contacts: [whatsapp] });
  await chooseCakes();
  await publish();
  act(() => rewrite({ id: "later", title: "Outro negócio" }));
  await act(async () => answer({ success: true, profileId: "profile", revision: 1 }));
  expect(window.localStorage.getItem(draftKey)).toContain("Outro negócio");
});

test("a tap repeated after the publication does not publish again", async () => {
  open({ contacts: [whatsapp] });
  await chooseCakes();
  await userEvent.dblClick(screen.getByRole("button", { name: "Publicar minha página" }));
  expect(await screen.findByRole("heading", { name: "Sua página já está publicada" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Publicar minha página" })).not.toBeInTheDocument();
  expect(mocks.create).toHaveBeenCalledOnce();
});

test("answers changed while the router kept the form hidden are the ones published, and a later draft gets its own page", async () => {
  const formOf = (chosen: string) => <PublishNewPage categories={categories} surface="home" chosenDraftId={chosen} />;
  window.localStorage.setItem(draftKey, JSON.stringify({ id: draftId, title: "Nome antigo", ready: true }));
  const { rerender } = render(<Activity>{formOf(draftId)}</Activity>);
  expect(screen.getByLabelText("Telefone para o cliente falar com você")).toBeVisible();
  rerender(<Activity mode="hidden">{formOf(draftId)}</Activity>);
  rewrite({ id: draftId, title: "Nome novo", ready: true, contacts: [whatsapp] });
  rerender(<Activity>{formOf(draftId)}</Activity>);
  expect(screen.queryByLabelText("Telefone para o cliente falar com você")).not.toBeInTheDocument();
  await chooseCakes();
  await publish();
  expect(sent(0)).toMatchObject({ title: "Nome novo", contacts: JSON.stringify([whatsapp]) });

  rerender(<Activity mode="hidden">{formOf(draftId)}</Activity>);
  rewrite({ id: "later", title: "Outro negócio", ready: true, contacts: [whatsapp] });
  rerender(<Activity>{formOf("later")}</Activity>);
  await chooseCakes();
  await publish();
  expect(sent(1).title).toBe("Outro negócio");
  expect(sent(1).operationId).not.toBe(sent(0).operationId);
});

test("without a draft in this browser, offers to start", () => {
  render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} />);
  expect(screen.getByRole("link", { name: "Começar" })).toHaveAttribute("href", "/crie-sua-pagina?entrada=home");
});
