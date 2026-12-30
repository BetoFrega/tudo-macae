// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { PublishNewPage } from "./PublishNewPage";

const mocks = vi.hoisted(() => ({ push: vi.fn(), create: vi.fn(), upload: vi.fn(), read: vi.fn(), capture: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: mocks.capture } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: mocks.create }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: mocks.read }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: mocks.upload }));

const categories = [{ id: "food", name: "Comida", isActive: true, subcategories: [{ id: "cakes", name: "Bolos", isActive: true }, { id: "old", name: "Antiga", isActive: false }] }];
const draftKey = "tudo-macae:page-draft:v1:novo";
const draftId = "11111111-1111-4111-8111-111111111111";
const whatsapp = { number: "22999998888", isWhatsapp: true };
function open(draft: Record<string, unknown>) {
  window.localStorage.setItem(draftKey, JSON.stringify({ id: draftId, title: "Bolos da Ana", ready: true, ...draft }));
  return render(<PublishNewPage categories={categories} surface="home" chosenDraftId={draftId} />);
}
const publish = () => userEvent.click(screen.getByRole("button", { name: "Publicar minha página" }));
const sent = (attempt: number) => Object.fromEntries(mocks.create.mock.calls[attempt]![0] as FormData);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([])));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  window.localStorage.clear();
  mocks.create.mockResolvedValue({ success: true, profileId: "profile", revision: 1 });
});

test("suggests a type from what was written and leaves the choice to the person (TDM-071 v2)", async () => {
  open({ description: "Faço bolos por encomenda", contacts: [whatsapp] });
  const type = screen.getByLabelText("Que tipo de negócio é o seu?");
  expect(type).toHaveValue("");

  await userEvent.click(screen.getByRole("button", { name: "Bolos" }));
  expect(type).toHaveValue("food:cakes");
  await publish();
  expect(sent(0).activityAreas).toBe(JSON.stringify([{ categoryId: "food", subcategoryId: "cakes" }]));
});

test("finds a type by the word the person types, without publishing on Enter", async () => {
  open({ contacts: [whatsapp] });
  expect(screen.queryByRole("group", { name: "Sugestões pelo que você escreveu" })).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Procure pelo que você faz"), "bol{Enter}");
  expect(mocks.create).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Bolos" }));
  expect(screen.getByLabelText("Que tipo de negócio é o seu?")).toHaveValue("food:cakes");
});
