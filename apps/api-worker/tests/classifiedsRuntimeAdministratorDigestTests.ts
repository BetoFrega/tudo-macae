import { expect, test } from "vitest";
import { createAdministratorDigest } from "@tudomacae/advertiser-identity/administratorDigest";
import { administratorDigestMail } from "../lib/administratorDigestMail";
import { createClassifiedsAdministratorDigestStore, recordFailedNotices } from "../lib/db/classifiedsAdministratorDigest";
import { createClassifiedsPersistence } from "../classifieds";
import { classifiedsDatabase, profile, save } from "./classifiedsRuntimeHarness";

/** 08:00 in Macaé, on a day no other test publishes. */
const morning = Date.UTC(2027, 5, 10, 11);
const hour = 60 * 60 * 1000;

test("concurrent runs send one digest with the day's pages, ads and failed notices, without the accounts behind them", async () => {
  const page = (id: string, fields: object) => save({ kind: "profile", id, body: { ...profile(id).body, createdAt: morning - hour, ...fields } });
  await page("digest-business", { title: "Padaria <Sol>", userId: "digest-owner" });
  await page("digest-internal", { title: "Interno", userId: "digest-admin" });
  await page("digest-trashed", { title: "Na lixeira", userId: "digest-owner", trashedAt: morning - hour });
  const ad = { userId: "digest-owner", title: "Bicicleta", slug: "bicicleta", text: "Boa", categoryId: "c", subcategoryId: "s", status: "active", images: [], createdAt: morning - hour };
  await save({ kind: "ad", id: "digest-ad", body: ad });
  await save({ kind: "ad", id: "digest-draft", body: { ...ad, publicationState: "pending" } });
  await save({ kind: "ad", id: "digest-journey", body: { ...ad, testFixture: true } });
  await save({ kind: "ad", id: "digest-trashed-ad", body: { ...ad, status: "paused", trashRestoreStatus: "active" } });
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  await recordFailedNotices(persistence, [{ businessId: "digest-business", businessTitle: "Padaria <Sol>", recipient: "claimant", at: morning - hour }]);
  const mails: ReturnType<typeof administratorDigestMail>[] = [];
  const digest = createAdministratorDigest({
    store: createClassifiedsAdministratorDigestStore(persistence),
    administratorEmails: async () => ["a@tudomacae.test"],
    internalAccounts: async () => new Set(["digest-admin"]),
    send: async (to, news) => {
      mails.push(administratorDigestMail(to, news, "https://tudomacae.test"));
    },
  });

  const runs = await Promise.all([digest.sendDue(morning), digest.sendDue(morning)]);

  expect(runs.map(run => run.sent).sort()).toEqual([0, 1]);
  expect(mails).toHaveLength(1);
  expect(mails[0]).toMatchObject({ to: "a@tudomacae.test", subject: "Tudo Macaé hoje: 1 aviso não foi enviado, 1 página nova, 1 anúncio novo" });
  expect(mails[0]!.text).toContain("https://tudomacae.test/admin/perfis/digest-business");
  expect(mails[0]!.text).toContain("https://tudomacae.test/anuncio/digest-ad/bicicleta");
  expect(mails[0]!.html).toContain("Padaria &lt;Sol&gt;: avise quem pediu para assumir o negócio");
  expect(JSON.stringify(mails)).not.toContain("digest-owner");
  expect(await digest.sendDue(morning + 24 * hour)).toEqual({ news: 0, sent: 0, failed: 0 });
});
