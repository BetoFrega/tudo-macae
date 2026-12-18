import type { ClassifiedsPersistence, RecordInput, Transaction } from "@tudomacae/classifieds-persistence";
import { isSyntheticJourneyEmail } from "../humanChallenge";

/** The record kinds a public page can show: a Perfil or Negócio, and an Anúncio. */
const publicKinds = new Set<RecordInput["kind"]>(["profile", "ad"]);

function marked(record: RecordInput): RecordInput {
  return publicKinds.has(record.kind) ? { ...record, body: { ...record.body, testFixture: true } } : record;
}

/**
 * Persistence for an actor's writes: a production journey, known by its test-domain address, saves every
 * Perfil, Negócio and Anúncio with `testFixture: true`; anyone else writes unchanged.
 */
export function persistenceFor(actorEmail: string | undefined, persistence: ClassifiedsPersistence): ClassifiedsPersistence {
  return isSyntheticJourneyEmail(actorEmail) ? markingTestFixtures(persistence) : persistence;
}

/**
 * Persistence for a production journey's writes: every Perfil, Negócio and Anúncio it saves carries
 * `testFixture: true`, which keeps it out of the catalog, the site search, the sitemaps and the supply
 * snapshot. Writes that bypass `transact` would store unmarked records.
 */
function markingTestFixtures(persistence: ClassifiedsPersistence): ClassifiedsPersistence {
  return {
    ...persistence,
    transact: (intent, decide) => persistence.transact(intent, (tx: Transaction) => decide({
      read: tx.read.bind(tx), page: tx.page.bind(tx), remove: tx.remove.bind(tx),
      put: record => tx.put(marked(record)),
    })),
  };
}
