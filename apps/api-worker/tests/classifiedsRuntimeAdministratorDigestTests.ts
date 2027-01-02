import { expect, test } from "vitest";
import { createAdministratorDigest } from "@tudomacae/advertiser-identity/administratorDigest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import type { BusinessClaimMail } from "../lib/businessClaimMail";
import { createClassifiedsAdministratorDigestStore } from "../lib/db/classifiedsAdministratorDigest";
import { ad, classifiedsDatabase, now as fiveInMacae, profile, save } from "./classifiedsRuntimeHarness";

const hour = 60 * 60 * 1000;
const eight = fiveInMacae + 3 * hour;
const actor = { uid: "claimant", admin: false, editor: false, email: "dono@example.test", emailVerified: true, channel: "administration" as const };
const hidden = { hiddenAt: fiveInMacae, rule: "misleading", reason: "Golpe" };
const claimable = (id: string, title: string) => {
  const { userId: _, ...body } = profile(id).body;
  return { kind: "profile", id, body: { ...body, title, claimable: true, source: { url: `https://source.test/${id}`, checkedAt: fiveInMacae } } };
};

test("the daily digest reports new Businesses, new Ads and the claim notices that failed, then only what came after", async () => {
  await save(claimable("cafe", "Café <Arte>"), ad("bike"),
    { ...ad("draft"), body: { ...ad("draft").body, publicationState: "pending" } },
    // Enough older Perfis to need a second page, all outside the window.
    ...Array.from({ length: 13 }, (_, index) => ({ ...profile(`old-${index}`), body: { ...profile().body, title: `Antigo ${index}`, identityType: "business", createdAt: eight - 40 * hour } })));
  await save(
    { ...ad("trashed"), body: { ...ad("trashed").body, status: "paused", trashRestoreStatus: "active" } },
    { ...ad("staff"), body: { ...ad("staff").body, userId: "staff" } },
    { ...ad("hidden"), body: { ...ad("hidden").body, moderation: hidden } },
    { ...profile("closed"), body: { ...profile("closed").body, createdAt: eight - 40 * hour, moderation: hidden } },
    { ...ad("of-hidden"), body: { ...ad("of-hidden").body, advertiserProfileId: "closed" } },
  );
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const administrators = ["a@tudomacae.test", "b@tudomacae.test"];
  const claimant = createClassifiedsCapabilities({ persistence, actor, correlationId: "digest", now: () => fiveInMacae, publicOrigin: "https://tudomacae.test",
    administratorEmails: async () => administrators, sendMail: async () => { throw new Error("provider down"); } });
  const { warn } = console;
  console.warn = () => {};
  try {
    await claimant.write("claims.submit", { businessId: "cafe", responsibleName: "Ana", cnpj: "11.222.333/0001-81", operationId: "digest-claim" });
  }
  finally {
    console.warn = warn;
  }

  const mails: BusinessClaimMail[] = [];
  const digest = createAdministratorDigest({
    store: createClassifiedsAdministratorDigestStore(persistence), administratorEmails: async () => administrators,
    internalAccounts: async () => new Set(["staff"]),
    send: async (to, value) => void mails.push(administratorDigestMail(to, value, "https://tudomacae.test")),
  });
  // Two administrators missed one notice: one line, not two.
  expect(await digest.run(eight)).toEqual({ due: true, businesses: 1, ads: 1, noticeFailures: 1, openReports: 0, sent: 2, failed: 0 });
  expect(mails.map(mail => [mail.to, mail.subject])).toEqual(administrators.map(to => [to, "Resumo do Tudo Macaé: 1 Negócio novo, 1 Anúncio novo, 1 aviso não enviado"]));
  const { text, html } = mails[0]!;
  // An open report stays in every digest until it is decided, so the introduction claims nothing about age.
  expect(text.startsWith("Resumo do Tudo Macaé:\n\n")).toBe(true);
  expect(text).toContain("- Café <Arte> (reivindicável)\n  https://tudomacae.test/admin/perfis/cafe");
  expect(text).toContain("https://tudomacae.test/anuncio/bike/");
  expect(text).toContain("O aviso de um pedido para assumir Café <Arte> não chegou a algum administrador.");
  expect(html).toContain("Café &lt;Arte&gt;");
  expect(html).not.toContain("<Arte>");
  expect(text + html).not.toContain("dono@example.test");

  await save({ ...ad("bolo"), body: { ...ad("bolo").body, title: "Bolo", createdAt: eight + hour } });
  expect(await digest.run(eight + 2 * hour)).toEqual({ due: false });
  expect(await digest.run(eight + 24 * hour)).toMatchObject({ businesses: 0, ads: 1, noticeFailures: 0, sent: 2 });
});
