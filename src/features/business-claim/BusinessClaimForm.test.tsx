// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { BusinessClaimForm } from "./BusinessClaimForm";
import { KeptDraftNote } from "./KeptDraftNote";

const submit = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ submitBusinessClaim: submit }));
// jsdom decodes no images; the shrinking step has its own tests in the media package.
vi.mock("@tudomacae/media/imageProcessing", () => ({ processImage: async (file: File) => file }));

beforeEach(() => window.localStorage.clear());

const keptDrafts = () => Object.keys(window.localStorage).filter(key => key.startsWith("tudo-macae:page-draft:"));

test("a refused claim keeps what was typed and focuses the invalid field with its message", async () => {
  submit.mockResolvedValueOnce({ status: "error", message: "Confira os campos do pedido.", fieldErrors: { cnpj: "Informe um CNPJ válido, com 14 dígitos." } });
  render(<BusinessClaimForm businessId="business" accountId="ana" operationId="op-1" />);
  const user = userEvent.setup();

  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.type(screen.getByLabelText("CNPJ do negócio"), "123");
  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Confira os campos do pedido.");
  const cnpj = screen.getByLabelText("CNPJ do negócio");
  expect(cnpj).toHaveAttribute("aria-invalid", "true");
  expect(cnpj).toHaveAccessibleDescription("Pode digitar com ou sem pontos, barra e traço. Informe um CNPJ válido, com 14 dígitos.");
  await waitFor(() => expect(cnpj).toHaveFocus());
  expect(cnpj).toHaveValue("123");
  expect(screen.getByLabelText("Seu nome")).toHaveValue("Ana");
  const form = submit.mock.calls[0]![2] as FormData;
  expect(Object.fromEntries(form)).toMatchObject({ operationId: "op-1", accountId: "ana", responsibleName: "Ana", cnpj: "123" });
  expect(submit.mock.calls[0]![0]).toBe("business");
});

test("a sent request confirms that the team will review it and takes the draft of this browser with it", async () => {
  submit.mockResolvedValueOnce({ status: "submitted", opened: true });
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ description: "Cafés" }));
  render(<BusinessClaimForm businessId="business" accountId="ana" operationId="op-1" />);
  const user = userEvent.setup();

  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Pedido enviado. Vamos conferir as informações e avisar no e-mail da sua conta.");
  expect(screen.getByText(/continua guardado neste aparelho/u)).toBeVisible();
});

test("a form that met a request opened by another one leaves the draft of this browser untied", async () => {
  submit.mockResolvedValueOnce({ status: "submitted", opened: false });
  const kept = JSON.stringify({ description: "Bolos" });
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", kept);
  render(<BusinessClaimForm businessId="business" accountId="ana" operationId="op-2" />);

  await userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Pedido enviado.");
  expect(screen.queryByText(/continua guardado neste aparelho/u)).toBeNull();
  expect(window.localStorage.getItem("tudo-macae:page-draft:v1:business")).toBe(kept);
  expect(window.localStorage).toHaveLength(1);
});

test.each([
  ["lost, the repeated send takes the draft of the first one", { uncertain: true }, "Cafés"],
  ["a refusal, the next send takes the draft of its own moment", {}, "Bolos"],
])("when the first answer is %s", async (_, answer, sent) => {
  const operationId = `op-${sent}`;
  submit.mockResolvedValueOnce({ status: "error", message: "Não foi possível enviar agora.", fieldErrors: {}, ...answer }).mockResolvedValueOnce({ status: "submitted", opened: true });
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ description: "Cafés" }));
  render(<BusinessClaimForm businessId="business" accountId="ana" operationId={operationId} />);
  await userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
  await screen.findByRole("alert");
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ description: "Bolos" }));
  await userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

  await screen.findByRole("status");
  expect(window.localStorage.getItem(`tudo-macae:page-draft:v1:business:${operationId}`)).toBe(JSON.stringify({ description: sent }));
  expect(keptDrafts()).toHaveLength(sent === "Cafés" ? 2 : 1);
});

test("a request whose answer never arrived takes its draft along when the page opens again", async () => {
  submit.mockResolvedValueOnce({ status: "error", message: "Não foi possível enviar agora.", fieldErrors: {}, uncertain: true });
  window.localStorage.setItem("tudo-macae:page-draft:v1:business", JSON.stringify({ description: "Cafés" }));
  const form = render(<BusinessClaimForm businessId="business" accountId="ana" operationId="op-lost" />);
  await userEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
  await screen.findByRole("alert");
  form.unmount();
  render(<KeptDraftNote businessId="business" request="op-lost" />);

  expect(screen.getByText(/continua guardado neste aparelho/u)).toBeVisible();
  expect(keptDrafts()).toEqual(["tudo-macae:page-draft:v1:business:op-lost"]);
});

test("without a CNPJ, the claimant chooses photos and the form sends them instead", async () => {
  submit.mockResolvedValueOnce({ status: "submitted", opened: true });
  render(<BusinessClaimForm businessId="business" accountId="ana" operationId="op-1" photosEnabled />);
  const user = userEvent.setup();

  await user.type(screen.getByLabelText("Seu nome"), "Ana");
  await user.click(screen.getByLabelText("Não tenho CNPJ: vou enviar a foto de um documento"));
  expect(screen.queryByLabelText("CNPJ do negócio")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));
  expect(screen.getByLabelText("Foto do documento com o bilhete")).toHaveAccessibleDescription(expect.stringContaining("Escolha de 1 a 3 fotos."));
  expect(screen.getByLabelText("Foto do documento com o bilhete")).toHaveFocus();
  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));
  expect(screen.getByLabelText("Foto do documento com o bilhete")).toHaveFocus();
  expect(submit).not.toHaveBeenCalled();

  await user.upload(screen.getByLabelText("Foto do documento com o bilhete"), new File([Uint8Array.from([0xFF, 0xD8, 0xFF])], "fachada.jpg", { type: "image/jpeg" }));
  await user.click(screen.getByRole("button", { name: "Enviar pedido" }));

  expect(await screen.findByRole("status")).toHaveTextContent("Pedido enviado.");
  const form = submit.mock.calls[0]![2] as FormData;
  expect(form.get("proof")).toBe("photos");
  expect(form.get("cnpj")).toBeNull();
  expect(form.getAll("photos")).toHaveLength(1);
});

test("while photos are off, the form asks only for the CNPJ", () => {
  render(<BusinessClaimForm businessId="business" accountId="ana" operationId="op-1" />);
  expect(screen.getByLabelText("CNPJ do negócio")).toBeVisible();
  expect(screen.queryByLabelText("Não tenho CNPJ: vou enviar a foto de um documento")).toBeNull();
});
