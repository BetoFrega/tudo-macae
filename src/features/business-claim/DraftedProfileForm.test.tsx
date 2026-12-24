// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { categories, mocks } from "@/features/advertiser-profile/components/AdvertiserProfileFormMocks";
import * as image from "@tudomacae/media/imageProcessing";
import { DraftedProfileForm } from "./DraftedProfileForm";

const key = "tudo-macae:page-draft:v1:business";
const page = { title: "Café com Arte", description: "Texto de hoje", contacts: [{ number: "2227591234", isWhatsapp: false }], activityAreas: [], revision: 3 };
const open = () => render(<DraftedProfileForm profileId="business" initialData={page} categories={categories} identityTypes={{ current: "business", personalAvailable: true }} />);
const description = () => screen.getByRole("textbox", { name: /^Descrição/u });

beforeEach(() => {
  mocks.update.mockReset();
  mocks.push.mockReset();
  window.localStorage.setItem(key, JSON.stringify({ description: "Cafés e bolos", photo: `data:image/jpeg;base64,${btoa("foto")}` }));
});

test("saving publishes the draft with what it did not change, then forgets it", async () => {
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  mocks.upload.mockResolvedValue({ success: true });
  open();
  expect(description()).toHaveValue("Cafés e bolos");
  expect(screen.getByRole("textbox", { name: "Número de contato 1" })).toHaveValue("(22) 2759-1234");
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/business/concluido?origem=rascunho"));
  expect((mocks.update.mock.calls[0]![1] as FormData).get("description")).toBe("Cafés e bolos");
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(window.localStorage).toHaveLength(0);
  expect(description()).toHaveValue("Cafés e bolos");
});

test("a refused save keeps the draft", async () => {
  mocks.update.mockRejectedValue(new Error("offline"));
  open();
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(await screen.findByText(/Não foi possível salvar agora/u)).toBeVisible();
  expect(window.localStorage).toHaveLength(1);
});

test("when the photo fails, only it stays kept, and the draft counts as published once it arrives", async () => {
  mocks.capture.mockClear();
  const published = () => mocks.capture.mock.calls.filter(([name]) => name === "business_claim_preview_draft_published");
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  mocks.upload.mockResolvedValueOnce({ success: false, reason: "upload_failed", error: "tente de novo" }).mockResolvedValue({ success: true });
  open();
  await userEvent.clear(description());
  await userEvent.type(description(), "Texto revisado");
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(await screen.findByText(/a foto não foi enviada/u)).toBeVisible();
  expect(description()).toHaveValue("Texto revisado");
  expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual({ photo: expect.any(String) });
  expect(screen.queryByRole("button", { name: "Apagar o que escrevi" })).not.toBeInTheDocument();
  expect(published()).toHaveLength(0);

  await userEvent.click(screen.getByRole("button", { name: "Tentar enviar foto novamente" }));
  await waitFor(() => expect(published()).toHaveLength(1));
  expect(window.localStorage).toHaveLength(0);
});

test("a photo chosen in the form takes the place of the drafted one when its upload fails", async () => {
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  mocks.upload.mockResolvedValue({ success: false, reason: "upload_failed", error: "tente de novo" });
  const other = new File(["outra foto"], "outra.jpg", { type: "image/jpeg" });
  vi.mocked(image.validateImageFile).mockReturnValue({ isValid: true });
  vi.mocked(image.processImage).mockResolvedValue(other);
  const chosen = "data:image/jpeg;base64,outra";
  vi.stubGlobal("FileReader", class {
    result = chosen;
    onloadend: (() => void) | null = null;
    readAsDataURL() {
      this.onloadend?.();
    }
  });
  const { container } = open();
  await userEvent.upload(container.querySelector<HTMLInputElement>("input[type=file]")!, other);
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(await screen.findByText(/a foto não foi enviada/u)).toBeVisible();
  expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual({ photo: chosen });
  vi.unstubAllGlobals();
});

test("the draft cannot be erased while it is being published", async () => {
  mocks.update.mockReturnValue(new Promise(() => {}));
  open();
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(screen.getByRole("button", { name: "Apagar o que escrevi" })).toBeDisabled();
});

test("erasing the draft, once confirmed, brings back what the page has today and says so", async () => {
  open();
  await userEvent.click(screen.getByRole("button", { name: "Apagar o que escrevi" }));
  expect(window.localStorage).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Apagar" }));

  expect(description()).toHaveValue("Texto de hoje");
  expect(window.localStorage).toHaveLength(0);
  await waitFor(() => expect(screen.getByText(/^Apagamos o que você escreveu/u)).toHaveFocus());
});

test("what the owner is editing stays when another tab takes the stored draft away", async () => {
  open();
  await userEvent.type(description(), " caseiros");
  act(() => {
    window.localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

  expect(description()).toHaveValue("Cafés e bolos caseiros");
});

test("what the owner is editing stays when another tab writes a draft", async () => {
  window.localStorage.clear();
  open();
  await userEvent.type(description(), " e bolos");
  act(() => {
    window.localStorage.setItem(key, JSON.stringify({ description: "De outra aba" }));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

  expect(description()).toHaveValue("Texto de hoje e bolos");
});
