import { expect, test } from "vitest";
import { createAdministratorDigest, type AdministratorDigest, type AdministratorDigestNews } from "../administratorDigest";
import type { AdvertiserProfileData } from "../model";

const hour = 60 * 60 * 1000;
/** The last minutes of each window wait for the next digest. */
const settling = 5 * 60 * 1000;
/** 8h of 23 December in Macaé (UTC-3). */
const eight = Date.UTC(2026, 11, 23, 11);
const business = (id: string, fields: Partial<AdvertiserProfileData> = {}): AdvertiserProfileData => ({
  id, title: `Negócio ${id}`, description: "", userId: "owner", identityType: "business", createdAt: eight - hour, updatedAt: eight - hour, ...fields,
});
const ad = (id: string, fields: Partial<AdministratorDigestNews["ads"][number]> = {}) => ({ id, title: `Anúncio ${id}`, slug: id, createdAt: eight - hour, ...fields });
const failure = (at: number) => ({ businessId: "cafe", businessTitle: "Café", audience: "administrators" as const, at });

function fixture(news: Partial<AdministratorDigestNews> = {}, { checked, refuse = [], administrators = ["a@example.test", "b@example.test"] }: { checked?: number; refuse?: string[]; administrators?: string[] } = {}) {
  const state = { checked, refuse, sent: [] as { to: string; digest: AdministratorDigest }[], reads: [] as number[] };
  const digest = createAdministratorDigest({
    store: {
      checkedThrough: async () => state.checked,
      readSince: async (since) => {
        state.reads.push(since);
        return { profiles: [], ads: [], noticeFailures: [], openReports: [], ...news };
      },
      saveCheckedThrough: async (at) => { state.checked = at; },
    },
    administratorEmails: async () => administrators,
    internalAccounts: async () => new Set(["staff"]),
    send: async (to, value) => {
      if (state.refuse.includes(to)) throw new Error("refused");
      state.sent.push({ to, digest: value });
    },
  });
  return { digest, state };
}

test("goes out to every administrator from 8h in Macaé, once per day", async () => {
  const { digest, state } = fixture({ profiles: [business("cafe")], ads: [ad("bike")] });
  expect(await digest.run(eight - 1)).toEqual({ due: false });
  expect(state.reads).toEqual([]);

  expect(await digest.run(eight)).toEqual({ due: true, businesses: 1, ads: 1, noticeFailures: 0, openReports: 0, sent: 2, failed: 0 });
  expect(state.sent.map(({ to }) => to)).toEqual(["a@example.test", "b@example.test"]);
  expect(state.sent[0]!.digest).toEqual({ businesses: [{ id: "cafe", title: "Negócio cafe", claimable: false }], ads: [{ id: "bike", title: "Anúncio bike", slug: "bike" }], noticeFailures: [], openReports: [] });

  expect(await digest.run(eight + hour)).toEqual({ due: false });
  expect(await digest.run(eight + 15 * hour)).toEqual({ due: false });
  expect(state.sent).toHaveLength(2);
});

test("sends nothing on a day without news and starts the next window there", async () => {
  const { digest, state } = fixture();
  expect(await digest.run(eight)).toMatchObject({ due: true, sent: 0 });
  expect(state.sent).toEqual([]);
  await digest.run(eight + 24 * hour);
  expect(state.reads).toEqual([eight - settling - 24 * hour, eight - settling]);
});

test("reports each item in exactly one digest, by when it became public", async () => {
  const since = eight - 24 * hour;
  const { digest, state } = fixture({
    profiles: [business("edge", { createdAt: since }), business("new", { createdAt: since + 1 }), business("later", { createdAt: eight + 1 })],
    ads: [ad("old-draft", { createdAt: since - 90 * hour, publishedAt: eight - hour }), ad("reported", { createdAt: since })],
    noticeFailures: [failure(since), failure(eight - settling)],
  }, { checked: since });
  await digest.run(eight);
  const { digest: sent } = state.sent[0]!;
  expect(sent.businesses.map(({ id }) => id)).toEqual(["new"]);
  expect(sent.ads.map(({ id }) => id)).toEqual(["old-draft"]);
  expect(sent.noticeFailures.map(({ at }) => at)).toEqual([eight - settling]);
});

test("a record dated before the check but saved after it goes out in the next digest", async () => {
  const news = { ads: [] as ReturnType<typeof ad>[] };
  const { digest, state } = fixture(news, { checked: eight - 24 * hour });
  await digest.run(eight);
  news.ads.push(ad("saving", { createdAt: eight - 1 }));
  await digest.run(eight + 24 * hour);
  expect(state.sent[0]!.digest.ads.map(({ id }) => id)).toEqual(["saving"]);
});

test("leaves out people, drafts, trash, staff and the production journey's test data", async () => {
  const { digest, state } = fixture({
    profiles: [business("person", { identityType: "personal" }), business("trashed", { trashedAt: eight }), business("journey", { testFixture: true }), business("staff", { userId: "staff" })],
    ads: [ad("draft", { publicationState: "pending" }), ad("deleting", { deleting: true }), ad("journey", { testFixture: true }), ad("trashed", { trashRestoreStatus: "active" }), ad("staff", { userId: "staff" })],
  });
  expect(await digest.run(eight)).toMatchObject({ due: true, businesses: 0, ads: 0 });
  expect(state.sent).toEqual([]);
});

test("marks a claimable Business", async () => {
  const { userId: _, identityType: __, ...unowned } = business("open");
  const { digest, state } = fixture({ profiles: [{ ...unowned, claimable: true, source: { url: "https://source.test", checkedAt: 1 } }] });
  await digest.run(eight);
  expect(state.sent[0]!.digest.businesses).toEqual([{ id: "open", title: "Negócio open", claimable: true }]);
});

test("repeats the same window on the next run while no administrator received it", async () => {
  const { digest, state } = fixture({ noticeFailures: [failure(eight - hour)] }, { refuse: ["a@example.test", "b@example.test"] });
  await expect(digest.run(eight)).rejects.toThrow("refused");
  expect(state.checked).toBeUndefined();

  state.refuse = ["a@example.test"];
  expect(await digest.run(eight + hour)).toEqual({ due: true, openReports: 0, businesses: 0, ads: 0, noticeFailures: 1, sent: 1, failed: 1 });
  expect(await digest.run(eight + 2 * hour)).toEqual({ due: false });
});

test("open reports go out every day until an administrator decides, oldest first (TDM-041 v1)", async () => {
  const report = (title: string, createdAt: number) => ({ title, category: "spam" as const, createdAt });
  const { digest, state } = fixture({ openReports: [report("Nova", eight), report("Antiga", eight - 90 * hour)] }, { checked: eight - 24 * hour });
  expect(await digest.run(eight)).toMatchObject({ due: true, openReports: 2, sent: 2 });
  expect(state.sent[0]!.digest.openReports.map(({ title }) => title)).toEqual(["Antiga", "Nova"]);
});
