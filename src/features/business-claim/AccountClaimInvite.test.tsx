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

const shownLink = async () => {
  render(await AccountClaimInvite({ business: { id: "cafe", title: "Café" }, entryPath: "/comparar" }));
  const link = screen.getByRole("link");
  return [link.textContent, link.getAttribute("href")];
};

test.each<[string, Partial<typeof state>]>([
  ["a request under review", { claim: { status: "pending" } }],
  ["a request waiting for the message", { whatsapp: { request: { status: "waiting" } } }],
  ["a request that needs a review", { whatsapp: { request: { status: "suspended" } } }],
])("%s is followed from the public page", async (_case, open) => {
  Object.assign(state, open);
  expect(await shownLink()).toEqual(["Acompanhar pedido", "/negocio/cafe/cafe/reivindicar"]);
});

test.each<[string, Partial<typeof state>]>([
  ["the release is off", { released: false, claim: { status: "pending" } }],
  ["nobody is signed in", { user: null, claim: { status: "pending" } }],
  ["the request expired or was refused", { claim: { status: "rejected" }, whatsapp: { request: { status: "expired" } } }],
  ["the requests cannot be read", { whatsapp: new Error("unavailable") }],
])("the ordinary invite stays when %s", async (_case, closed) => {
  Object.assign(state, closed);
  expect(await shownLink()).toEqual(["Assumir esta página", "/comparar"]);
});
