import { expect, test } from "vitest";
import { createClassifiedsPersistence, createClassifiedsCapabilities } from "../classifieds";
import { now, save, classifiedsDatabase } from "./classifiedsRuntimeHarness";

test("the unsubscribe link of a delivered invitation stops its address", async () => {
  await save(
    { kind: "operation", namespace: "business_invitations", id: "bar", body: { email: "Dono@bar.test", status: "sent", createdAt: now, attempts: 1, token: "token-1", sentAt: now, reminder: { status: "sent", attempts: 1, sentAt: now } } },
    { kind: "operation", namespace: "business_invitation_tokens", id: "token-1", body: { businessId: "bar" } },
  );
  const persistence = createClassifiedsPersistence({ database: await classifiedsDatabase() });
  const anonymous = createClassifiedsCapabilities({ persistence, correlationId: "unsubscribe", now: () => now });

  expect(await anonymous.write("invitations.unsubscribe", { token: "unknown" })).toEqual({ unsubscribed: false });
  expect(await anonymous.write("invitations.unsubscribe", { token: "token-1" })).toEqual({ unsubscribed: true });
  expect(await anonymous.write("invitations.unsubscribe", { token: "token-1" })).toEqual({ unsubscribed: true });

  const { items } = await persistence.page({ kind: "operation", namespace: "email_suppressions" });
  // SHA-256 of "dono@bar.test": the list holds no readable address.
  expect(items.map(item => [item.id, item.body])).toEqual([["eab62d878f9050d087183306b76b09edafe0c92ffb543359dca326085688d544", { suppressedAt: now, source: "business_invitation" }]]);
});
