import { z } from "zod";

const deliverySchema = z.object({
  status: z.enum(["pending", "sending", "sent", "failed", "skipped"]),
  attempts: z.number().int().nonnegative().default(0),
  sentAt: z.number().int().optional(),
  failureCode: z.string().optional(),
  skipReason: z.enum(["not_claimable", "suppressed"]).optional(),
});
type BusinessInvitationDelivery = z.infer<typeof deliverySchema>;

/**
 * One e-mail invitation for the owner of a claimable Business to take over its page, and
 * at most one reminder after it. Each delivery writes `sending` before the provider call,
 * so an interrupted send is never repeated.
 */
export const businessInvitationSchema = deliverySchema.extend({
  email: z.email(),
  createdAt: z.number().int(),
  token: z.string().min(1).optional(),
  /** An operator marks it `pending` only for an invitation the provider delivered. */
  reminder: deliverySchema.optional(),
});
export type BusinessInvitation = z.infer<typeof businessInvitationSchema>;

/** Which delivery of an invitation a send works on. */
export type BusinessInvitationStage = "invitation" | "reminder";

/** The delivery state of `stage`; a reminder exists only once an operator queues it. */
export function stageDelivery(invitation: BusinessInvitation, stage: BusinessInvitationStage): BusinessInvitationDelivery | undefined {
  return stage === "invitation" ? invitation : invitation.reminder;
}

/** Whether `stage` waits for a send: a reminder also needs its invitation sent, since it links to the same unsubscribe token. */
export function stagePending(invitation: BusinessInvitation, stage: BusinessInvitationStage): boolean {
  if (stage === "reminder" && (invitation.status !== "sent" || !invitation.token)) return false;
  return stageDelivery(invitation, stage)?.status === "pending";
}

function withStage(invitation: BusinessInvitation, stage: BusinessInvitationStage, delivery: BusinessInvitationDelivery): BusinessInvitation {
  return stage === "invitation" ? { ...invitation, ...delivery } : { ...invitation, reminder: delivery };
}

export interface InvitedBusiness {
  title: string;
  claimable: boolean;
  /** Site path of the Business's claim page. */
  claimPath: string;
}

export interface BusinessInvitationStore {
  /** Invitations whose `stage` still waits for its first successful send (`stagePending`), oldest first. */
  pending(limit: number, stage: BusinessInvitationStage): Promise<{ businessId: string; invitation: BusinessInvitation }[]>;
  business(businessId: string): Promise<InvitedBusiness | null>;
  /** Whether the address asked to stop receiving invitations. */
  suppressed(email: string): Promise<boolean>;
  save(businessId: string, invitation: BusinessInvitation): Promise<void>;
  /** Stores `next` only if `stage` is still pending with the attempts read in `previous`, the address is not suppressed and the Business is still claimable; false sends nothing. */
  claim(businessId: string, previous: BusinessInvitation, next: BusinessInvitation, stage: BusinessInvitationStage): Promise<boolean>;
  /** Suppresses the address the token was sent to; false for an unknown token. */
  unsubscribe(token: string, at: number): Promise<boolean>;
}

export interface BusinessInvitationMessage {
  to: string;
  businessTitle: string;
  claimPath: string;
  unsubscribeToken: string;
}

export interface BusinessInvitationRun {
  sent: number;
  /** Provider failures that will be retried on a later run. */
  retrying: number;
  failed: number;
  skipped: number;
}

/** Sends due invitations one at a time; each provider failure is retried on a later run up to `maxAttempts`. */
export function createBusinessInvitations(dependencies: {
  store: BusinessInvitationStore;
  send(message: BusinessInvitationMessage, stage: BusinessInvitationStage): Promise<void>;
  /** Names why the provider refused; never its message, which may quote the address. */
  failureCode(error: unknown): string;
  now(): number;
  newToken(): string;
  maxAttempts?: number;
}) {
  const { store, now } = dependencies;
  const maxAttempts = dependencies.maxAttempts ?? 3;

  async function skip(businessId: string, invitation: BusinessInvitation, stage: BusinessInvitationStage, skipReason: NonNullable<BusinessInvitationDelivery["skipReason"]>) {
    await store.save(businessId, withStage(invitation, stage, { ...stageDelivery(invitation, stage)!, status: "skipped", skipReason }));
  }

  /** The token and the `sending` state are stored before the provider call, so every link resolves and nothing is sent twice. */
  async function deliver(businessId: string, invitation: BusinessInvitation, business: InvitedBusiness, stage: BusinessInvitationStage): Promise<"sent" | "failed" | "retrying" | "taken"> {
    const delivery = stageDelivery(invitation, stage)!;
    const token = invitation.token ?? dependencies.newToken();
    const sendingDelivery: BusinessInvitationDelivery = { ...delivery, status: "sending", attempts: delivery.attempts + 1 };
    const sending = withStage({ ...invitation, token }, stage, sendingDelivery);
    if (!(await store.claim(businessId, invitation, sending, stage))) return "taken";
    try {
      await dependencies.send({ to: sending.email, businessTitle: business.title, claimPath: business.claimPath, unsubscribeToken: token }, stage);
    }
    catch (error) {
      const exhausted = sendingDelivery.attempts >= maxAttempts;
      await store.save(businessId, withStage(sending, stage, { ...sendingDelivery, status: exhausted ? "failed" : "pending", failureCode: dependencies.failureCode(error) }));
      return exhausted ? "failed" : "retrying";
    }
    await store.save(businessId, withStage(sending, stage, { ...sendingDelivery, status: "sent", sentAt: now() }));
    return "sent";
  }

  return {
    async sendDue(limit: number, stage: BusinessInvitationStage = "invitation"): Promise<BusinessInvitationRun> {
      const run: BusinessInvitationRun = { sent: 0, retrying: 0, failed: 0, skipped: 0 };
      for (const { businessId, invitation } of await store.pending(limit, stage)) {
        const business = await store.business(businessId);
        if (!business?.claimable) {
          await skip(businessId, invitation, stage, "not_claimable");
          run.skipped++;
          continue;
        }
        if (await store.suppressed(invitation.email)) {
          await skip(businessId, invitation, stage, "suppressed");
          run.skipped++;
          continue;
        }
        const outcome = await deliver(businessId, invitation, business, stage);
        if (outcome !== "taken") run[outcome]++;
      }
      return run;
    },
    unsubscribe(token: string) {
      return store.unsubscribe(token, now());
    },
  };
}
