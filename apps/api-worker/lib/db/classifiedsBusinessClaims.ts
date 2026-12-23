import { createHash } from "node:crypto";
import { PersistenceConflict, type ClassifiedsPersistence, type OperationIntent, type StoredRecord } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { advertiserProfileAuditRetentionMs } from "@tudomacae/advertiser-identity/administration";
import { businessClaimLedgerSchema, type BusinessClaimLedger, type BusinessClaimStore, type ClaimedBusiness } from "@tudomacae/advertiser-identity/businessClaim";
import type { BusinessClaimReminderStore } from "@tudomacae/advertiser-identity/businessClaimReminder";
import { isClaimableAdvertiserProfile } from "@tudomacae/advertiser-identity/model";
import { allRecords, jsonValue, parseStored, profileData } from "./classifiedsSupport";

/** One ledger per Business, keyed by its id, holds every claim and review it ever received. */
export const ledgerNamespace = "business_claims";
const auditNamespace = "business_claim_review";
const reminderNamespace = "business_claim_reminders";
/** One record holds the last day reminded, so reminders never accumulate records. */
const reminderId = "administrators";
const empty: BusinessClaimLedger = { revision: 0, claims: [] };

function ledgerOf(record: StoredRecord | null): BusinessClaimLedger {
  return record ? parseStored(businessClaimLedgerSchema, record.body) : empty;
}

function businessOf(record: StoredRecord | null): ClaimedBusiness | null {
  if (!record) return null;
  const profile = profileData(record);
  return {
    title: profile.title, claimable: isClaimableAdvertiserProfile(profile),
    ...(profile.userId ? { ownerId: profile.userId } : {}), phones: (profile.contacts ?? []).map(contact => contact.number),
  };
}

/** The claimed Business keeps its public data and Ads; claim provenance stays in the ledger and audit. A contest moves an owned Business the same way. */
function ownedBody(record: StoredRecord, ownerId: string, now: number) {
  const { claimable: _claimable, source: _source, ...body } = record.body;
  const revision = typeof body.revision === "number" ? body.revision : 1;
  return asBody({ ...body, userId: ownerId, identityType: "business", revision: revision + 1, updatedAt: now });
}

export function createClassifiedsBusinessClaimStore(dependencies: { persistence: ClassifiedsPersistence; now(): number; intent?: OperationIntent }): BusinessClaimStore {
  const { persistence, intent } = dependencies;
  return {
    async read(businessId) {
      return persistence.snapshot(async (reader) => {
        const [ledger, profile] = await Promise.all([reader.read("operation", businessId, ledgerNamespace), reader.read("profile", businessId)]);
        return { ledger: ledgerOf(ledger), business: businessOf(profile) };
      });
    },
    async transact(businessId, change) {
      const committed = await persistence.transact(intent ?? null, async (tx) => {
        const [ledgerRecord, profile] = await Promise.all([tx.read("operation", businessId, ledgerNamespace), tx.read("profile", businessId)]);
        const previous = ledgerOf(ledgerRecord);
        const result = change(previous, businessOf(profile));
        if (result.ledger.revision !== previous.revision)
          tx.put({ kind: "operation", namespace: ledgerNamespace, id: businessId, body: asBody(jsonValue(result.ledger)) });
        const now = dependencies.now();
        if (result.transfer) tx.put({ ...profile!, body: ownedBody(profile!, result.transfer.ownerId, now) });
        if (result.audit) {
          const id = createHash("sha256").update(JSON.stringify([result.audit.actorId, result.audit.operationId])).digest("hex");
          await tx.read("audit", id, auditNamespace);
          tx.put({ kind: "audit", namespace: auditNamespace, id, body: asBody(jsonValue({ ...result.audit, createdAt: now, expiresAt: now + advertiserProfileAuditRetentionMs })) });
        }
        return jsonValue(result.ledger);
      });
      return parseStored(businessClaimLedgerSchema, committed.value);
    },
    async listPending() {
      const { items } = await allRecords(persistence, { kind: "operation", namespace: ledgerNamespace });
      const firstPending = (ledger: BusinessClaimLedger) => ledger.claims.find(claim => claim.status === "pending")?.submittedAt;
      const open = items
        .map(record => ({ businessId: record.id, ledger: ledgerOf(record) }))
        .filter(entry => firstPending(entry.ledger) !== undefined)
        .sort((left, right) => firstPending(left.ledger)! - firstPending(right.ledger)!);
      const businesses = await Promise.all(open.map(async entry => businessOf(await persistence.read("profile", entry.businessId))));
      return open.map((entry, index) => ({ ...entry, business: businesses[index]! }));
    },
  };
}

export function createClassifiedsBusinessClaimReminderStore(dependencies: { persistence: ClassifiedsPersistence; now(): number }): BusinessClaimReminderStore {
  const { persistence } = dependencies;
  return {
    listPending: () => createClassifiedsBusinessClaimStore(dependencies).listPending(),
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
        // A concurrent run took the day between this run's read and commit.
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
