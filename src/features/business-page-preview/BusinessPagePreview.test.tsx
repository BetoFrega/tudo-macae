// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import posthog from "@/integrations/analytics/posthog";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AuthContext } from "@/features/authentication/AuthContext";
import { authContextFixture } from "@/features/authentication/authContextFixture";
import { BusinessPagePreview } from "./BusinessPagePreview";
import { openStep } from "./previewStep";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const preparation = vi.hoisted(() => ({ finish: (_photo: File) => undefined as void }));
vi.mock("@tudomacae/media/imageProcessing", async original => ({
  ...await original<object>(),
  processImage: () => new Promise<File>(resolve => preparation.finish = resolve),
}));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));

const day = 24 * 60 * 60 * 1000;

function open() {
  return render(<AuthContext.Provider value={authContextFixture({})}><BusinessPagePreview origin="https://www.test" surface="home" /></AuthContext.Provider>);
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

async function answerOnlyTheName() {
  await userEvent.type(screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?"), "Bolos da Ana");
  await press("Continuar");
  for (const question of ["Qual é o seu WhatsApp?", "O que você vende ou faz?", "Quer pôr uma foto?"]) {
    await screen.findByRole("heading", { name: question });
    await press("Pular");
  }
  await screen.findByRole("heading", { name: "Esta é a sua página" });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.mocked(posthog.capture).mockClear();
  window.localStorage.clear();
  window.location.hash = "";
});
afterEach(() => vi.useRealTimers());

test("only the name is needed, and each change leads back to the page", async () => {
  open();
  await press("Continuar");
  expect(screen.getByRole("alert")).toHaveTextContent("Escreva um nome com pelo menos 3 letras.");
  await answerOnlyTheName();
  expect(screen.getByRole("status")).toHaveTextContent("Sua página até agora. Nome: Bolos da Ana. O que vende ou faz: ainda sem resposta. Contato: ainda sem resposta. Sem foto.");

  await press("Dizer o que você faz");
  await userEvent.type(await screen.findByLabelText("O que você vende ou faz?"), "Bolos caseiros");
  await press("Continuar");
  expect(await screen.findByRole("heading", { name: "Esta é a sua página" })).toHaveFocus();
  expect(screen.getByText("Bolos caseiros")).toBeVisible();

  expect(vi.mocked(posthog.capture).mock.calls).toEqual([
    ["business_page_preview_started", { source_surface: "home" }],
    ["business_page_preview_ready_viewed", { source_surface: "home" }],
  ]);
});

test("a typed number without a valid area code does not pass, and skipping leaves it out", async () => {
  open();
  await userEvent.type(screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?"), "Bolos da Ana");
  await press("Continuar");
  await userEvent.type(await screen.findByLabelText("Qual é o seu WhatsApp?"), "9988");
  await press("Continuar");
  expect(screen.getByRole("alert")).toHaveTextContent("Confira o número.");
  await press("Pular");
  await screen.findByLabelText("O que você vende ou faz?");
  expect(screen.getByText("Seu contato")).toBeInTheDocument();
});

test("the draft lasts 30 days after the last answer and then leaves the browser", async () => {
  const first = open();
  await answerOnlyTheName();
  first.unmount();
  const answeredAt = Date.now();

  vi.useFakeTimers({ now: answeredAt + 29 * day, toFake: ["Date"] });
  const second = open();
  expect(screen.getByRole("heading", { name: "Bolos da Ana" })).toBeVisible();
  second.unmount();

  vi.setSystemTime(answeredAt + 31 * day);
  open();
  expect(screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("");
  expect(window.localStorage).toHaveLength(0);
});

test("a photo in preparation holds the way to the publication", async () => {
  open();
  await answerOnlyTheName();
  await press("Pôr uma foto");
  await userEvent.upload(await screen.findByLabelText("Foto"), new File(["x"], "x.png", { type: "image/png" }));
  expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Pular" })).toBeDisabled();
  const { id } = JSON.parse(window.localStorage.getItem("tudo-macae:page-draft:v1:novo")!) as { id: string };
  act(() => openStep("publicar", id));
  expect(await screen.findByRole("button", { name: "Preparando a foto…" })).toBeDisabled();

  preparation.finish(new File(["x"], "x.jpg", { type: "image/jpeg" }));
  expect(await screen.findByRole("button", { name: "Criar a conta ou entrar" })).toBeEnabled();
  expect(window.localStorage.getItem("tudo-macae:page-draft:v1:novo")).toContain("data:image/jpeg");
});

test("the draft expires in a tab left open (TDM-052 v1)", async () => {
  const eraseLater = vi.spyOn(globalThis, "setInterval");
  open();
  await answerOnlyTheName();
  vi.useFakeTimers({ now: Date.now() + 31 * day, toFake: ["Date"] });
  act(() => void window.dispatchEvent(new Event("focus")));
  expect(screen.getByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("");
  expect(window.localStorage).toHaveLength(0);
  expect(eraseLater).toHaveBeenCalledWith(expect.any(Function), 60_000);
});

test("a page already published only offers to send the photo that is left, and stays when another tab sends it", async () => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify({ id: "draft", title: "Bolos da Ana", photo: "data:image/jpeg;base64,", published: { profileId: "profile", revision: 1, uploadId: "upload" } }));
  open();
  expect(screen.getByRole("heading", { name: "Sua página já está publicada" })).toBeVisible();
  expect(screen.queryByText(/ainda não está publicada/u)).not.toBeInTheDocument();
  screen.getByRole("button", { name: "Continuar" }).focus();

  window.localStorage.clear();
  await act(async () => void window.dispatchEvent(new StorageEvent("storage")));
  expect(screen.getByRole("heading", { name: "Sua página já está publicada" })).toHaveFocus();
  expect(screen.getByRole("link", { name: "Mudar texto, contato ou foto" })).toHaveAttribute("href", "/minha-conta/perfis/profile/editar");
  expect(screen.queryByRole("button", { name: "Continuar" })).not.toBeInTheDocument();
});

test("erasing the photo left to send starts another page", async () => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify({ id: "draft", title: "Bolos da Ana", photo: "data:image/jpeg;base64,", published: { profileId: "profile", revision: 1, uploadId: "upload" } }));
  open();
  await press("Apagar o que escrevi");
  await press("Apagar");
  expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("");
});

test("confirming to erase one draft keeps the one another tab started in its place", async () => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify({ id: "draft", title: "Bolos da Ana", photo: "data:image/jpeg;base64,", published: { profileId: "profile", revision: 1, uploadId: "upload" } }));
  open();
  await press("Apagar o que escrevi");
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify({ id: "other", title: "Padaria" }));
  await press("Apagar");
  expect(await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?")).toHaveValue("Padaria");
  expect(window.localStorage.getItem("tudo-macae:page-draft:v1:novo")).toContain("Padaria");
});

test("erasing the answers returns to an empty first question, where a new name can be typed", async () => {
  open();
  await answerOnlyTheName();
  await press("Apagar o que escrevi");
  await press("Apagar");
  const name = await screen.findByLabelText("Qual é o nome do seu negócio, ou o seu?");
  expect(name).toHaveValue("");
  await waitFor(() => expect(name).toHaveFocus());
  expect(window.localStorage).toHaveLength(0);
  await userEvent.type(name, "Padaria");
  expect(name).toHaveValue("Padaria");
  await press("Continuar");
  expect(await screen.findByLabelText("Qual é o seu WhatsApp?")).toHaveFocus();
});

test.each([
  ["another draft", { id: "other", title: "Padaria", ready: true }, "Esta é a sua página"],
  ["the published page", { id: "draft", title: "Bolos da Ana", ready: true, photo: "data:image/jpeg;base64,", published: { profileId: "profile", revision: 1, uploadId: "upload" } }, "Sua página já está publicada"],
])("when %s from another tab replaces the page under an open confirmation, the focus goes to the title", async (_change, replacement, title) => {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify({ id: "draft", title: "Bolos da Ana", ready: true }));
  open();
  openStep("pagina", "draft");
  await press("Apagar o que escrevi");
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify(replacement));
  await act(async () => void window.dispatchEvent(new StorageEvent("storage")));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: title })).toHaveFocus();
});
