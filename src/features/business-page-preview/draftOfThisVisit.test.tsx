// @vitest-environment jsdom
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import type { NewPageDraft } from "./newPageDraft";
import { PublishNewPage } from "./PublishNewPage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/integrations/analytics/posthog", () => ({ default: { capture: vi.fn() } }));
vi.mock("@/features/advertiser-profile/actions/createAdvertiserProfile", () => ({ createAdvertiserProfile: vi.fn() }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: vi.fn() }));
vi.mock("@/features/advertiser-profile/actions/uploadProfilePhoto", () => ({ uploadProfilePhoto: vi.fn() }));

const page = <PublishNewPage categories={[]} surface="home" />;
const bakery: NewPageDraft = { id: "bakery", title: "Padaria", ready: true };
const studio: NewPageDraft = { id: "studio", title: "Ateliê", ready: true };

function keep(draft: NewPageDraft) {
  window.localStorage.setItem("tudo-macae:page-draft:v1:novo", JSON.stringify(draft));
  window.dispatchEvent(new StorageEvent("storage"));
}
const seeFirst = () => screen.queryByRole("heading", { name: "Antes, veja a página de Ateliê" });
const publish = () => screen.queryByRole("button", { name: "Publicar minha página" });

beforeEach(() => window.localStorage.clear());

test("a page that another tab put in place of this one is seen before it is published", async () => {
  keep(bakery);
  const { rerender } = render(<Activity>{page}</Activity>);
  await userEvent.click(publish()!);
  act(() => keep(studio));
  await waitFor(() => expect(seeFirst()).toHaveFocus());
  expect(screen.getByRole("link", { name: "Ver a página" })).toHaveAttribute("href", "/crie-sua-pagina?entrada=home");
  expect(publish()).not.toBeInTheDocument();

  rerender(<Activity mode="hidden">{page}</Activity>);
  rerender(<Activity>{page}</Activity>);
  expect(publish()).toBeVisible();
});

test("a page whose questions were not finished is not published", () => {
  keep({ ...studio, ready: false });
  render(page);
  expect(seeFirst()).toBeVisible();
  expect(publish()).not.toBeInTheDocument();
});
