// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { PublishNewPage } from "./PublishNewPage";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), upload: vi.fn(), capture: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("posthog-js", () => ({ default: { capture: mocks.capture } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: mocks.create }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: mocks.upload }));

const categories = [{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }, { id: "old", name: "Antiga", isActive: false }] }];
const draftKey = "tudo-macae:page-draft:v1:novo";
const whatsapp = { number: "22999998888", isWhatsapp: true };

function open(draft: Record<string, unknown>) {
  window.localStorage.setItem(draftKey, JSON.stringify({ title: "Bolos da Ana", ...draft }));
  return render(<PublishNewPage categories={categories} surface="home" />);
}
const publish = () => userEvent.click(screen.getByRole("button", { name: "Publicar minha página" }));
const chooseCakes = () => userEvent.selectOptions(screen.getByLabelText("Que tipo de negócio é o seu?"), "Bolos");
const sent = (attempt: number) => Object.fromEntries(mocks.create.mock.calls[attempt]![0] as FormData);

beforeEach(() => {
  vi.resetAllMocks();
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
    identityType: "business", operationId: expect.any(String), title: "Bolos da Ana", description: "Bolos caseiros",
    contacts: JSON.stringify([whatsapp]), activityAreas: JSON.stringify([{ categoryId: "food", subcategoryId: "cakes" }]),
  });
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido");
  expect(window.localStorage.getItem(draftKey)).toBeNull();
  expect(mocks.capture.mock.calls).toEqual([
    ["advertiser_profile_created", { contact_count: 1, has_new_photo: false, source_surface: "home", cta_variant: "page_preview" }],
    ["business_page_preview_published", { source_surface: "home", business_id: "profile" }],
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

test("a photo that did not arrive can be sent again to the page already published", async () => {
  mocks.upload.mockResolvedValueOnce({ success: false, error: "Sem conexão." }).mockResolvedValueOnce({ success: true });
  open({ contacts: [whatsapp], photo: `data:image/jpeg;base64,${btoa("foto")}` });
  await chooseCakes();
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("a foto não foi enviada: Sem conexão.");
  expect(mocks.push).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Enviar a foto de novo" }));
  expect(mocks.create).toHaveBeenCalledOnce();
  expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/profile/concluido");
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
  const form = <PublishNewPage categories={categories} surface="home" />;
  const rewrite = (draft: Record<string, unknown>) => {
    window.localStorage.setItem(draftKey, JSON.stringify(draft));
    window.dispatchEvent(new StorageEvent("storage"));
  };
  window.localStorage.setItem(draftKey, JSON.stringify({ title: "Nome antigo" }));
  const { rerender } = render(<Activity>{form}</Activity>);
  expect(screen.getByLabelText("Telefone para o cliente falar com você")).toBeVisible();
  rerender(<Activity mode="hidden">{form}</Activity>);
  rewrite({ ...JSON.parse(window.localStorage.getItem(draftKey)!) as object, title: "Nome novo", contacts: [whatsapp] });
  rerender(<Activity>{form}</Activity>);
  expect(screen.queryByLabelText("Telefone para o cliente falar com você")).not.toBeInTheDocument();
  await chooseCakes();
  await publish();
  expect(sent(0)).toMatchObject({ title: "Nome novo", contacts: JSON.stringify([whatsapp]) });

  rerender(<Activity mode="hidden">{form}</Activity>);
  rewrite({ title: "Outro negócio", contacts: [whatsapp] });
  rerender(<Activity>{form}</Activity>);
  await chooseCakes();
  await publish();
  expect(sent(1).title).toBe("Outro negócio");
  expect(sent(1).operationId).not.toBe(sent(0).operationId);
});

test("without a draft in this browser, offers to start", () => {
  render(<PublishNewPage categories={categories} surface="home" />);
  expect(screen.getByRole("link", { name: "Começar" })).toHaveAttribute("href", "/crie-sua-pagina?entrada=home");
});
