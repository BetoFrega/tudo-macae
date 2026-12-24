import { expect, test } from "vitest";
import { createBusinessReferralInvites, type BusinessReferralInviteSources } from "../businessReferral";

const trilhas = { id: "trilhas-01", title: "Trilhas do Sana" };
const bolos = { id: "bolos-02", title: "Bolos da Bia" };

function invites(sources: Partial<BusinessReferralInviteSources> = {}) {
  return createBusinessReferralInvites({
    programVisible: async () => true,
    publicBusiness: async id => [trilhas, bolos].find(business => business.id === id) ?? null,
    viewer: async () => ({ signedIn: false, profileIds: [] }),
    ...sources,
  });
}

test("names the linked Business on a first visit", async () => {
  await expect(invites().forArrival({ link: trilhas.id, kept: undefined })).resolves.toEqual({ referrerTitle: "Trilhas do Sana", signedIn: false });
});

test("names the Business an earlier invite left in the browser, while the link preview keeps the linked one", async () => {
  await expect(invites().forArrival({ link: trilhas.id, kept: bolos.id })).resolves.toMatchObject({ referrerTitle: "Bolos da Bia" });
  await expect(invites().linkedReferrer(trilhas.id)).resolves.toEqual(trilhas);
});

test("invites a signed-in person, but never to refer their own Business to themselves", async () => {
  const owner = invites({ viewer: async () => ({ signedIn: true, profileIds: [bolos.id] }) });
  await expect(owner.forArrival({ link: trilhas.id, kept: undefined })).resolves.toEqual({ referrerTitle: "Trilhas do Sana", signedIn: true });
  await expect(owner.forArrival({ link: bolos.id, kept: undefined })).resolves.toBeNull();
});

test("shows no invite when the visitor is unknown, since they may own the Business", async () => {
  await expect(invites({ viewer: async () => null }).forArrival({ link: trilhas.id, kept: undefined })).resolves.toBeNull();
});

test("shows no invite when the kept Business can no longer receive the referral", async () => {
  await expect(invites().forArrival({ link: trilhas.id, kept: "apagado-03" })).resolves.toBeNull();
});

test.each([undefined, "<script>", "apagado-03"])("shows no invite for a link without a public Business (%s)", async (link) => {
  await expect(invites().forArrival({ link, kept: bolos.id })).resolves.toBeNull();
});

test("shows no invite and reads no Business while the program is hidden", async () => {
  const hidden = invites({ programVisible: async () => false, publicBusiness: () => Promise.reject(new Error("read while hidden")) });
  await expect(hidden.linkedReferrer(trilhas.id)).resolves.toBeNull();
  await expect(hidden.forArrival({ link: trilhas.id, kept: undefined })).resolves.toBeNull();
});
