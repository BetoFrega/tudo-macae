// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { categories, mocks } from "@/features/advertiser-profile/components/AdvertiserProfileFormMocks";
import * as image from "@tudomacae/media/imageProcessing";
import { DraftedProfileForm } from "./DraftedProfileForm";

const key = "tudo-macae:page-draft:v1:business:op-7";
const page = { title: "Café com Arte", description: "Texto de hoje", contacts: [{ number: "2227591234", isWhatsapp: false }], activityAreas: [], revision: 3 };
const answer = (request: string | null) => vi.fn(async () => Response.json({ request }));
const open = async () => {
  const opened = render(<DraftedProfileForm profileId="business" initialData={page} categories={categories} identityTypes={{ current: "business", personalAvailable: true }} />);
  await waitFor(() => expect(description()).toBeVisible());
  return opened;
};
const description = () => screen.getByRole("textbox", { name: /^Descrição/u });

beforeEach(() => {
  vi.stubGlobal("fetch", answer("op-7"));
  mocks.update.mockReset();
  mocks.push.mockReset();
  window.localStorage.clear();
  window.localStorage.setItem(key, JSON.stringify({ description: "Cafés e bolos", photo: `data:image/jpeg;base64,${btoa("foto")}` }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("saving publishes the draft with what it did not change, then forgets it", async () => {
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  mocks.upload.mockResolvedValue({ success: true });
  await open();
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
  await open();
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(await screen.findByText(/Não foi possível salvar agora/u)).toBeVisible();
  expect(window.localStorage).toHaveLength(1);
});

const failed = { success: false, reason: "upload_failed", error: "tente de novo" };
const published = () => mocks.capture.mock.calls.filter(([name]) => name === "business_claim_preview_draft_published");
const keptPhoto = () => (JSON.parse(window.localStorage.getItem(key)!) as { photo: string }).photo;

/** The browser reads the chosen file as a preview named after it. */
async function choosePhoto(container: HTMLElement, name: string) {
  const file = new File([name], `${name}.jpg`, { type: "image/jpeg" });
  vi.mocked(image.validateImageFile).mockReturnValue({ isValid: true });
  vi.mocked(image.processImage).mockResolvedValue(file);
  vi.stubGlobal("FileReader", class {
    result = `data:image/jpeg;base64,${name}`;
    onloadend: (() => void) | null = null;
    readAsDataURL() {
      this.onloadend?.();
    }
  });
  await userEvent.upload(container.querySelector<HTMLInputElement>("input[type=file]")!, file);
}

test("when the photo fails, only the photo of the latest attempt stays kept, and the text counts as published once", async () => {
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  mocks.upload.mockResolvedValueOnce(failed).mockResolvedValueOnce(failed).mockResolvedValue({ success: true });
  const { container } = await open();
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));
  expect(await screen.findByText(/a foto não foi enviada/u)).toBeVisible();
  expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual({ photo: expect.any(String) });
  expect(screen.queryByRole("button", { name: "Apagar o que escrevi" })).not.toBeInTheDocument();

  await choosePhoto(container, "outra");
  await userEvent.click(screen.getByRole("button", { name: "Tentar enviar foto novamente" }));
  await waitFor(() => expect(keptPhoto()).toBe("data:image/jpeg;base64,outra"));

  await userEvent.click(await screen.findByRole("button", { name: "Tentar enviar foto novamente" }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  expect(window.localStorage).toHaveLength(0);
  expect(published()).toHaveLength(1);
});

test("a photo that fails and that the browser has no room to keep warns that leaving the screen loses it", async () => {
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  mocks.upload.mockResolvedValue(failed);
  await open();
  const refusal = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(await screen.findByText(/a foto não foi enviada.*vai precisar escolher a foto de novo/u)).toBeVisible();
  refusal.mockRestore();
  await userEvent.click(screen.getByRole("button", { name: "Tentar enviar foto novamente" }));
  await waitFor(() => expect(window.localStorage).toHaveLength(1));
  expect(await screen.findByText(/a foto não foi enviada/u)).not.toHaveTextContent("escolher a foto de novo");
});

test.each([
  ["the server refuses it for good", async () => {
    mocks.upload.mockResolvedValue({ success: false, reason: "invalid_photo", error: "arquivo inválido" });
    await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));
    await screen.findByText(/arquivo inválido/u);
  }],
  ["the owner finishes without it", async () => {
    mocks.upload.mockResolvedValue(failed);
    await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));
    await userEvent.click(await screen.findByRole("button", { name: "Remover" }));
    await userEvent.click(screen.getByRole("button", { name: "Concluir sem foto" }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  }],
])("a draft with only a photo is forgotten and not counted as published when %s", async (_, finish) => {
  window.localStorage.setItem(key, JSON.stringify({ photo: `data:image/jpeg;base64,${btoa("foto")}` }));
  mocks.update.mockResolvedValue({ success: true, revision: 4 });
  await open();
  await finish();

  expect(window.localStorage).toHaveLength(0);
  expect(published()).toHaveLength(0);
});

test.each([
  ["leaves with it when nothing was written since", "the same", 0],
  ["stays when something was written since", JSON.stringify({ description: "Bolos" }), 1],
])("after a send without an answer, the preview %s once the draft is erased in the form", async (_, preview, left) => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", preview === "the same" ? window.localStorage.getItem(key)! : preview);
  await open();
  await userEvent.click(screen.getByRole("button", { name: "Apagar o que escrevi" }));
  await userEvent.click(screen.getByRole("button", { name: "Apagar" }));

  expect(window.localStorage).toHaveLength(left);
});

test("with drafts of two requests, the form opens with the one of the approved request", async () => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:business:op-8", JSON.stringify({ description: "De outra pessoa" }));
  const opened = open();
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent("Abrindo o que você escreveu antes do pedido…");
  await opened;

  expect(description()).toHaveValue("Cafés e bolos");
  expect(status).toBeInTheDocument();
  expect(status).toHaveTextContent("O formulário abriu com o que você escreveu.");
});

test("a draft of another request stays out of the form and in the browser", async () => {
  vi.stubGlobal("fetch", answer("op-8"));
  await open();

  expect(description()).toHaveValue("Texto de hoje");
  expect(window.localStorage).toHaveLength(1);
});

test.each([
  ["timeout", async () => {
    throw new DOMException("late", "TimeoutError");
  }],
  ["request", async () => new Response(null, { status: 503 })],
])("without an answer about the request (%s), the form opens with the page, says the draft is kept and records why", async (reason, fetch) => {
  mocks.capture.mockClear();
  vi.stubGlobal("fetch", vi.fn(fetch));
  await open();

  expect(description()).toHaveValue("Texto de hoje");
  expect(screen.getByText(/Continua guardado neste aparelho/u)).toBeVisible();
  expect(mocks.capture.mock.calls).toEqual([["business_claim_draft_check_failed", { business_id: "business", reason }]]);
  expect(window.localStorage).toHaveLength(1);
});

test("without a draft tied to a request, the form opens without asking the server", async () => {
  const fetch = answer("op-7");
  vi.stubGlobal("fetch", fetch);
  window.localStorage.clear();
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ description: "De outra pessoa" }));
  await open();

  expect(description()).toHaveValue("Texto de hoje");
  expect(fetch).not.toHaveBeenCalled();
});

test("the draft cannot be erased while it is being published", async () => {
  mocks.update.mockReturnValue(new Promise(() => {}));
  await open();
  await userEvent.click(screen.getByRole("button", { name: /^Salvar/u }));

  expect(screen.getByRole("button", { name: "Apagar o que escrevi" })).toBeDisabled();
});

test("erasing the draft, once confirmed, brings back what the page has today and says so", async () => {
  await open();
  await userEvent.click(screen.getByRole("button", { name: "Apagar o que escrevi" }));
  expect(window.localStorage).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Apagar" }));

  expect(description()).toHaveValue("Texto de hoje");
  expect(window.localStorage).toHaveLength(0);
  await waitFor(() => expect(screen.getByText(/^Apagamos o que você escreveu/u)).toHaveFocus());
});

test("what the owner is editing stays when another tab takes the stored draft away", async () => {
  await open();
  await userEvent.type(description(), " caseiros");
  act(() => {
    window.localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

  expect(description()).toHaveValue("Cafés e bolos caseiros");
});

test("what the owner is editing stays when another tab writes a draft", async () => {
  window.localStorage.clear();
  await open();
  await userEvent.type(description(), " e bolos");
  act(() => {
    window.localStorage.setItem(key, JSON.stringify({ description: "De outra aba" }));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });

  expect(description()).toHaveValue("Texto de hoje e bolos");
});
