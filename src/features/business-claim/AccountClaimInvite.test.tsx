// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { AccountClaimInvite } from "./AccountClaimInvite";

const state = vi.hoisted(() => ({
  released: true, user: { uid: "ana", emailVerified: true } as { uid: string; emailVerified: boolean } | null,
  claim: null as unknown, whatsapp: null as unknown,
}));
vi.mock("@/integrations/advertiser-identity/businessClaimVisibility", () => ({ businessClaimWhatsappVisible: async () => state.released }));
vi.mock("@/features/authentication/actions/getCurrentUser", () => ({ getCurrentUser: async () => state.user }));
vi.mock("@/packages/classifieds-api/businessClaims", () => ({ businessClaims: {
  readOwn: async () => ({ claim: state.claim }),
  readWhatsapp: async () => {
    if (state.whatsapp instanceof Error) throw state.whatsapp;
    return state.whatsapp;
  },
} }));

beforeEach(() => {
  Object.assign(state, { released: true, user: { uid: "ana", emailVerified: true }, claim: null, whatsapp: null });
});

const linkName = async () => {
  render(await AccountClaimInvite({ business: { id: "cafe", title: "Café" } }));
  const link = screen.getByRole("link");
  expect(link).toHaveAttribute("href", "/negocio/cafe/cafe/reivindicar");
  return link.textContent;
};

test.each<[string, Partial<typeof state>]>([
  ["a request under review", { claim: { status: "pending" } }],
  ["a request waiting for the message", { whatsapp: { request: { status: "waiting" } } }],
  ["a request that needs a review", { whatsapp: { request: { status: "suspended" } } }],
])("%s is followed from the public page", async (_case, open) => {
  Object.assign(state, open);
  expect(await linkName()).toBe("Acompanhar pedido");
});

test.each<[string, Partial<typeof state>]>([
  ["the release is off", { released: false, claim: { status: "pending" } }],
  ["nobody is signed in", { user: null, claim: { status: "pending" } }],
  ["the request expired or was refused", { claim: { status: "rejected" }, whatsapp: { request: { status: "expired" } } }],
  ["the requests cannot be read", { whatsapp: new Error("unavailable") }],
])("the ordinary invite stays when %s", async (_case, closed) => {
  Object.assign(state, closed);
  expect(await linkName()).toBe("Assumir esta página");
});
