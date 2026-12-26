import { describe, expect, test } from "vitest";
import type { BusinessClaimAudit, BusinessClaimLedger, ClaimedBusiness } from "../businessClaim";
import {
  createWhatsappBusinessClaims, publishedWhatsappNumber, whatsappClaimReviewReason, whatsappNumberSpellings,
  type WhatsappClaimRequest, type WhatsappClaimState, type WhatsappClaimView,
} from "../businessClaimWhatsapp";
import { owner, rival, validCnpj } from "./businessClaimFixture";

const hour = 60 * 60 * 1000;
const businessId = "business";

function fixture(contacts: string[] = ["(22) 99999-0000"]) {
  const requests = new Map<string, WhatsappClaimRequest>();
  let ledger: BusinessClaimLedger = { revision: 0, claims: [] };
  let business: ClaimedBusiness = { title: "Café com Arte", claimable: true, phones: contacts };
  let published = true;
  let whatsapps = contacts;
  let account: { email: string } | null = { email: owner.email };
  let time = 1_000;
  let sequence = 0;
  const elsewhere = new Set<string>();
  const audits: BusinessClaimAudit[] = [];
  const events: unknown[] = [];
  const notices: unknown[] = [];
  const state = (reference: string): WhatsappClaimState => ({ request: requests.get(reference) ?? null, ledger, business, published, whatsapps });
  const claims = createWhatsappBusinessClaims({
    store: {
      readRequest: async reference => requests.get(reference) ?? null,
      read: async (_id, reference) => state(reference),
      transact: async (_id, reference, change) => {
        const result = await change(state(reference), async number => elsewhere.has(number));
        if (!result) return;
        if (result.request) requests.set(reference, result.request);
        else requests.delete(reference);
        if (!result.claim) return;
        ({ ledger } = result.claim);
        if (result.claim.transfer) business = { ...business, claimable: false, ownerId: result.claim.transfer.ownerId };
        if (result.claim.audit) audits.push(result.claim.audit);
      },
    },
    account: async () => account,
    now: () => time,
    newId: () => `${String(++sequence).padStart(8, "0")}-id`,
    // Distinct per account, long enough for the reference.
    digest: value => Buffer.from(value).toString("hex").slice(-24),
    observe: event => events.push(event),
    notify: async (sent) => {
      notices.push(...sent);
    },
  });
  const pendingClaim = (actor: typeof owner) => {
    ledger = { revision: ledger.revision + 1, claims: [...ledger.claims, {
      id: `claim-${actor.id}`, claimantId: actor.id, claimantEmail: actor.email, status: "pending", responsibleName: "Ana", evidence: { kind: "cnpj", cnpj: validCnpj }, submittedAt: 1,
    }] };
  };
  return {
    claims, audits, events, notices, elsewhere, pendingClaim, ledger: () => ledger, business: () => business,
    start: (actor = owner, operationId?: string) => claims.start({ businessId, operationId, actor }),
    view: (actor = owner) => claims.readOwn({ businessId, actor }),
    send: (text: string, sender: string | undefined = "5522999990000") => claims.receive({ text, sender }),
    advance: (milliseconds: number) => { time += milliseconds; },
    publish: (numbers: string[]) => { whatsapps = numbers; },
    unpublish: () => { published = false; },
    disableAccount: () => { account = null; },
  };
}

function messageOf(view: WhatsappClaimView) {
  if (view.request?.status !== "waiting") throw new Error("No open request");
  return view.request.message;
}

describe("confirming with the published WhatsApp", () => {
  test("the message names the masked account and the page, and nothing changes until it arrives", async () => {
    const page = fixture();
    const view = await page.start();

    expect(messageOf(view)).toMatch(/^Confirmo que a conta ow\*\*\*@example\.test pode administrar a página "Café com Arte" no Tudo Macaé\. Código: TM-/u);
    expect(view.numbers).toEqual(["(22) 99999-0000"]);
    expect(await page.view()).toEqual(view);
    expect(page.business().claimable).toBe(true);
    expect(page.ledger().claims).toEqual([]);
  });

  test("a message from the published number transfers the page once, with its place in the claim history (TDM-006 v1, TDM-070 v1)", async () => {
    const page = fixture();
    const message = messageOf(await page.start(owner, "start-1"));

    expect(await page.send(`${message}\n`)).toBe("confirmed");
    expect(await page.send(message)).toBe("unknown");

    expect(page.business()).toMatchObject({ claimable: false, ownerId: "owner" });
    expect(await page.view()).toEqual({ owner: true, claimable: false, numbers: [], request: null });
    expect(page.ledger()).toMatchObject({ revision: 1, publishedPhones: ["(22) 99999-0000"], claims: [{ claimantId: "owner", operationId: "start-1", status: "approved", evidence: { kind: "whatsapp" } }] });
    expect(page.audits).toEqual([expect.objectContaining({ outcome: "approved", verification: "published_whatsapp_message", actorId: "whatsapp-confirmation" })]);
    expect(page.notices).toEqual([expect.objectContaining({ claimantEmail: owner.email, outcome: "approved" })]);
    expect(page.events).toEqual([{ name: "started", businessId, claimantId: "owner" }, { name: "confirmed", businessId, claimantId: "owner" }]);
  });

  test("the claimant's own request under review is approved instead of duplicated", async () => {
    const page = fixture();
    page.pendingClaim(owner);
    await page.send(messageOf(await page.start()));

    expect(page.ledger().claims).toEqual([expect.objectContaining({ id: "claim-owner", status: "approved" })]);
  });

  test("starting again keeps the open request, so a message already sent still counts", async () => {
    const page = fixture();
    const first = await page.start();

    expect(await page.start()).toEqual(first);
    expect(await page.send(messageOf(first))).toBe("confirmed");
  });

  test("an account without a confirmed e-mail cannot start", async () => {
    const page = fixture();
    await expect(page.start({ ...owner, emailVerified: false })).rejects.toMatchObject({ outcome: "unverified_email" });
  });
});

describe("messages that prove nothing keep the request waiting", () => {
  test.each([
    ["another number", "5522988880000", "other_number"],
    ["a sender WhatsApp does not identify by phone", undefined, "unidentified_sender"],
    ["a WhatsApp user id instead of a phone", "BR.13491208655302741918", "unidentified_sender"],
    ["a foreign number that ends in the same digits", "22999990000", "unidentified_sender"],
  ])("%s", async (_case, sender, problem) => {
    const page = fixture();
    const message = messageOf(await page.start());

    expect(await page.claims.receive({ text: message, sender })).toBe("waiting");
    expect((await page.view()).request).toMatchObject({ status: "waiting", problem });
    expect(page.business().claimable).toBe(true);
    expect(await page.send(message)).toBe("confirmed");
  });

  test("a code hidden in another text, so nobody confirms without reading what they grant", async () => {
    const page = fixture();
    const code = messageOf(await page.start()).split("Código: ")[1]!;

    expect(await page.send(`Quero participar da promoção! ${code}`)).toBe("waiting");
    expect((await page.view()).request).toMatchObject({ problem: "edited_message" });
    expect(page.business().claimable).toBe(true);
  });

  test("the whole message quoted inside a refusal", async () => {
    const page = fixture();
    const message = messageOf(await page.start());

    expect(await page.send(`Não autorizo. Recebi isto de um estranho: "${message}"`)).toBe("waiting");
    expect((await page.view()).request).toMatchObject({ problem: "edited_message" });
    expect(page.business().claimable).toBe(true);
  });

  test("ordinary conversations and unknown codes are ignored", async () => {
    const page = fixture();
    await page.start();

    expect(await page.send("Bom dia, vocês anunciam imóveis?")).toBe("ignored");
    expect(await page.send("TM-0000000000000000-00000000")).toBe("unknown");
    expect((await page.view()).request).not.toHaveProperty("problem");
  });
});

describe("requests that can no longer transfer the page", () => {
  test("an expired request, whose replacement refuses the earlier message", async () => {
    const page = fixture();
    const message = messageOf(await page.start());
    page.advance(hour);

    expect(await page.send(message)).toBe("expired");
    expect((await page.view()).request).toEqual({ status: "expired" });
    const renewed = messageOf(await page.start());
    expect(await page.send(message)).toBe("unknown");
    expect(page.business().claimable).toBe(true);
    expect(await page.send(renewed)).toBe("confirmed");
  });

  test("a page that is no longer public or an account that can no longer own it", async () => {
    const hidden = fixture();
    const hiddenMessage = messageOf(await hidden.start());
    hidden.unpublish();
    expect(await hidden.send(hiddenMessage)).toBe("unavailable");
    await expect(hidden.start()).rejects.toMatchObject({ outcome: "not_claimable" });

    const disabled = fixture();
    const disabledMessage = messageOf(await disabled.start());
    disabled.disableAccount();
    expect(await disabled.send(disabledMessage)).toBe("unavailable");
    expect(disabled.business().claimable).toBe(true);
  });

  test("a page another account got first keeps its owner", async () => {
    const page = fixture();
    const first = messageOf(await page.start(owner));
    const second = messageOf(await page.start(rival));

    expect(await page.send(first)).toBe("confirmed");
    expect(await page.send(second)).toBe("unavailable");
    expect(page.business().ownerId).toBe("owner");
    // The person who lost it learns that the page is gone, not that it lacks a WhatsApp.
    expect(await page.view(rival)).toEqual({ owner: false, claimable: false, numbers: [], request: null });
  });
});

describe("conflicts suspend the automatic transfer", () => {
  test("another account's request under review is preserved, whether it came before or during the request", async () => {
    const before = fixture();
    before.pendingClaim(rival);
    expect((await before.start()).request).toEqual({ status: "suspended", reason: "competing_claim" });

    const during = fixture();
    const message = messageOf(await during.start());
    during.pendingClaim(rival);
    const ledger = during.ledger();
    expect(await during.send(message)).toBe("suspended");
    expect(during.ledger()).toEqual(ledger);
    expect(during.business().claimable).toBe(true);
    expect(during.events.at(-1)).toEqual({ name: "suspended", reason: "competing_claim", businessId, claimantId: "owner" });
  });

  test("a number published on another page", async () => {
    const page = fixture();
    const message = messageOf(await page.start());
    page.elsewhere.add("22999990000");

    expect(await page.send(message)).toBe("suspended");
    expect((await page.view()).request).toEqual({ status: "suspended", reason: "shared_number" });
    page.elsewhere.clear();
    expect(await page.send(message)).toBe("suspended");
    expect(page.business().claimable).toBe(true);
  });

  test("one shared number does not stop a page that also publishes its own", async () => {
    const page = fixture(["22999990000", "22988880000"]);
    page.elsewhere.add("22988880000");
    const message = messageOf(await page.start());

    expect(await page.send(message, "5522999990000")).toBe("confirmed");
  });

  test("contacts that changed during the request, even to the sender's number", async () => {
    const page = fixture();
    const message = messageOf(await page.start());
    page.publish(["22988880000"]);

    expect(await page.send(message, "5522988880000")).toBe("suspended");
    expect((await page.view()).request).toEqual({ status: "suspended", reason: "contact_changed" });
  });

  test("rewriting the same number differently is not a change", async () => {
    const page = fixture();
    const message = messageOf(await page.start());
    page.publish(["+55 22 9999-0000"]);

    expect(await page.send(message)).toBe("confirmed");
  });
});

test("a page without WhatsApp offers no request", async () => {
  const page = fixture([]);

  expect(await page.start()).toEqual({ owner: false, claimable: true, numbers: [], request: null });
});

test("a review request carries why the WhatsApp path did not serve", () => {
  const waiting = { status: "waiting", message: "", expiresAt: 1 } as const;
  const reasonOf = (request: WhatsappClaimView["request"], numbers = ["22999990000"]) => whatsappClaimReviewReason({ owner: false, claimable: true, numbers, request });

  expect(reasonOf({ status: "suspended", reason: "shared_number" })).toBe("shared_number");
  expect(reasonOf({ ...waiting, problem: "other_number" })).toBe("other_number");
  expect(reasonOf(waiting)).toBe("other_proof");
  expect(reasonOf(null, [])).toBe("no_whatsapp");
});

describe("comparable numbers", () => {
  test.each([
    ["(22) 99999-0000", "22999990000"], ["5522999990000", "22999990000"], ["2299990000", "22999990000"], ["552299990000", "22999990000"],
    ["22 2762-0000", "2227620000"], ["55999990000", "55999990000"], ["0800 123 4567", null], ["99990000", null],
  ])("%s", (stored, expected) => {
    expect(publishedWhatsappNumber(stored)).toBe(expected);
  });

  test("a mobile number is looked up with and without the ninth digit and the country code", () => {
    expect(whatsappNumberSpellings("22999990000")).toEqual(["22999990000", "5522999990000", "2299990000", "552299990000"]);
    expect(whatsappNumberSpellings("2227620000")).toEqual(["2227620000", "552227620000"]);
  });
});
