// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { requestBusinessType } from "@/features/business-type-request/actions";
import { categories, mocks } from "./AdvertiserProfileFormMocks";
import AdvertiserProfileForm from "./AdvertiserProfileForm";

vi.mock("@/features/business-type-request/actions", () => ({ requestBusinessType: vi.fn() }));

const released = Promise.resolve(true);
const label = "Não achou o seu tipo? Diga qual é (opcional)";

beforeEach(() => {
  vi.mocked(requestBusinessType).mockReset().mockResolvedValue(true);
  mocks.create.mockResolvedValue({ success: true, profileId: "profile-1", revision: 1 });
  mocks.update.mockResolvedValue({ success: true, revision: 2 });
});

test("a new Business asks for a missing type once it is saved (TDM-074 v1)", async () => {
  const user = userEvent.setup();
  render(<AdvertiserProfileForm categories={categories} identityTypes={{ personalAvailable: true }} typeRequestRelease={released} />);
  await user.type(screen.getByLabelText("Nome"), "Barco da Tainá");
  expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "Um negócio" }));
  await user.type(screen.getByLabelText(label), " passeio de barco ");

  await user.click(screen.getByRole("button", { name: "Salvar cadastro" }));

  await waitFor(() => expect(requestBusinessType).toHaveBeenCalledWith("profile-1", "passeio de barco"));
});

test("an edit whose request was not kept stays on the form and saves again over itself", async () => {
  vi.mocked(requestBusinessType).mockResolvedValueOnce(false);
  const user = userEvent.setup();
  render(<AdvertiserProfileForm categories={categories} identityTypes={{ current: "business", personalAvailable: true }} initialData={{ title: "Barco", revision: 1 }} profileId="profile-1" typeRequestRelease={released} />);
  await user.type(await screen.findByLabelText(label), "escuna");

  await user.click(screen.getByRole("button", { name: "Salvar Alterações" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("o pedido de tipo não foi enviado");
  await user.click(screen.getByRole("button", { name: "Salvar Alterações" }));

  await waitFor(() => expect(requestBusinessType).toHaveBeenCalledTimes(2));
  expect((mocks.update.mock.calls.at(-1)?.[1] as FormData).get("expectedRevision")).toBe("2");
});

test("a new Business whose request was not kept is edited by the next save, even after changes", async () => {
  vi.mocked(requestBusinessType).mockResolvedValueOnce(false);
  const user = userEvent.setup();
  render(<AdvertiserProfileForm categories={categories} identityTypes={{ personalAvailable: true }} typeRequestRelease={released} />);
  await user.type(screen.getByLabelText("Nome"), "Barco");
  await user.click(screen.getByRole("radio", { name: "Um negócio" }));
  await user.type(await screen.findByLabelText(label), "escuna");
  await user.click(screen.getByRole("button", { name: "Salvar cadastro" }));
  await screen.findByRole("alert");
  mocks.create.mockClear();

  await user.type(screen.getByLabelText("Nome"), " da Tainá");
  expect(screen.getByRole("radio", { name: "Um negócio" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Salvar cadastro" }));

  await waitFor(() => expect(requestBusinessType).toHaveBeenLastCalledWith("profile-1", "escuna"));
  expect((mocks.update.mock.calls.at(-1)?.[1] as FormData).get("title")).toBe("Barco da Tainá");
  expect(mocks.create).not.toHaveBeenCalled();
});

test("offers no request while the release is off", () => {
  render(<AdvertiserProfileForm categories={categories} identityTypes={{ current: "business", personalAvailable: true }} />);
  expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
});
