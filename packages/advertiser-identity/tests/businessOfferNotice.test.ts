import { describe, expect, test } from "vitest";
import { createBusinessOfferNotices, offerNoticeDeliveryWindow, offerNoticeInterval, offerNoticeRecipientLimit, type OfferNoticeCandidate, type OfferNoticeMessage, type OfferNoticeSpend } from "../businessOfferNotice";
import { createOffersConsent, type OffersConsent } from "../offersConsent";
import type { AdvertiserProfileData } from "../model";

const day = 24 * 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 23, 15);
const bolos: AdvertiserProfileData = { id: "bolos", userId: "ana", title: "Bolos da Ana", description: "", contacts: [], createdAt: 1, updatedAt: 1 };
const ad = { id: "bolo-de-pote", title: "Bolo de pote", slug: "bolo-de-pote", businessId: "bolos", ownerId: "ana", published: true, photoPath: "ad-images/bolo.jpg" };
const consented = (userId: string, email = `${userId}@example.test`): OfferNoticeCandidate => ({ userId, email, emailVerified: true, consent: { granted: true, unsubscribeToken: `token-${userId}` } });

function notices(options: { earned?: number; favoriters?: OfferNoticeCandidate[]; failing?: string[]; stalled?: boolean } = {}) {
  const spends = new Map<string, OfferNoticeSpend>();
  const sent: OfferNoticeMessage[] = [];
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
      sent.push(message);
    },
    store: {
      ad: async id => (id === ad.id ? ad : id === "paused" ? { ...ad, id, published: false } : null),
      business: async id => (id === "bolos" ? bolos : null),
      favoriters: async () => options.favoriters ?? [consented("bia"), consented("caio")],
      lastSpentAt: async () => Math.max(...[...spends.values()].map(spend => spend.spentAt)) || undefined,
      findSpend: async id => spends.get(id) ?? null,
      spend: async (spend, guard) => {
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
        for (const spend of spends.values()) {
          if (spend.businessId === businessId && spend.deliveredAt === undefined && spend.spentAt <= staleBefore) spends.delete(spend.id);
        }
      },
    },
  });
  return { module: subject, sent, spends, later: (ms: number) => (now += ms) };
}

const owner = { adId: ad.id, ownerId: "ana" };

describe("new-ad notice", () => {
  test("quotes the price, the balance and the people who will receive it", async () => {
    const { module } = notices();
    expect(await module.quote(owner)).toEqual({ businessId: "bolos", businessTitle: "Bolos da Ana", adId: ad.id, adTitle: "Bolo de pote", price: 10, balance: 20, recipients: 2 });
  });

  test("writes once to each account that agreed, confirmed its address and is not the owner, and charges 10 points", async () => {
    const { module, sent, spends } = notices({ favoriters: [
      consented("bia"),
      consented("ana"),
      { ...consented("caio"), emailVerified: false },
      { ...consented("duda"), consent: { granted: false, unsubscribeToken: "token-duda" } },
      { userId: "edu", email: "edu@example.test", emailVerified: true },
    ] });
    expect(await module.send({ ...owner, idempotencyKey: "press-1" })).toEqual({ outcome: "sent", businessId: "bolos", recipients: 1, failed: 0, balance: 10, replayed: false });
    expect(sent).toEqual([{ to: "bia@example.test", unsubscribeToken: "token-bia", businessTitle: "Bolos da Ana", ad: { id: ad.id, title: "Bolo de pote", slug: "bolo-de-pote", photoPath: "ad-images/bolo.jpg" } }]);
    expect([...spends.values()]).toEqual([{ id: "press-1", businessId: "bolos", adId: ad.id, points: 10, recipients: 1, spentAt: start, deliveredAt: start }]);
  });

  test("repeating the same press neither charges nor writes again", async () => {
    const { module, sent, spends } = notices();
    await module.send({ ...owner, idempotencyKey: "press-1" });
    expect(await module.send({ ...owner, idempotencyKey: "press-1" })).toEqual({ outcome: "sent", businessId: "bolos", recipients: 2, balance: 10, replayed: true });
    expect(sent).toHaveLength(2);
    expect(spends.size).toBe(1);
  });

  test("allows one notice per 7 days and says when the next one opens", async () => {
    const { module, later } = notices({ earned: 30 });
    await module.send({ ...owner, idempotencyKey: "press-1" });
    later(6 * day);
    expect(await module.send({ ...owner, idempotencyKey: "press-2" })).toEqual({ outcome: "refused", quote: expect.objectContaining({ refusal: "weekly-limit", nextAvailableAt: start + offerNoticeInterval, balance: 20 }) });
    later(day);
    expect(await module.send({ ...owner, idempotencyKey: "press-3" })).toMatchObject({ outcome: "sent", balance: 10 });
  });

  test("refuses without charging when the balance is short or nobody would receive it", async () => {
    expect(await notices({ earned: 0 }).module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "refused", quote: expect.objectContaining({ refusal: "insufficient-points", balance: 0 }) });
    const empty = notices({ favoriters: [consented("ana")] });
    expect(await empty.module.quote(owner)).toMatchObject({ recipients: 0, refusal: "no-recipients" });
    expect(await empty.module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "refused" });
    expect(empty.spends.size).toBe(0);
  });

  test("returns the points when no message was accepted", async () => {
    const { module, spends } = notices({ favoriters: [consented("bia")], failing: ["bia@example.test"] });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "undelivered", failed: 1 });
    expect(spends.size).toBe(0);
  });

  test("a repeated press reports only the messages the mail service accepted", async () => {
    const { module } = notices({ failing: ["caio@example.test"] });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "sent", recipients: 1, failed: 1 });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "sent", recipients: 1, replayed: true });
  });

  test("a press repeated while its delivery is unfinished is not reported as sent, and after the delivery window gets its points back", async () => {
    const { module, sent, spends, later } = notices({ stalled: true });
    void module.send({ ...owner, idempotencyKey: "k" });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "pending" });
    later(offerNoticeDeliveryWindow);
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toEqual({ outcome: "undelivered" });
    expect(sent).toEqual([]);
    expect(spends.size).toBe(0);
  });

  test("a delivery that never finished holds neither the points nor the week for a new press", async () => {
    const stalled = notices({ stalled: true });
    void stalled.module.send({ ...owner, idempotencyKey: "lost" });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(await stalled.module.quote(owner)).toMatchObject({ balance: 10, refusal: "weekly-limit" });
    stalled.later(offerNoticeDeliveryWindow);
    expect(await stalled.module.quote(owner)).toEqual({ businessId: "bolos", businessTitle: "Bolos da Ana", adId: ad.id, adTitle: "Bolo de pote", price: 10, balance: 20, recipients: 2 });
  });

  test("writes to at most the recipient limit in one notice", async () => {
    const favoriters = Array.from({ length: offerNoticeRecipientLimit + 1 }, (_, index) => consented(`fan-${index}`));
    const { module, sent } = notices({ favoriters });
    expect(await module.quote(owner)).toMatchObject({ recipients: 1000 });
    expect(await module.send({ ...owner, idempotencyKey: "k" })).toMatchObject({ outcome: "sent", recipients: 1000, failed: 0 });
    expect(sent.map(message => message.to)).toEqual(favoriters.slice(0, 1000).map(fan => fan.email));
  });

  test("hides the notice of an Ad that is paused or owned by someone else", async () => {
    const { module } = notices();
    await expect(module.quote({ adId: "paused", ownerId: "ana" })).rejects.toMatchObject({ reason: "not-found" });
    await expect(module.quote({ adId: ad.id, ownerId: "bia" })).rejects.toMatchObject({ reason: "not-found" });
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

  test("the e-mail link revokes by token, and an unknown token revokes nothing", async () => {
    const { module, rows } = consent();
    await module.change({ userId: "bia", granted: true, source: "signup" });
    expect(await module.revoke({ token: "token-1" })).toEqual({ revoked: true, userId: "bia" });
    expect(rows.get("bia")).toMatchObject({ granted: false, source: "email-link" });
    expect(await module.revoke({ token: "unknown" })).toEqual({ revoked: false });
  });
});
