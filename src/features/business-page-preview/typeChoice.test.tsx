// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { PublishNewPage } from "./PublishNewPage";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), upload: vi.fn(), read: vi.fn(), capture: vi.fn(), requestType: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: mocks.capture } }));
vi.mock("@/features/business-type-request/actions", () => ({ requestBusinessType: mocks.requestType }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: mocks.create }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: mocks.read }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: mocks.upload }));

const categories = [{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }, { id: "old", name: "Antiga", isActive: false }] }];
const draftKey = "tudo-macae:page-draft:v1:novo";
const draftId = "11111111-1111-4111-8111-111111111111";
const whatsapp = { number: "22999998888", isWhatsapp: true };
function open(draft: Record<string, unknown>, canRequestType = false) {
  window.localStorage.setItem(draftKey, JSON.stringify({ id: draftId, title: "Bolos da Ana", ready: true, ...draft }));
  return render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} canRequestType={canRequestType} />);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.localStorage.clear();
  mocks.create.mockResolvedValue({ success: true, profileId: "profile", revision: 1 });
});

test("finds a type by the word the person types, without publishing on Enter (TDM-085 v1)", async () => {
  open({ contacts: [whatsapp] });
  await userEvent.type(screen.getByLabelText("Procure pelo que você faz"), "bol{Enter}");
  expect(mocks.create).not.toHaveBeenCalled();
  expect(screen.getByText("1 tipo encontrado")).toHaveAttribute("role", "status");
  await userEvent.click(screen.getByRole("button", { name: "Bolos" }));
  expect(screen.getByLabelText("Que tipo de negócio é o seu?")).toHaveValue("food:cakes");
});

async function publishAsking(text: string) {
  open({ contacts: [whatsapp] }, true);
  await userEvent.selectOptions(screen.getByLabelText("Que tipo de negócio é o seu?"), "food:cakes");
  await userEvent.type(screen.getByLabelText("Não achou o seu tipo? Diga qual é (opcional)"), text);
  await userEvent.click(screen.getByRole("button", { name: "Publicar minha página" }));
}

test("publishes with the chosen type and sends the missing one afterwards (TDM-076 v1)", async () => {
  mocks.requestType.mockResolvedValue(true);
  await publishAsking("passeio de barco");
  await vi.waitFor(() => expect(mocks.push).toHaveBeenCalled());
  expect(mocks.create.mock.calls[0]![0].get("activityAreas")).toBe(JSON.stringify([{ categoryId: "food", subcategoryId: "cakes" }]));
  expect(mocks.requestType).toHaveBeenCalledWith("profile", "passeio de barco");
});

test("tells the person when the page is up but the request was not kept", async () => {
  mocks.requestType.mockResolvedValue(false);
  await publishAsking("passeio de barco");
  expect(await screen.findByText(/Não recebemos o pedido do tipo “passeio de barco”/u)).toBeVisible();
});

test("offers no request field while the release is off", () => {
  open({ contacts: [whatsapp] });
  expect(screen.queryByLabelText("Não achou o seu tipo? Diga qual é (opcional)")).toBeNull();
});
