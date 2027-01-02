import { strict as assert } from "node:assert";
import type { createAdministratorDigest } from "../administratorDigest";
export async function run(module: { createAdministratorDigest: typeof createAdministratorDigest }) {
  const sent: string[] = [];
  const digest = module.createAdministratorDigest({
    store: { checkedThrough: async () => undefined, saveCheckedThrough: async () => {}, readSince: async since => ({ profiles: [], ads: [{ id: "ad", title: "Anúncio", slug: "anuncio", createdAt: since + 1 }], noticeFailures: [], openReports: [] }) },
    administratorEmails: async () => ["a@example.test"],
    internalAccounts: async () => new Set(),
    send: async to => void sent.push(to),
  });
  assert.deepEqual(await digest.run(Date.UTC(2026, 11, 23, 11)), { due: true, businesses: 0, ads: 1, noticeFailures: 0, openReports: 0, sent: 1, failed: 0 });
  assert.deepEqual(sent, ["a@example.test"]);
}
