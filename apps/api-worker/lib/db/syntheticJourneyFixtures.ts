import type { ClassifiedsPersistence } from "@tudomacae/classifieds-persistence";
import { asBody } from "@tudomacae/classifieds-persistence/records";
import { allRecords } from "./classifiedsSupport";
import { ledgerNamespace } from "./classifiedsBusinessClaims";

/** One record per Business a production journey seeded, keyed by the Business id. */
const fixtureNamespace = "synthetic_journey";

export function createSyntheticJourneyFixtureStore(persistence: ClassifiedsPersistence) {
  return {
    async register(businessId: string, expiresAt: number) {
      await persistence.transact(null, async (tx) => {
        await tx.read("operation", businessId, fixtureNamespace);
        tx.put({ kind: "operation", namespace: fixtureNamespace, id: businessId, body: asBody({ expiresAt }) });
        return null;
      });
    },
    async registered(businessId: string) {
      return Boolean(await persistence.read("operation", businessId, fixtureNamespace));
    },
    async expired(now: number, limit: number) {
      const { items } = await allRecords(persistence, { kind: "operation", namespace: fixtureNamespace });
      return items.filter(record => typeof record.body.expiresAt === "number" && record.body.expiresAt <= now).slice(0, limit).map(record => record.id);
    },
    /** Drops the registration with the claim ledger the journey left on that Business; the Business itself is deleted first. */
    async release(businessId: string) {
      await persistence.transact(null, async (tx) => {
        const [fixture, ledger] = await Promise.all([tx.read("operation", businessId, fixtureNamespace), tx.read("operation", businessId, ledgerNamespace)]);
        if (ledger) tx.remove("operation", businessId, ledgerNamespace);
        if (fixture) tx.remove("operation", businessId, fixtureNamespace);
        return null;
      });
    },
  };
}
export type SyntheticJourneyFixtureStore = ReturnType<typeof createSyntheticJourneyFixtureStore>;
