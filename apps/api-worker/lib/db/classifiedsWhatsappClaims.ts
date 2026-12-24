import type { ClassifiedsPersistence, StoredRecord, Transaction } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { createBusinessReader } from "@tudomacae/advertiser-identity/business";
import { whatsappClaimRequestSchema, whatsappClaimRetentionMs, whatsappNumberSpellings, type WhatsappClaimState, type WhatsappClaimStore } from "@tudomacae/advertiser-identity/businessClaimWhatsapp";
import { businessOf, ledgerNamespace, ledgerOf, putClaimChange } from "./classifiedsBusinessClaims";
import { activityAreaActive, allRecords, jsonValue, parseStored, profileData } from "./classifiedsSupport";

/** One request per Business and account, keyed by its reference; no phone of a sender and no message received is stored. */
export const whatsappClaimNamespace = "business_claim_whatsapp";

const requestOf = (record: StoredRecord | null) => (record ? parseStored(whatsappClaimRequestSchema, record.body) : null);

async function stateOf(reader: Pick<Transaction, "read">, businessId: string, reference: string) {
  const [request, ledger, profile] = await Promise.all([
    reader.read("operation", reference, whatsappClaimNamespace), reader.read("operation", businessId, ledgerNamespace), reader.read("profile", businessId),
  ]);
  const data = profile && profileData(profile);
  const page = await createBusinessReader({ store: { getById: async () => data }, activityAreas: { isActive: area => activityAreaActive(reader, area) } }).read({ id: businessId });
  const state: WhatsappClaimState = {
    request: requestOf(request), ledger: ledgerOf(ledger), business: businessOf(profile), published: page !== null,
    whatsapps: (data?.contacts ?? []).filter(contact => contact.isWhatsapp).map(contact => contact.number),
  };
  return { state, request, profile };
}

/** Counts every Perfil or Negócio outside the trash, hidden ones included: any of them leaves doubt about who holds the number. */
async function publishedElsewhere(tx: Transaction, businessId: string, number: string) {
  const pages = await Promise.all(whatsappNumberSpellings(number).map(contact => tx.page({ kind: "profile", contact, limit: 10 })));
  return pages.some(page => page.next !== undefined || page.items.some(record => record.id !== businessId && profileData(record).trashedAt === undefined));
}

export function createClassifiedsWhatsappClaimStore(dependencies: { persistence: ClassifiedsPersistence; now(): number }): WhatsappClaimStore {
  const { persistence } = dependencies;
  return {
    async readRequest(reference) {
      return requestOf(await persistence.read("operation", reference, whatsappClaimNamespace));
    },
    async read(businessId, reference) {
      return persistence.snapshot(async reader => (await stateOf(reader, businessId, reference)).state);
    },
    async transact(businessId, reference, change) {
      await persistence.transact(null, async (tx) => {
        const { state, request, profile } = await stateOf(tx, businessId, reference);
        const result = await change(state, number => publishedElsewhere(tx, businessId, number));
        if (!result) return null;
        if (result.request) tx.put({ kind: "operation", namespace: whatsappClaimNamespace, id: reference, body: asBody(jsonValue(result.request)) });
        else if (request) tx.remove("operation", reference, whatsappClaimNamespace);
        if (result.claim) await putClaimChange(tx, { businessId, profile, previous: state.ledger, change: result.claim, now: dependencies.now() });
        return null;
      });
    },
  };
}

/** Requests deleted per hourly run, the oldest first; the day left by the retention drains a backlog of 2,400. */
const purgeBatch = 100;

/** Deletes requests that confirmed nothing within the retention period; a transfer already deletes its own. */
export async function purgeWhatsappClaimRequests(persistence: ClassifiedsPersistence, now: number, batch = purgeBatch) {
  const due = (record: StoredRecord | null) => {
    const request = requestOf(record);
    return request !== null && request.startedAt + whatsappClaimRetentionMs <= now;
  };
  const { items } = await allRecords(persistence, { kind: "operation", namespace: whatsappClaimNamespace });
  let purged = 0;
  for (const { id } of items.filter(due).sort((left, right) => requestOf(left)!.startedAt - requestOf(right)!.startedAt).slice(0, batch)) {
    // Read again with the removal: the person may have started a new request under the same reference.
    const { value } = await persistence.transact(null, async (tx) => {
      const stale = due(await tx.read("operation", id, whatsappClaimNamespace));
      if (stale) tx.remove("operation", id, whatsappClaimNamespace);
      return stale;
    });
    if (value) purged++;
  }
  return purged;
}
