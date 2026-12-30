// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { PublishNewPage } from "./PublishNewPage";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), upload: vi.fn(), read: vi.fn(), capture: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: mocks.capture } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: mocks.create }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: mocks.read }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: mocks.upload }));

const categories = [{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }, { id: "sweets", name: "Doces", isActive: true }] }];
const site = { ownerless: [] as object[] };
const draftId = "11111111-1111-4111-8111-111111111111";

function open(draft: Record<string, unknown>) {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify({ id: draftId, title: "Bolos da Ana", ready: true, contacts: [{ number: "22999998888", isWhatsapp: true }], ...draft }));
  render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} />);
}
const publish = () => userEvent.click(screen.getByRole("button", { name: "Publicar minha página" }));

beforeEach(() => {
  vi.resetAllMocks();
  site.ownerless = [];
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(site.ownerless)));
  mocks.create.mockResolvedValue({ success: true, profileId: "profile", revision: 1 });
});

test("sends nothing the person wrote until they ask to publish (TDM-051 v1)", async () => {
  open({ description: "Bolos caseiros" });
  await userEvent.selectOptions(screen.getByLabelText("Ou escolha outro tipo"), "Bolos");
  // Longer than the pause after which the registration form reads the catalog.
  await act(() => new Promise(resolve => setTimeout(resolve, 600)));
  expect(fetch).not.toHaveBeenCalled();

  await publish();

  expect(fetch).toHaveBeenCalledOnce();
  expect(mocks.create).toHaveBeenCalledOnce();
});

test("publishes only after the person says an ownerless page with a similar name is not theirs (TDM-072 v1)", async () => {
  site.ownerless = [{ id: "bakery", title: "Bolos Ana", activityAreas: [], contacts: [{ number: "2227725555", isWhatsapp: false }] }];
  open({});
  await userEvent.selectOptions(screen.getByLabelText("Que tipo de negócio é o seu?"), "Bolos");
  await publish();

  expect(await screen.findByRole("heading", { name: "Este negócio já tem página aqui?" })).toBeVisible();
  expect(mocks.create).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "É o meu, ver a página: Bolos Ana" }));
  expect(mocks.push).toHaveBeenCalledWith("/negocio/bakery/bolos-ana/esta-pagina-e-sua");

  await userEvent.click(screen.getByRole("button", { name: "Não é o meu, continuar" }));
  expect(screen.getByRole("button", { name: "Publicar minha página" })).toHaveFocus();
  await publish();
  expect(mocks.create).toHaveBeenCalledOnce();
});

test("suggests types from what the person wrote, with none checked, and publishes the one they tap (TDM-071 v2)", async () => {
  open({ description: "faço bolo por encomenda" });
  const suggestion = screen.getByRole("radio", { name: "Doces" });
  expect(suggestion).not.toBeChecked();
  expect(suggestion).toHaveFocus();

  await publish();
  expect(screen.getByRole("alert")).toHaveTextContent("Escolha o tipo de negócio.");
  expect(fetch).not.toHaveBeenCalled();

  await userEvent.click(suggestion);
  await publish();
  expect((mocks.create.mock.calls[0]![0] as FormData).get("activityAreas")).toBe(JSON.stringify([{ categoryId: "food", subcategoryId: "sweets" }]));
  expect(mocks.capture).toHaveBeenCalledWith("business_page_preview_published", { source_surface: "home", business_id: "profile", type_suggestion: "accepted" });
});
