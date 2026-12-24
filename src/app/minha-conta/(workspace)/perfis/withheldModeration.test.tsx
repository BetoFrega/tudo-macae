// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { prerender } from "react-dom/static";
import { beforeEach, expect, test, vi } from "vitest";
import AdvertiserProfilesPage from "./page";
import BusinessCompletionPage from "./[profileId]/concluido/page";

const profile = { id: "oficina", title: "Oficina", description: "Conserto", contacts: [] };
const readiness = vi.hoisted(() => ({ current: { business: null as null | { id: string; title: string }, missing: [] as string[] } }));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), useRouter: () => ({}) }));
vi.mock("@/features/advertiser-profile/actions/getAdvertiserProfile", () => ({ getAdvertiserProfile: async () => profile }));
vi.mock("@/features/advertiser-profile/actions/getUserAdvertiserProfiles", () => ({ getUserAdvertiserProfiles: async () => [profile], getTrashedAdvertiserProfiles: async () => [] }));
vi.mock("@/features/advertiser-profile/components/ProfileTrashControls", () => ({ TrashProfileButton: () => null, RestoreProfileButton: () => null }));
vi.mock("@/features/moderation/ModerationNotice", () => ({ ModerationNotice: () => null }));
vi.mock("@/integrations/advertiser-identity/businessReferralVisibility", () => ({ businessReferralProgramVisible: async () => false }));
vi.mock("@/integrations/advertiser-identity/businessPointsStoreVisibility", () => ({ businessPointsStoreVisible: async () => false }));
vi.mock("@/packages/classifieds-api", () => ({
  assessBusinessReferralsUseCase: async () => [],
  assessBusinessUseCase: async () => readiness.current,
  assessBusinessesUseCase: async () => [readiness.current],
}));

beforeEach(() => {
  readiness.current = { business: null, missing: [] };
});

async function show(page: ReactNode) {
  const { prelude } = await prerender(page);
  document.body.innerHTML = await new Response(prelude).text();
}

const list = (salvo?: string) => show(<AdvertiserProfilesPage params={Promise.resolve({})} searchParams={Promise.resolve(salvo ? { salvo } : {})} />);
const completion = () => show(<BusinessCompletionPage params={Promise.resolve({ profileId: profile.id })} searchParams={Promise.resolve({})} />);

test("a Negócio hidden without notice reaches its owner with no missing requirement and no catalog claim", async () => {
  await list();
  expect(screen.getByRole("link", { name: "Editar: Oficina", hidden: true })).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/catálogo/u);
  await completion();
  expect(document.body).toHaveTextContent("Cadastro salvo.");
  expect(screen.getByRole("link", { name: "Editar", hidden: true })).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/falta/iu);
});

test("an incomplete Negócio still names what is missing", async () => {
  readiness.current = { business: null, missing: ["contact"] };
  await list();
  expect(screen.getByRole("link", { name: "Completar cadastro: Oficina", hidden: true })).toBeInTheDocument();
  expect(document.body).toHaveTextContent(/Para aparecer no catálogo, falta: .*contato/u);
  await completion();
  expect(document.body).toHaveTextContent(/ainda não aparece no catálogo\. Falta: .*contato/u);
});

test("the list confirms a save only on arrival from the form", async () => {
  await list();
  expect(document.body).not.toHaveTextContent("Cadastro salvo.");
  await list("1");
  expect(document.body).toHaveTextContent("Cadastro salvo.");
});
