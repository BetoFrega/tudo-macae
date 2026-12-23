import { z } from "zod";
import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import type { BusinessClaimReminderStore } from "@tudomacae/advertiser-identity/businessClaim";
import { createClassifiedsBusinessClaimStore } from "./classifiedsBusinessClaims";
import { parseStored } from "./classifiedsSupport";

const reminderNamespace = "business_claim_reminders";
/** One record holds every open reminder; it stays small because only requests still waiting keep an entry. */
const reminderId = "administrators";
const reminderDaysSchema = z.record(z.string(), z.string());

export function createClassifiedsBusinessClaimReminderStore(persistence: ClassifiedsPersistence): BusinessClaimReminderStore {
  return {
    listPending: createClassifiedsBusinessClaimStore({ persistence, now: Date.now }).listPending,
    async update(change) {
      await persistence.transact(null, async (tx) => {
        const record = await tx.read("operation", reminderId, reminderNamespace);
        const previous = record ? parseStored(reminderDaysSchema, record.body) : {};
        const next = change(previous);
        if (next !== previous) tx.put({ kind: "operation", namespace: reminderNamespace, id: reminderId, body: asBody(next) });
        return null;
      });
    },
  };
}
