// @vitest-environment jsdom
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import posthog from "@/integrations/analytics/posthog";
import { beforeEach, expect, test, vi } from "vitest";
import { BusinessClaimPreview } from "./BusinessClaimPreview";

vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));
const preparation = vi.hoisted(() => ({ finish: undefined as undefined | (() => void), held: false }));
vi.mock("@tudomacae/media/imageProcessing", async importOriginal => ({
  ...await importOriginal<typeof import("@tudomacae/media/imageProcessing")>(),
  processImage: async () => {
    if (preparation.held) await new Promise<void>(resolve => preparation.finish = resolve);
    return new File(["foto"], "foto.jpg", { type: "image/jpeg" });
  },
}));

const landline = { id: "business", title: "Café com Arte", contacts: [{ number: "2227591234", isWhatsapp: false }] };

function open() {
  return render(<BusinessClaimPreview business={landline} activities={[]} origin="https://www.test" source="claim_search"><p>Assumir é grátis.</p></BusinessClaimPreview>);
}
const panel = () => within(screen.getByRole("tabpanel"));
const contacts = () => panel().getByRole("list", { name: "Contatos" }).textContent;

/** Resolves once the held photo was read and its late result was handled. */
async function finishPreparingPhoto() {
  const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
  preparation.finish?.();
  await vi.waitFor(() => expect(read).toHaveBeenCalled());
  const reader = read.mock.contexts[0] as FileReader;
  if (reader.readyState !== FileReader.DONE) await new Promise(resolve => reader.addEventListener("loadend", resolve));
  await act(async () => {});
}

beforeEach(() => {
  vi.restoreAllMocks();
  preparation.held = false;
  vi.mocked(posthog.capture).mockClear();
  window.localStorage.clear();
});

test("a landline stays in the improved page, which never shows the owner's badge", async () => {
  open();
  expect(panel().getByText("Informações públicas")).toBeVisible();
  await userEvent.click(screen.getByRole("tab", { name: "Como pode ficar" }));

  expect(contacts()).toBe("Ligar (22) 2759-1234");
  expect(screen.queryByText("Administrado pelo negócio")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "É minha, quero assumir" })).toHaveAttribute("href", "/negocio/business/cafe-com-arte/reivindicar");
});

test("what the person writes survives a reload, reaches the link preview and leaves today's page alone", async () => {
  const user = userEvent.setup();
  const first = open();
  await user.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await user.type(screen.getByLabelText("Descrição"), "Cafés e bolos");
  await user.upload(screen.getByLabelText("Foto"), new File(["x"], "x.png", { type: "image/png" }));
  await user.click(screen.getByRole("button", { name: "Adicionar telefone" }));
  await user.type(screen.getByLabelText("Telefone 2"), "22999998888");
  await user.click(screen.getByLabelText("O telefone 2 é WhatsApp"));
  expect(await screen.findByRole("img", { name: "Foto de Café com Arte" })).toBeInTheDocument();
  first.unmount();

  open();
  expect(panel().queryByText("Cafés e bolos")).not.toBeInTheDocument();
  await user.keyboard("{Tab}{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Como pode ficar" })).toHaveFocus();
  expect(contacts()).toBe("Ligar (22) 2759-1234Chamar no WhatsApp (22) 99999-8888");
  await user.keyboard("{ArrowRight}");
  expect(panel().getByText("Cafés e bolos")).toBeVisible();
  expect(panel().getByRole("img", { name: "Foto de Café com Arte" }).getAttribute("src")).toMatch(/^data:image\/jpeg/u);
});

test("the person can erase what they wrote", async () => {
  const user = userEvent.setup();
  open();
  await user.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await user.type(screen.getByLabelText("Descrição"), "Cafés");
  await user.upload(screen.getByLabelText("Foto"), new File(["x"], "x.png", { type: "image/png" }));
  await screen.findByRole("img", { name: "Foto de Café com Arte" });
  await user.click(screen.getByRole("button", { name: "Apagar o que escrevi" }));
  await user.click(screen.getByRole("button", { name: "Apagar" }));

  expect(screen.getByLabelText("Descrição")).toHaveValue("");
  expect(screen.getByLabelText<HTMLInputElement>("Foto").files).toHaveLength(0);
  expect(window.localStorage).toHaveLength(0);
  await vi.waitFor(() => expect(screen.getByRole("status")).toHaveFocus());
});

test("a photo still in preparation does not return after the person erases the draft", async () => {
  const user = userEvent.setup();
  preparation.held = true;
  open();
  await user.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await user.type(screen.getByLabelText("Descrição"), "Cafés");
  await user.upload(screen.getByLabelText("Foto"), new File(["x"], "x.png", { type: "image/png" }));
  expect(screen.getByRole("status")).toHaveTextContent("Preparando a foto…");
  await user.click(screen.getByRole("button", { name: "Apagar o que escrevi" }));
  await user.click(screen.getByRole("button", { name: "Apagar" }));
  await finishPreparingPhoto();

  expect(window.localStorage).toHaveLength(0);
  expect(screen.getByRole("status")).toHaveTextContent("Você ainda não mudou nada.");
});

test("an error about a refused file leaves with the photo it did not replace", async () => {
  const user = userEvent.setup({ applyAccept: false });
  open();
  await user.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await user.upload(screen.getByLabelText("Foto"), new File(["x"], "x.png", { type: "image/png" }));
  const remove = await screen.findByRole("button", { name: "Tirar esta foto" });
  await user.upload(screen.getByLabelText("Foto"), new File(["x"], "x.pdf", { type: "application/pdf" }));
  expect(screen.getByRole("alert")).toBeVisible();
  await user.click(remove);

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("taking away the only thing changed leaves no draft", async () => {
  const user = userEvent.setup();
  open();
  await user.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await user.upload(screen.getByLabelText("Foto"), new File(["x"], "x.png", { type: "image/png" }));
  await user.click(await screen.findByRole("button", { name: "Tirar esta foto" }));

  expect(window.localStorage).toHaveLength(0);
});

test("writing something and undoing it leaves no draft", async () => {
  const user = userEvent.setup();
  open();
  await user.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await user.type(screen.getByLabelText("Descrição"), "a{Backspace}");
  await user.click(screen.getByRole("button", { name: "Adicionar telefone" }));
  await user.click(screen.getByRole("button", { name: "Tirar o telefone 2" }));

  expect(window.localStorage).toHaveLength(0);
  expect(screen.getByRole("status")).toHaveTextContent("Você ainda não mudou nada.");
});

test("the browser keeps its own shortcut to go back while a tab has the focus", async () => {
  open();
  await userEvent.keyboard("{Tab}{Alt>}{ArrowLeft}{/Alt}");

  expect(screen.getByRole("tab", { name: "Hoje" })).toHaveAttribute("aria-selected", "true");
});

test("a browser that refuses storage still shows the result and says it will not be kept", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  open();
  await userEvent.click(screen.getByRole("tab", { name: "Como pode ficar" }));
  await userEvent.type(screen.getByLabelText("Descrição"), "Cafés");

  expect(screen.getByLabelText("Descrição")).toHaveValue("Cafés");
  expect(screen.getByRole("status")).toHaveTextContent("Este navegador não deixou guardar.");
  await userEvent.click(screen.getByRole("button", { name: "Apagar o que escrevi" }));
  await userEvent.click(screen.getByRole("button", { name: "Apagar" }));
});

test("measures each step once and never what was written", async () => {
  const user = userEvent.setup();
  open();
  const improved = screen.getByRole("tab", { name: "Como pode ficar" });
  await user.click(improved);
  await user.type(screen.getByLabelText("Descrição"), "Segredo");
  await user.click(screen.getByRole("tab", { name: "Hoje" }));
  await user.click(improved);
  const claim = screen.getByRole("link", { name: "É minha, quero assumir" });
  claim.addEventListener("click", event => event.preventDefault());
  await user.click(claim);

  const properties = { source_surface: "claim_search", business_id: "business" };
  expect(vi.mocked(posthog.capture).mock.calls).toEqual([
    ["business_claim_preview_opened", properties],
    ["business_claim_preview_improved_viewed", properties],
    ["business_claim_preview_claim_followed", { ...properties, has_draft: true }],
  ]);
});
