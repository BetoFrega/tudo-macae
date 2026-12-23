import { expect, test } from "vitest";
import { createAdministratorDigest, type AdministratorDigest, type NewListing } from "../administratorDigest";

const hour = 60 * 60 * 1000;
/** 08:00 in Macaé. */
const morning = Date.UTC(2026, 11, 23, 11);

const listing = (id: string, createdAt: number, ownerId: string | undefined = "ana"): NewListing => ({ id, title: id, slug: "", ownerId, createdAt });

function fixture(stored: Partial<AdministratorDigest>, failing: string[] = []) {
  const state: { day: string | undefined; closedAt: number | undefined } = { day: undefined, closedAt: undefined };
  const all: AdministratorDigest = { profiles: [], ads: [], failedNotices: [], ...stored };
  const sent: { to: string; digest: AdministratorDigest }[] = [];
  const down = new Set(failing);
  const digest = createAdministratorDigest({
    store: {
      reserveDay: async (day) => {
        if (state.day === day) return false;
        state.day = day;
        return { closedAt: state.closedAt };
      },
      releaseDay: async () => {
        state.day = undefined;
      },
      close: async (closedAt) => {
        state.closedAt = closedAt;
        all.failedNotices = all.failedNotices.filter(({ at }) => at > closedAt);
      },
      read: async () => all,
    },
    administratorEmails: async () => ["a@admin.test", "b@admin.test"],
    internalAccounts: async () => new Set(["admin"]),
    send: async (to, value) => {
      if (down.has(to)) throw new Error("provider down");
      sent.push({ to, digest: value });
    },
  });
  return { digest, sent, all, down };
}

test("from 8 in Macaé, each administrator hears once what people published since the last digest", async () => {
  const f = fixture({ profiles: [listing("padaria", morning - hour), listing("antiga", morning - 25 * hour)], ads: [listing("bicicleta", morning - 2 * hour)] });

  expect(await f.digest.sendDue(morning - 1)).toMatchObject({ sent: 0 });
  expect(await f.digest.sendDue(morning)).toEqual({ news: 2, sent: 2, failed: 0 });
  expect(f.sent.map(mail => mail.to)).toEqual(["a@admin.test", "b@admin.test"]);
  expect(f.sent[0]!.digest).toMatchObject({ profiles: [{ id: "padaria" }], ads: [{ id: "bicicleta" }] });

  f.all.ads.push(listing("fogão", morning + hour));
  expect(await f.digest.sendDue(morning + 2 * hour)).toMatchObject({ sent: 0 });
  await f.digest.sendDue(morning + 24 * hour);
  expect(f.sent.at(-1)!.digest).toMatchObject({ profiles: [], ads: [{ id: "fogão" }] });
});

test("a day without news sends nothing: internal accounts and pages without an owner do not count", async () => {
  const f = fixture({ profiles: [{ ...listing("importado", morning - hour), ownerId: undefined }], ads: [listing("teste", morning - hour, "admin")] });

  expect(await f.digest.sendDue(morning)).toEqual({ news: 0, sent: 0, failed: 0 });
  expect(f.sent).toEqual([]);
});

test("a failed notice is news once", async () => {
  const f = fixture({ failedNotices: [{ businessId: "padaria", businessTitle: "Padaria", recipient: "claimant", at: morning - hour }] });

  expect(await f.digest.sendDue(morning)).toMatchObject({ news: 1, sent: 2 });
  expect(await f.digest.sendDue(morning + 24 * hour)).toMatchObject({ news: 0 });
});

test("news nobody received is sent again on a later run of the same day", async () => {
  const f = fixture({ ads: [listing("bicicleta", morning - hour)] }, ["a@admin.test", "b@admin.test"]);

  expect(await f.digest.sendDue(morning)).toEqual({ news: 1, sent: 0, failed: 2 });
  f.down.clear();
  expect(await f.digest.sendDue(morning + hour)).toEqual({ news: 1, sent: 2, failed: 0 });
});
