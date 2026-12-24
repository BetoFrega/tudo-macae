// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { categories, mocks } from "./AdvertiserProfileFormMocks";
import AdvertiserProfileForm from "./AdvertiserProfileForm";

const area = { categoryId: "category", subcategoryId: "subcategory" };
const sol = { id: "sol", title: "Sol Pizza", description: "Pizzaria no Centro", contacts: [{ number: "22999990000", isWhatsapp: true }, { number: "2233334444", isWhatsapp: false }], activityAreas: [area], isClaimable: true };
const noPhone = { id: "sol-2", title: "Pizzaria do Sol", description: "Forno a lenha", activityAreas: [area], isClaimable: true };
const noDescription = { id: "sol-3", title: "Sol", contacts: [{ number: "2233335555", isWhatsapp: false }], activityAreas: [area], isClaimable: true };
const request = vi.fn<typeof fetch>();
const heading = "Este negócio já tem página aqui?";
const answerFirst = "Antes de criar, diga se a página que já existe é a sua.";

beforeEach(() => {
  request.mockReset().mockImplementation(async () => Response.json([sol]));
  vi.stubGlobal("fetch", request);
  // jsdom does not scroll.
  Element.prototype.scrollIntoView = vi.fn();
  mocks.push.mockReset();
  mocks.create.mockReset().mockResolvedValue({ success: true, profileId: "new", revision: 1 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function open(props: { creationSource?: "catalog" } = { creationSource: "catalog" }) {
  render(<AdvertiserProfileForm categories={categories} identityTypes={{ personalAvailable: true }} {...props} />);
  return userEvent.setup();
}
const nameField = () => screen.getByRole("textbox", { name: "Nome do negócio" });
const create = () => screen.getByRole("button", { name: "Criar negócio" });
const notice = () => screen.findByRole("region", { name: heading });

test("warns while typing, shows every public phone and sends the owner to that page's claim", async () => {
  const user = open();
  await user.type(nameField(), "Pizzaria Sol");
  const region = await notice();
  expect(request.mock.calls[0]?.[0]).toBe("/api/negocios/sem-dono?nome=Pizzaria+Sol");
  expect(within(region).getByText("WhatsApp (22) 99999-0000")).toBeVisible();
  expect(within(region).getByText("Telefone (22) 3333-4444")).toBeVisible();
  expect(within(region).getByText("Pizzaria no Centro")).toBeVisible();
  expect(within(region).queryByText("Reparos")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(`${heading} Confira abaixo do nome: Sol Pizza.`);

  await user.click(within(region).getByRole("button", { name: "É o meu, quero assumir: Sol Pizza" }));
  expect(mocks.push).toHaveBeenCalledWith("/negocio/sol/sol-pizza/reivindicar");
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.capture).toHaveBeenCalledWith("business_existing_page_notice_shown", { source_surface: "catalog", match_count: 1 });
  expect(mocks.capture).toHaveBeenCalledWith("business_existing_page_notice_claimed", { source_surface: "catalog", match_count: 1, business_id: "sol" });
});

test("creating without an answer returns to the warning; declining keeps the data and does not warn again", async () => {
  const user = open();
  await user.type(screen.getByRole("textbox", { name: "Número de contato 1" }), "22988887777");
  // Enter asks to create before the typing pause ends, so creation itself waits for the check.
  await user.type(nameField(), "Pizzaria Sol{Enter}");
  const region = await notice();
  await waitFor(() => expect(region).toHaveFocus());
  expect(region).toHaveAccessibleDescription(answerFirst);
  expect(mocks.create).not.toHaveBeenCalled();

  await user.click(within(region).getByRole("button", { name: "Não é o meu, continuar" }));
  expect(screen.queryByRole("region", { name: heading })).not.toBeInTheDocument();
  expect(create()).toHaveFocus();
  expect(nameField()).toHaveValue("Pizzaria Sol");
  expect(screen.getByRole("textbox", { name: "Número de contato 1" })).toHaveValue("(22) 98888-7777");
  expect(mocks.capture).toHaveBeenCalledWith("business_existing_page_notice_continued", { source_surface: "catalog", match_count: 1 });

  await user.type(nameField(), " do Mar");
  await user.click(create());
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/minha-conta/perfis/new/concluido"));
  expect((mocks.create.mock.calls[0]?.[0] as FormData).get("title")).toBe("Pizzaria Sol do Mar");
});

test("lists several pages with one answer for none of them, and the type where a phone or description is missing", async () => {
  request.mockImplementation(async () => Response.json([noPhone, noDescription]));
  const user = open();
  await user.type(nameField(), "Pizzaria Sol");
  const [first, second] = within(await notice()).getAllByRole("listitem");
  expect(first).toHaveTextContent(/Pizzaria do Sol.*Forno a lenha.*Reparos/);
  expect(second).toHaveTextContent(/Sol.*Telefone \(22\) 3333-5555.*Reparos/);
  await user.click(screen.getByRole("button", { name: "Nenhum é o meu, continuar" }));
  expect(screen.getByRole("textbox", { name: "Descrição (Opcional)" })).toHaveFocus();
});

test("a failed check lets the registration go on and is counted", async () => {
  request.mockRejectedValue(new Error("offline"));
  const user = open();
  await user.type(nameField(), "Pizzaria Sol");
  await user.click(create());
  await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
  expect(mocks.capture).toHaveBeenCalledWith("business_existing_page_check_failed", { source_surface: "catalog", failure: "request" });
});

test("the whole registration holds still while creation waits for the check", async () => {
  const answer = Promise.withResolvers<Response>();
  request.mockReturnValue(answer.promise);
  const user = open();
  await user.type(nameField(), "Pizzaria Sol{Enter}");
  expect(nameField()).toBeDisabled();
  expect(screen.getByRole("textbox", { name: "Descrição (Opcional)" })).toBeDisabled();
  expect(screen.getByRole("textbox", { name: "Número de contato 1" })).toBeDisabled();
  await act(async () => answer.resolve(Response.json([sol])));
  expect(await notice()).toHaveFocus();
  expect(nameField()).toBeEnabled();
});

test("creation waits for the check that typing started and stops at its answer", async () => {
  const answer = Promise.withResolvers<Response>();
  request.mockReturnValue(answer.promise);
  const user = open();
  await user.type(nameField(), "Pizzaria Sol");
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  await user.click(create());
  answer.resolve(Response.json([sol]));
  await waitFor(async () => expect(await notice()).toHaveFocus());
  expect(request).toHaveBeenCalledOnce();
  expect(mocks.create).not.toHaveBeenCalled();
});

test("a check over the limit lets the registration go on, and its late answer opens no warning", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const answer = Promise.withResolvers<Response>();
  request.mockReturnValue(answer.promise);
  mocks.create.mockReturnValue(new Promise(() => undefined));
  open();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.type(nameField(), "Pizzaria Sol{Enter}");
  await act(() => vi.advanceTimersByTimeAsync(2_500));
  expect(mocks.create).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(mocks.create).toHaveBeenCalledOnce();
  expect(mocks.capture).toHaveBeenCalledWith("business_existing_page_check_failed", { source_surface: "catalog", failure: "timeout" });
  await act(async () => answer.resolve(Response.json([sol])));
  expect(screen.queryByRole("region", { name: heading })).not.toBeInTheDocument();
});

test("a check that fails before the typing pause ends is not repeated while the page is created", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  request.mockRejectedValueOnce(new Error("offline"));
  mocks.create.mockReturnValue(new Promise(() => undefined));
  open();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.type(nameField(), "Pizzaria Sol{Enter}");
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(mocks.create).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledOnce();
  expect(screen.queryByRole("region", { name: heading })).not.toBeInTheDocument();
});

test("a name typed again is checked again: a page that got an owner no longer warns", async () => {
  const user = open();
  await user.type(nameField(), "Pizzaria Sol");
  await notice();
  request.mockImplementation(async () => Response.json([]));
  await user.type(nameField(), " B");
  expect(screen.queryByRole("region", { name: heading })).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  await user.type(nameField(), "{Backspace}{Backspace}");
  expect(screen.queryByRole("region", { name: heading })).not.toBeInTheDocument();
  await user.click(create());
  await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
});

test("creation checks again: a page published since the last answer stops it", async () => {
  request.mockImplementation(async () => Response.json([]));
  const user = open();
  await user.type(nameField(), "Pizzaria Sol");
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  request.mockImplementation(async () => Response.json([sol]));
  await user.click(create());
  await waitFor(async () => expect(await notice()).toHaveFocus());
  expect(mocks.create).not.toHaveBeenCalled();
});

test("a name too short to register is not checked", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  open();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.type(nameField(), "So");
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(request).not.toHaveBeenCalled();
  await user.type(nameField(), "l");
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(request).toHaveBeenCalledOnce();
});

test("being asked for an answer about one name does not carry over to the next", async () => {
  const user = open();
  await user.type(nameField(), "Pizzaria Sol{Enter}");
  await waitFor(async () => expect(await notice()).toHaveAccessibleDescription(answerFirst));
  request.mockImplementation(async () => Response.json([noPhone]));
  await user.type(nameField(), " B");
  expect(await notice()).not.toHaveAccessibleDescription();
});

test("the generic registration checks a business and leaves a personal profile alone", async () => {
  const user = open({});
  await user.type(screen.getByRole("textbox", { name: "Nome" }), "Pizzaria Sol");
  await user.click(screen.getByRole("radio", { name: "Um negócio" }));
  expect(await notice()).toBeVisible();
  await user.click(screen.getByRole("radio", { name: "Meu perfil pessoal" }));
  expect(screen.queryByRole("region", { name: heading })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Salvar cadastro" }));
  await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
});

test("the type cannot change while creation waits for the check", async () => {
  const answer = Promise.withResolvers<Response>();
  request.mockReturnValue(answer.promise);
  const user = open({});
  await user.type(screen.getByRole("textbox", { name: "Nome" }), "Pizzaria Sol");
  await user.click(screen.getByRole("radio", { name: "Um negócio" }));
  await user.click(screen.getByRole("button", { name: "Salvar cadastro" }));
  expect(screen.getByRole("radio", { name: "Meu perfil pessoal" })).toBeDisabled();
  await act(async () => answer.resolve(Response.json([sol])));
  expect(await notice()).toHaveFocus();
  expect(screen.getByRole("radio", { name: "Meu perfil pessoal" })).toBeEnabled();
});
