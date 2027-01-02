import { describe, expect, test } from "vitest";
import { createBusinessOfferNotices, offerNoticeDeliveryWindow, offerNoticeInterval, offerNoticeNewAdWindow, offerNoticeRecipientLimit, type OfferNoticeCandidate, type OfferNoticeDelivery, type OfferNoticeMessage, type OfferNoticeSpend } from "../businessOfferNotice";
import { createOffersConsent, type OffersConsent } from "../offersConsent";
import type { AdvertiserProfileData } from "../model";

const day = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 23, 15);
const area = { categoryId: "doces", subcategoryId: "bolos" };
const bolos: AdvertiserProfileData = { id: "bolos", userId: "ana", title: "Bolos da Ana", description: "", contacts: [{ number: "22999990000", isWhatsapp: true }], activityAreas: [area], createdAt: 1, updatedAt: 1 };
const ad = { id: "bolo-de-pote", title: "Bolo de pote", slug: "bolo-de-pote", businessId: "bolos", published: true, hidden: false, publishedAt: start, photoPath: "ad-images/bolo.jpg" };
/** Another Ad of the same Business, published a week after the first. */
const novo = { ...ad, id: "brigadeiro", title: "Brigadeiro", slug: "brigadeiro", publishedAt: start + 7 * day };
const consented = (userId: string, email = `${userId}@example.test`): OfferNoticeCandidate => ({ userId, email, emailVerified: true, consent: { granted: true, unsubscribeToken: `token-${userId}` } });

function notices(options: { noOwnerAddress?: boolean; earned?: number; favoriters?: OfferNoticeCandidate[]; failing?: string[]; late?: string[]; stalled?: boolean; raced?: boolean; accountsDown?: boolean; revokedWhileSpending?: string[]; redrawn?: boolean; business?: AdvertiserProfileData } = {}) {
  let reads = 0;
  const spends = new Map<string, OfferNoticeSpend>();
  const releasedAds = new Set<string>();
  const sent: OfferNoticeMessage[] = [];
  // Like `waitUntil`: the press answers before delivery ends.
  const deliveries: Promise<OfferNoticeDelivery>[] = [];
  const released: { businessId: string; spends: number }[] = [];
  const pressed: { businessId: string; adId: string; idempotencyKey: string }[] = [];
  const revoked = new Set<string>();
  let now = start;
  const earned = options.earned ?? 20;
  const spent = () => [...spends.values()].reduce((sum, spend) => sum + spend.points, 0);
  const subject = createBusinessOfferNotices({
    now: () => now,
    progress: { assess: async () => [{ businessId: "bolos", hasWhatsapp: true, hasPublishedAd: true, validReferrals: 1, points: earned, balance: Math.max(0, earned - spent()) }] },
    deliver: async (message) => {
      // A Worker that stops mid-delivery never comes back to finish the spend.
      if (options.stalled) await new Promise(() => {});
      if (options.failing?.includes(message.to)) throw new Error("refused");
      if (options.late?.includes(message.to)) return "uncertain";
      sent.push(message);
      return "accepted";
    },
    afterResponse: async (delivery, notice) => {
      deliveries.push(delivery);
      pressed.push(notice);
    },
    released: report => released.push(report),
    activityAreas: { isActive: async () => true },
    store: {
      ad: async id => (id === ad.id ? ad : id === novo.id ? novo : id === "old" ? { ...ad, id, publishedAt: start - offerNoticeNewAdWindow - 1 } : id === "paused" ? { ...ad, id, published: false } : id === "hidden" ? { ...ad, id, hidden: true } : null),
      business: async id => (id === "bolos" ? options.business ?? bolos : null),
      confirmedAddress: async userId => (options.noOwnerAddress ? undefined : `${userId}@example.test`),
      favoriters: async () => {
        if (options.accountsDown) throw new Error("account database unavailable");
        const favoriters = options.favoriters ?? [consented("bia"), consented("caio")];
        const drawn = options.redrawn && reads++ % 2 === 1 ? [...favoriters].reverse() : favoriters;
        return drawn.map(candidate => (revoked.has(candidate.userId) ? { ...candidate, consent: { ...candidate.consent!, granted: false } } : candidate));
      },
      lastSpentAt: async () => Math.max(...[...spends.values()].map(spend => spend.spentAt)) || undefined,
      announced: async adId => releasedAds.has(adId) || [...spends.values()].some(spend => spend.adId === adId),
      findSpend: async id => spends.get(id) ?? null,
      spend: async (spend, guard) => {
        // The revocation finishes while the spend is being written, after the quote read the consents.
        for (const userId of options.revokedWhileSpending ?? []) revoked.add(userId);
        // Another press with the same key inserted and finished its spend first.
        if (options.raced && !spends.has(spend.id)) {
          spends.set(spend.id, { ...spend, deliveredAt: now });
          return false;
        }
        if (spends.has(spend.id) || guard.earned - spent() < spend.points || [...spends.values()].some(item => item.spentAt > guard.notBefore)) return false;
        spends.set(spend.id, spend);
        return true;
      },
      refund: async (id) => {
        spends.delete(id);
      },
      finish: async (id, delivery) => {
        spends.set(id, { ...spends.get(id)!, ...delivery });
      },
      releaseUnfinished: async (businessId, staleBefore) => {
        const stale = [...spends.values()].filter(spend => spend.businessId === businessId && spend.deliveredAt === undefined && spend.spentAt <= staleBefore);
        for (const spend of stale) spends.delete(releasedAds.add(spend.adId) && spend.id);
        return stale.length;
      },
    },
  });
  return { module: subject, sent, spends, released, pressed, delivered: () => Promise.all(deliveries), later: (ms: number) => (now += ms) };
}

const owner = { adId: ad.id, ownerId: "ana" };

describe("new-ad notice", () => {
  test("quotes the price, the balance and the people who will receive it", async () => {
    const { module } = notices();
    expect(await module.quote(owner)).toEqual({ businessId: "bolos", businessTitle: "Bolos da Ana", adId: ad.id, adTitle: "Bolo de pote", price: 10, balance: 20, recipients: 2 });
  });

  test("writes once to each account that agreed, confirmed its address and is not the owner, and charges 10 points (TDM-029 v1, TDM-032 v1)", async () => {
    const { module, sent, spends, delivered } = notices({ favoriters: [
      consented("bia"),
      consented("ana"),
      { ...consented("caio"), emailVerified: false },
      { ...consented("duda"), consent: { granted: false, unsubscribeToken: "token-duda" } },
      { userId: "edu", email: "edu@example.test", emailVerified: true },
    ] });
    expect(await module.send({ ...owner, idempotencyKey: "press-1" })).toEqual({ outcome: "sending", recipients: 1, balance: 10 });
    expect(await delivered()).toEqual([{ businessId: "bolos", adId: ad.id, ownerId: "ana", accepted: 1, uncertain: 0, refusals: [] }]);
    expect(sent).toEqual([{ to: "bia@example.test", unsubscribeToken: "token-bia", businessTitle: "Bolos da Ana", ad: { id: ad.id, title: "Bolo de pote", slug: "bolo-de-pote", photoPath: "ad-images/bolo.jpg" } }, expect.objectContaining({ to: "ana@example.test" })]);
    expect([...spends.values()]).toEqual([{ id: "press-1", businessId: "bolos", adId: ad.id, points: 10, recipients: 1, spentAt: start, deliveredAt: start }]);
  });

  test("the owner gets a copy that costs nothing and is not counted among the recipients (TDM-059 v1)", async () => {
    const { module, sent, spends, delivered } = notices({ favoriters: [consented("bia"), consented("caio"), consented("duda")] });
    expect(await module.send({ adId: ad.id, ownerId: "ana", idempotencyKey: "press" })).toMatchObject({ outcome: "sending", recipients: 3 });
    await delivered();
    expect(sent.map(message => message.to).sort()).toEqual(["ana@example.test", "bia@example.test", "caio@example.test", "duda@example.test"]);
    expect(sent.find(message => message.to === "ana@example.test")).not.toHaveProperty("unsubscribeToken");
    expect([...spends.values()]).toEqual([expect.objectContaining({ points: 10, recipients: 3 })]);
  });

  test("an owner who favorited their own Business receives only the copy (TDM-059 v1)", async () => {
    const { module, sent, delivered } = notices({ favoriters: [consented("ana"), consented("bia")] });
    expect(await module.send({ adId: ad.id, ownerId: "ana", idempotencyKey: "press" })).toMatchObject({ recipients: 1 });
    await delivered();
    expect(sent.filter(message => message.to === "ana@example.test")).toEqual([expect.not.objectContaining({ unsubscribeToken: expect.anything() })]);
  });

  test("a notice the mail service refused entirely sends the owner no copy", async () => {
    const { module, sent, delivered } = notices({ failing: ["bia@example.test", "caio@example.test"] });
    await module.send({ ...owner, idempotencyKey: "press" });
    await delivered();
    expect(sent).toEqual([]);
  });

  test("repeating the same press neither charges nor writes again", async () => {
    const { module, sent, spends, delivered } = notices();
    await module.send({ ...owner, idempotencyKey: "press-1" });
    await delivered();
    expect(await module.send({ ...owner, idempotencyKey: "press-1" })).toEqual({ outcome: "sent", recipients: 2, balance: 10 });
    expect(sent).toHaveLength(3);
    expect(spends.size).toBe(1);
  });

  test("allows one notice per 7 days and says when the next one opens (TDM-030 v1)", async () => {
    const { module, later } = notices({ earned: 30 });
    await module.send({ ...owner, idempotencyKey: "press-1" });
    later(6 * day);
    expect(await module.send({ adId: novo.id, ownerId: "ana", idempotencyKey: "press-2" })).toEqual({ outcome: "refused", quote: expect.objectContaining({ refusal: "weekly-limit", nextAvailableAt: start + offerNoticeInterval, balance: 20, adId: novo.id }) });
    later(day);
    expect(await module.send({ ...owner, idempotencyKey: "press-3" })).toMatchObject({ outcome: "refused", quote: { refusal: "already-announced" } });
    expect(await module.send({ adId: novo.id, ownerId: "ana", idempotencyKey: "press-4" })).toMatchObject({ outcome: "sending", balance: 10 });
  });

  test("announces only a new Ad: one published in the last 7 days and never announced before (TDM-094 v1, TDM-095 v1)", async () => {
    const { module, spends } = notices();
    expect(await module.quote({ adId: "old", ownerId: "ana" })).toMatchObject({ refusal: "not-new" });
    expect(await module.send({ adId: "old", ownerId: "ana", idempotencyKey: "old" })).toMatchObject({ outcome: "refused", quote: { refusal: "not-new" } });
    expect(spends.size).toBe(0);
  });

  test("refuses without charging when the balance is short or nobody would receive it (TDM-056 v1)", async () => {
    expect(await notices({ earned: 0 }).module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "refused", quote: expect.objectContaining({ refusal: "insufficient-points", balance: 0 }) });
    const empty = notices({ favoriters: [consented("ana")] });
    expect(await empty.module.quote(owner)).toMatchObject({ recipients: 0, refusal: "no-recipients" });
    expect(await empty.module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "refused" });
    expect(empty.spends.size).toBe(0);
  });

  test("returns the points only when the mail service refused every message (TDM-057 v1)", async () => {
    const { module, spends, delivered } = notices({ favoriters: [consented("bia")], failing: ["bia@example.test"] });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "sending", recipients: 1, balance: 10 });
    expect(await delivered()).toEqual([expect.objectContaining({ accepted: 0, uncertain: 0, refusals: [new Error("refused")] })]);
    expect(spends.size).toBe(0);
  });

  test("keeps the points and the week when a message was abandoned at its deadline, since it may still arrive", async () => {
    const { module, spends, delivered } = notices({ favoriters: [consented("bia"), consented("caio")], failing: ["caio@example.test"], late: ["bia@example.test"] });
    await module.send({ ...owner, idempotencyKey: "k" });
    expect(await delivered()).toEqual([expect.objectContaining({ accepted: 0, uncertain: 1, refusals: [new Error("refused")] })]);
    expect([...spends.values()]).toEqual([expect.objectContaining({ id: "k", recipients: 1, deliveredAt: start })]);
    expect(await module.quote({ adId: novo.id, ownerId: "ana" })).toMatchObject({ balance: 10, refusal: "weekly-limit" });
  });

  test("a consent revoked while the spend was written stops that message, and with nobody left the points and week return (TDM-097 v1)", async () => {
    const one = notices({ revokedWhileSpending: ["bia"] });
    expect(await one.module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "sending", recipients: 2 });
    expect(await one.delivered()).toEqual([expect.objectContaining({ accepted: 1 })]);
    expect(one.sent.map(message => message.to)).toEqual(["caio@example.test", "ana@example.test"]);
    expect([...one.spends.values()]).toEqual([expect.objectContaining({ recipients: 1 })]);

    const everyone = notices({ revokedWhileSpending: ["bia", "caio"] });
    await everyone.module.send({ ...owner, idempotencyKey: "k" });
    expect(await everyone.delivered()).toEqual([expect.objectContaining({ accepted: 0, uncertain: 0, refusals: [] })]);
    expect(everyone.sent).toEqual([]);
    expect(everyone.spends.size).toBe(0);
  });

  test("a delivery carries its Business, Ad and press, so a failure to record its end can be traced", async () => {
    const { module, pressed } = notices();
    await module.send({ ...owner, idempotencyKey: "k" });
    expect(pressed).toEqual([{ businessId: "bolos", adId: ad.id, idempotencyKey: "k" }]);
  });

  test("a press that loses the race to the same key replays the sent notice with the balance after the spend", async () => {
    const { module } = notices({ raced: true });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "sent", recipients: 2, balance: 10 });
  });

  test("a repeated press reports only the messages that may have left", async () => {
    const { module, delivered } = notices({ failing: ["caio@example.test"] });
    await module.send({ ...owner, idempotencyKey: "k" });
    await delivered();
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "sent", recipients: 1, balance: 10 });
  });

  test("a press repeated while its delivery is unfinished is not reported as sent, and after the delivery window gets its points back", async () => {
    const { module, sent, spends, released, later } = notices({ stalled: true });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "sending", recipients: 2, balance: 10 });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "pending" });
    later(offerNoticeDeliveryWindow);
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "undelivered" });
    expect(sent).toEqual([]);
    expect(spends.size).toBe(0);
    expect(released).toEqual([{ businessId: "bolos", spends: 1 }]);
  });

  test("a delivery that never finished holds neither the points nor the week for another Ad, and its own stays announced (TDM-069 v1, TDM-095 v1)", async () => {
    const stalled = notices({ stalled: true });
    await stalled.module.send({ ...owner, idempotencyKey: "lost" });
    expect(await stalled.module.quote({ adId: novo.id, ownerId: "ana" })).toMatchObject({ balance: 10, refusal: "weekly-limit" });
    stalled.later(offerNoticeDeliveryWindow);
    expect(await stalled.module.quote({ adId: novo.id, ownerId: "ana" })).toEqual({ businessId: "bolos", businessTitle: "Bolos da Ana", adId: novo.id, adTitle: "Brigadeiro", price: 10, balance: 20, recipients: 2 });
    expect(await stalled.module.quote(owner)).toMatchObject({ refusal: "already-announced" });
    expect(stalled.released).toEqual([{ businessId: "bolos", spends: 1 }]);
  });

  test("writes to at most 100 people in one notice, the limit the product owner chose to protect the mail quota even when the draw changes while it is sent (TDM-031 v1, TDM-060 v1)", async () => {
    const favoriters = Array.from({ length: offerNoticeRecipientLimit + 1 }, (_, index) => consented(`fan-${index}`));
    const { module, sent, delivered } = notices({ favoriters, redrawn: true });
    expect(await module.quote(owner)).toMatchObject({ recipients: 100 });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "sending", recipients: 100 });
    await delivered();
    expect(sent.filter(message => message.unsubscribeToken)).toHaveLength(offerNoticeRecipientLimit);
  });

  test("hides the notice of an Ad that is paused or owned by someone else", async () => {
    const { module } = notices();
    await expect(module.quote({ adId: "paused", ownerId: "ana" })).rejects.toMatchObject({ reason: "not-found" });
    await expect(module.quote({ adId: ad.id, ownerId: "bia" })).rejects.toMatchObject({ reason: "not-found" });
  });

  test("refuses an Ad hidden by moderation without saying why, before charging, writing or reading the account database (TDM-058 v1)", async () => {
    const { module, sent, spends } = notices({ accountsDown: true });
    expect(await module.quote({ adId: "hidden", ownerId: "ana" })).toMatchObject({ adId: "hidden", refusal: "unavailable" });
    expect(await module.send({ adId: "hidden", ownerId: "ana", idempotencyKey: "k" })).toEqual({ outcome: "refused", quote: expect.objectContaining({ refusal: "unavailable" }) });
    expect(sent).toEqual([]);
    expect(spends.size).toBe(0);
  });

  test("refuses a Business the public catalog no longer shows, as Favoritos does, before charging or sending (TDM-096 v1)", async () => {
    const { module, sent, spends } = notices({ favoriters: [consented("bia")], business: { ...bolos, contacts: [] } });
    expect(await module.quote({ adId: ad.id, ownerId: "ana" })).toMatchObject({ refusal: "unavailable", recipients: 0 });
    expect(await module.send({ adId: ad.id, ownerId: "ana", idempotencyKey: "k" })).toEqual({ outcome: "refused", quote: expect.objectContaining({ refusal: "unavailable" }) });
    expect(sent).toEqual([]);
    expect(spends.size).toBe(0);
  });
});

describe("offers consent", () => {
  function consent() {
    const rows = new Map<string, OffersConsent>();
    let tokens = 0;
    const subject = createOffersConsent({ now: () => start, newToken: () => `token-${++tokens}`, store: {
      read: async userId => rows.get(userId) ?? null,
      save: async (value) => {
        rows.set(value.userId, value);
      },
      revokeByToken: async ({ token, changedAt }) => {
        const row = [...rows.values()].find(value => value.unsubscribeToken === token);
        if (row) rows.set(row.userId, { ...row, granted: false, source: "email-link", changedAt });
        return row?.userId ?? null;
      },
    } });
    return { module: subject, rows };
  }

  test("starts refused, records the answer with its source and keeps one token for the e-mail link", async () => {
    const { module, rows } = consent();
    expect(await module.read({ userId: "bia" })).toEqual({ granted: false });
    await module.change({ userId: "bia", granted: true, source: "signup" });
    await module.change({ userId: "bia", granted: true, source: "preferences" });
    expect(rows.get("bia")).toEqual({ userId: "bia", granted: true, source: "preferences", changedAt: start, unsubscribeToken: "token-1" });
  });

  test("the e-mail link revokes by token, and an unknown token revokes nothing (TDM-034 v1)", async () => {
    const { module, rows } = consent();
    await module.change({ userId: "bia", granted: true, source: "signup" });
    expect(await module.revoke({ token: "token-1" })).toEqual({ revoked: true, userId: "bia" });
    expect(rows.get("bia")).toMatchObject({ granted: false, source: "email-link" });
    expect(await module.revoke({ token: "unknown" })).toEqual({ revoked: false });
  });
});
