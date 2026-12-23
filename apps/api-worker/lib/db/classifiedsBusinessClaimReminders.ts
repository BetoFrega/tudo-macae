import { PersistenceConflict, type ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import type { BusinessClaimReminderStore } from "@tudomacae/advertiser-identity/businessClaim";
import { createClassifiedsBusinessClaimStore } from "./classifiedsBusinessClaims";

const reminderNamespace = "business_claim_reminders";
/** One record holds the last day reminded, so reminders never accumulate records. */
const reminderId = "administrators";

export function createClassifiedsBusinessClaimReminderStore(persistence: ClassifiedsPersistence): BusinessClaimReminderStore {
  return {
    listPending: createClassifiedsBusinessClaimStore({ persistence, now: Date.now }).listPending,
    async reserveDay(day) {
      try {
        const reserved = await persistence.transact(null, async (tx) => {
          if ((await tx.read("operation", reminderId, reminderNamespace))?.body.day === day) return false;
          tx.put({ kind: "operation", namespace: reminderNamespace, id: reminderId, body: asBody({ day }) });
          return true;
        });
        return reserved.value === true;
      }
      catch (error) {
        // An overlapping run took the day between this run's read and commit.
        if (error instanceof PersistenceConflict) return false;
        throw error;
      }
    },
    async releaseDay(day) {
      await persistence.transact(null, async (tx) => {
        if ((await tx.read("operation", reminderId, reminderNamespace))?.body.day === day) tx.remove("operation", reminderId, reminderNamespace);
        return null;
      });
    },
  };
}
