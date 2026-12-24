import { expect, test } from "vitest";
import { createBusinessInvitations, stageDelivery, stagePending, type BusinessInvitation, type BusinessInvitationMessage, type BusinessInvitationStage, type InvitedBusiness } from "../businessInvitation";

function fixture(options: { businesses?: Record<string, InvitedBusiness | null>; suppressed?: string[]; fail?: (message: BusinessInvitationMessage) => Error | undefined; invitations?: Record<string, BusinessInvitation> } = {}) {
  const invitations = new Map<string, BusinessInvitation>(Object.entries(options.invitations ?? {
    cafe: { email: "dono@cafe.test", status: "pending", createdAt: 1, attempts: 0 },
  }));
  const businesses = options.businesses ?? { cafe: { title: "Café com Arte", claimable: true, claimPath: "/negocio/cafe/cafe-com-arte/reivindicar" } };
  const suppressed = new Set(options.suppressed ?? []);
  const sent: BusinessInvitationMessage[] = [];
  const stages: BusinessInvitationStage[] = [];
  const saved: [string, BusinessInvitation][] = [];
  let tokens = 0;
  const invites = createBusinessInvitations({
    store: {
      pending: async (limit, stage) => [...invitations].filter(([, invitation]) => stagePending(invitation, stage)).slice(0, limit).map(([businessId, invitation]) => ({ businessId, invitation })),
      business: async id => businesses[id] ?? null,
      suppressed: async email => suppressed.has(email),
      save: async (id, invitation) => {
        invitations.set(id, invitation);
        saved.push([id, invitation]);
      },
      claim: async (id, previous, next, stage) => {
        const current = invitations.get(id);
        if (!current || !stagePending(current, stage) || stageDelivery(current, stage)!.attempts !== stageDelivery(previous, stage)?.attempts) return false;
        invitations.set(id, next);
        saved.push([id, next]);
        return true;
      },
      unsubscribe: async (token) => {
        const entry = [...invitations.values()].find(invitation => invitation.token === token);
        if (entry) suppressed.add(entry.email);
        return Boolean(entry);
      },
    },
    send: async (message, stage) => {
      const error = options.fail?.(message);
      if (error) throw error;
      sent.push(message);
      stages.push(stage);
    },
    failureCode: error => `refused:${(error as Error).message}`,
    now: () => 100,
    newToken: () => `token-${++tokens}`,
  });
  return { invites, invitations, sent, saved, suppressed, stages };
}

test("sends a pending invitation once with the claim page and an unsubscribe token", async () => {
  const { invites, invitations, sent, saved } = fixture();

  expect(await invites.sendDue(10)).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toEqual([{ to: "dono@cafe.test", businessTitle: "Café com Arte", claimPath: "/negocio/cafe/cafe-com-arte/reivindicar", unsubscribeToken: "token-1" }]);
  // The token and the in-flight state are stored before the provider call, so the link always resolves.
  expect(saved[0]![1]).toMatchObject({ status: "sending", token: "token-1", attempts: 1 });
  expect(invitations.get("cafe")).toMatchObject({ status: "sent", sentAt: 100 });

  expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toHaveLength(1);
});

test("skips a Business that was claimed or removed before its invitation went out", async () => {
  for (const business of [{ title: "Café com Arte", claimable: false, claimPath: "/x" }, null]) {
    const { invites, invitations, sent } = fixture({ businesses: { cafe: business } });

    expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 1 });
    expect(sent).toEqual([]);
    expect(invitations.get("cafe")).toMatchObject({ status: "skipped", skipReason: "not_claimable" });
  }
});

test("never writes to an address that unsubscribed", async () => {
  const { invites, invitations, sent } = fixture({ suppressed: ["dono@cafe.test"] });

  expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 1 });
  expect(sent).toEqual([]);
  expect(invitations.get("cafe")).toMatchObject({ status: "skipped", skipReason: "suppressed" });
});

test("retries a failed send on later runs with the same token, then gives up", async () => {
  const { invites, invitations } = fixture({ fail: () => new Error("rejected") });

  expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 1, failed: 0, skipped: 0 });
  expect(invitations.get("cafe")).toMatchObject({ status: "pending", attempts: 1, token: "token-1", failureCode: "refused:rejected" });
  await invites.sendDue(10);
  expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 1, skipped: 0 });
  expect(invitations.get("cafe")).toMatchObject({ status: "failed", attempts: 3, token: "token-1" });
});

test("an unsubscribe suppresses the address the token was sent to", async () => {
  const { invites, suppressed } = fixture();
  await invites.sendDue(10);

  expect(await invites.unsubscribe("unknown")).toBe(false);
  expect(await invites.unsubscribe("token-1")).toBe(true);
  expect(suppressed.has("dono@cafe.test")).toBe(true);
});

test("a run that loses the claim to an overlapping run sends nothing", async () => {
  const { invites, invitations, sent } = fixture({ businesses: { get cafe() {
    // The overlapping run claims the invitation between this run's read and its claim.
    invitations.set("cafe", { ...invitations.get("cafe")!, status: "sending", attempts: 1 });
    return { title: "Café com Arte", claimable: true, claimPath: "/x" };
  } } });

  expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toEqual([]);
});

const delivered: BusinessInvitation = { email: "dono@cafe.test", status: "sent", createdAt: 1, attempts: 1, token: "token-0", sentAt: 50 };

test("sends a queued reminder once, with the invitation's unsubscribe token", async () => {
  const { invites, invitations, sent, stages } = fixture({ invitations: {
    cafe: { ...delivered, reminder: { status: "pending", attempts: 0 } },
    bar: { ...delivered, email: "dono@bar.test" },
  }, businesses: {
    cafe: { title: "Café com Arte", claimable: true, claimPath: "/negocio/cafe/cafe-com-arte/reivindicar" },
    bar: { title: "Bar", claimable: true, claimPath: "/x" },
  } });

  expect(await invites.sendDue(10)).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });
  expect(await invites.sendDue(10, "reminder")).toEqual({ sent: 1, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toEqual([{ to: "dono@cafe.test", businessTitle: "Café com Arte", claimPath: "/negocio/cafe/cafe-com-arte/reivindicar", unsubscribeToken: "token-0" }]);
  expect(stages).toEqual(["reminder"]);
  expect(invitations.get("cafe")).toMatchObject({ status: "sent", sentAt: 50, attempts: 1, reminder: { status: "sent", attempts: 1, sentAt: 100 } });

  expect(await invites.sendDue(10, "reminder")).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 0 });
  expect(sent).toHaveLength(1);
});

test("a reminder waits for its invitation to go out and never reaches an unsubscribed address", async () => {
  const { invites, invitations, sent } = fixture({ suppressed: ["dono@bar.test"], invitations: {
    cafe: { email: "dono@cafe.test", status: "pending", createdAt: 1, attempts: 0, reminder: { status: "pending", attempts: 0 } },
    bar: { ...delivered, email: "dono@bar.test", reminder: { status: "pending", attempts: 0 } },
  }, businesses: { bar: { title: "Bar", claimable: true, claimPath: "/x" }, cafe: { title: "Café", claimable: true, claimPath: "/y" } } });

  expect(await invites.sendDue(10, "reminder")).toEqual({ sent: 0, retrying: 0, failed: 0, skipped: 1 });
  expect(sent).toEqual([]);
  expect(invitations.get("bar")).toMatchObject({ status: "sent", reminder: { status: "skipped", skipReason: "suppressed" } });
  expect(invitations.get("cafe")).toMatchObject({ status: "pending", reminder: { status: "pending" } });
});
